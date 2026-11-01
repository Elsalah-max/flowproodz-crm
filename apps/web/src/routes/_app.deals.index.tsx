import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, LayoutListIcon, PencilIcon, PlusIcon, TrophyIcon, XIcon, KanbanIcon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import {
  ConfirmDialog,
  EmptyState,
  Field,
  PageHeader,
  Pill,
  SearchInput,
  SelectNative,
  STAGE_TONE,
  useAction,
} from "@/components/crm/kit"
import { formatDate, formatMoney, fullName, toLocalInput } from "@/lib/format"
import { archiveDeal, listDeals, moveDeal, saveDeal  } from "@/server/deals"
import type {DealRow} from "@/server/deals";
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { DEAL_STAGES  } from "@/server/util"
import type {DealStage} from "@/server/util";

export const Route = createFileRoute("/_app/deals/")({
  validateSearch: z.object({
    q: z.string().optional(),
    vue: z.enum(["pipeline", "liste"]).optional(),
    contact: z.string().optional(),
  }),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps }) => {
    const [deals, contacts, companies] = await Promise.all([
      listDeals({ data: { q: deps.q } }),
      listContacts({}),
      listCompanies({}),
    ])
    return {
      deals,
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c) })),
      companies: companies.map((c) => ({ id: c.id, name: c.name })),
    }
  },
  component: DealsPage,
})

type Draft = {
  id?: string
  name: string
  amount: string
  stage: DealStage
  expectedCloseAt: string
  contactId: string
  companyId: string
}

const EMPTY: Draft = { name: "", amount: "", stage: "Prospect", expectedCloseAt: "", contactId: "", companyId: "" }

function DealsPage() {
  const { deals, contacts, companies } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const view = search.vue ?? "pipeline"
  const [q, setQ] = useState(search.q ?? "")
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const [sheet, setSheet] = useState<{ open: boolean; draft: Draft }>({ open: false, draft: EMPTY })
  const [toArchive, setToArchive] = useState<DealRow | null>(null)
  const { run } = useAction()

  // Arrivée depuis un prospect ou une fiche contact : formulaire ouvert, contact pré-rempli.
  useEffect(() => {
    if (!search.contact) return
    const c = contacts.find((x) => x.id === search.contact)
    setSheet({ open: true, draft: { ...EMPTY, contactId: search.contact, name: c ? `Opportunité ${c.name}` : "" } })
    void navigate({ search: (s) => ({ ...s, contact: undefined }), replace: true })
  }, [search.contact])

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(setTimeout(() => void navigate({ search: (s) => ({ ...s, q: value || undefined }), replace: true }), 250))
  }

  const edit = (d: DealRow) =>
    setSheet({
      open: true,
      draft: {
        id: d.id,
        name: d.name,
        amount: String(d.amount),
        stage: d.stage as DealStage,
        expectedCloseAt: toLocalInput(d.expectedCloseAt).slice(0, 10),
        contactId: d.contactId ?? "",
        companyId: d.companyId ?? "",
      },
    })

  const move = (id: string, stage: DealStage) => run(() => moveDeal({ data: { id, stage } }), `Déplacée vers « ${stage} »`)

  const setView = (vue: "pipeline" | "liste") => void navigate({ search: (s) => ({ ...s, vue }) })

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Opportunités"
        description={`${deals.length} opportunité${deals.length > 1 ? "s" : ""}`}
        actions={
          <>
            <div className="flex rounded-lg border p-0.5" role="group" aria-label="Affichage">
              <Button variant={view === "pipeline" ? "secondary" : "ghost"} size="sm" onClick={() => setView("pipeline")}>
                <KanbanIcon /> Pipeline
              </Button>
              <Button variant={view === "liste" ? "secondary" : "ghost"} size="sm" onClick={() => setView("liste")}>
                <LayoutListIcon /> Liste
              </Button>
            </div>
            <Button onClick={() => setSheet({ open: true, draft: EMPTY })}>
              <PlusIcon /> Nouvelle opportunité
            </Button>
          </>
        }
      />
      <SearchInput value={q} onChange={onSearch} placeholder="Rechercher titre, contact, entreprise…" />

      {deals.length === 0 && view === "liste" ? (
        <EmptyState
          title={search.q ? "Aucune opportunité ne correspond" : "Aucune opportunité pour le moment"}
          hint={search.q ? "Modifiez votre recherche." : "Créez votre première opportunité."}
        />
      ) : view === "pipeline" ? (
        <Pipeline deals={deals} onMove={move} onEdit={edit} />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Titre</TableHead>
                <TableHead>Entreprise</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead className="text-right">Montant</TableHead>
                <TableHead>Étape</TableHead>
                <TableHead>Clôture</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {deals.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.name}</TableCell>
                  <TableCell>
                    {d.companyId ? (
                      <Link to="/companies/$companyId" params={{ companyId: d.companyId }} className="hover:underline">
                        {d.companyName}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {d.contactId ? (
                      <Link to="/contacts/$contactId" params={{ contactId: d.contactId }} className="hover:underline">
                        {d.contactName}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(d.amount)}</TableCell>
                  <TableCell>
                    <SelectNative
                      ariaLabel={`Étape de ${d.name}`}
                      className="w-36"
                      value={d.stage}
                      options={DEAL_STAGES.map((s) => ({ value: s, label: s }))}
                      onChange={(v) => void move(d.id, v as DealStage)}
                    />
                  </TableCell>
                  <TableCell>{formatDate(d.expectedCloseAt)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${d.name}`} onClick={() => edit(d)}>
                        <PencilIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Archiver ${d.name}`} onClick={() => setToArchive(d)}>
                        <ArchiveIcon />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <DealSheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        initial={sheet.draft}
        contacts={contacts}
        companies={companies}
      />
      <ConfirmDialog
        open={toArchive !== null}
        onOpenChange={(open) => !open && setToArchive(null)}
        title="Archiver cette opportunité ?"
        description={toArchive ? `« ${toArchive.name} » sera retirée du pipeline.` : ""}
        confirmLabel="Archiver"
        onConfirm={async () => {
          if (toArchive) await run(() => archiveDeal({ data: { id: toArchive.id } }), "Opportunité archivée")
        }}
      />
    </div>
  )
}

function Pipeline({
  deals,
  onMove,
  onEdit,
}: {
  deals: DealRow[]
  onMove: (id: string, stage: DealStage) => Promise<boolean>
  onEdit: (d: DealRow) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  return (
    <div className="grid auto-cols-[minmax(240px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
      {DEAL_STAGES.map((stage) => {
        const items = deals.filter((d) => d.stage === stage)
        const total = items.reduce((n, d) => n + d.amount, 0)
        return (
          <section
            key={stage}
            aria-label={`Colonne ${stage}`}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(stage)
            }}
            onDragLeave={() => setOver((o) => (o === stage ? null : o))}
            onDrop={(e) => {
              e.preventDefault()
              setOver(null)
              const id = e.dataTransfer.getData("text/plain")
              const deal = deals.find((d) => d.id === id)
              if (deal && deal.stage !== stage) void onMove(id, stage)
            }}
            className={`flex min-h-64 flex-col gap-2 rounded-xl border bg-muted/30 p-2 ${over === stage ? "ring-2 ring-ring" : ""}`}
          >
            <header className="flex items-center justify-between px-1 pt-1">
              <Pill tone={STAGE_TONE[stage]}>{stage}</Pill>
              <span className="text-xs text-muted-foreground" data-testid={`total-${stage}`}>
                {items.length} · {formatMoney(total)}
              </span>
            </header>
            {items.map((d) => (
              <article
                key={d.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}
                className="grid cursor-grab gap-1 rounded-lg border bg-card p-3 text-sm shadow-xs active:cursor-grabbing"
              >
                <div className="flex items-start justify-between gap-2">
                  <button type="button" className="text-left font-medium hover:underline" onClick={() => onEdit(d)}>
                    {d.name}
                  </button>
                  <span className="text-xs text-muted-foreground">{d.probability}%</span>
                </div>
                <p className="text-xs text-muted-foreground">{d.companyName ?? d.contactName ?? "Sans entreprise"}</p>
                <p className="font-semibold tabular-nums">{formatMoney(d.amount)}</p>
                <div className="mt-1 flex items-center gap-1">
                  <SelectNative
                    ariaLabel={`Déplacer ${d.name}`}
                    className="h-7 flex-1 text-xs"
                    value=""
                    placeholder="Déplacer vers…"
                    options={DEAL_STAGES.filter((s) => s !== d.stage).map((s) => ({ value: s, label: s }))}
                    onChange={(v) => v && void onMove(d.id, v as DealStage)}
                  />
                  {d.stage !== "Gagnée" && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Marquer ${d.name} gagnée`} title="Marquer gagnée" onClick={() => void onMove(d.id, "Gagnée")}>
                      <TrophyIcon />
                    </Button>
                  )}
                  {d.stage !== "Perdue" && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Marquer ${d.name} perdue`} title="Marquer perdue" onClick={() => void onMove(d.id, "Perdue")}>
                      <XIcon />
                    </Button>
                  )}
                </div>
              </article>
            ))}
            {items.length === 0 && <p className="px-1 py-6 text-center text-xs text-muted-foreground">Aucune opportunité</p>}
          </section>
        )
      })}
    </div>
  )
}

function DealSheet({
  open,
  onOpenChange,
  initial,
  contacts,
  companies,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: Draft
  contacts: { id: string; name: string }[]
  companies: { id: string; name: string }[]
}) {
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()
  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () =>
        saveDeal({
          data: {
            id: form.id,
            name: form.name,
            amount: Number(form.amount || 0),
            stage: form.stage,
            expectedCloseAt: form.expectedCloseAt || null,
            contactId: form.contactId || null,
            companyId: form.companyId || null,
          },
        }),
      form.id ? "Opportunité enregistrée" : "Opportunité créée",
    )
    if (ok) onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? "Modifier l'opportunité" : "Nouvelle opportunité"}</SheetTitle>
            <SheetDescription>Seul le titre est obligatoire.</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label="Titre *" htmlFor="d-name">
              <Input id="d-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Montant" htmlFor="d-amount">
              <Input
                id="d-amount"
                type="number"
                min={0}
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </Field>
            <Field label="Étape" htmlFor="d-stage">
              <SelectNative
                id="d-stage"
                value={form.stage}
                onChange={(v) => setForm({ ...form, stage: v as DealStage })}
                options={DEAL_STAGES.map((s) => ({ value: s, label: s }))}
              />
            </Field>
            <Field label="Entreprise" htmlFor="d-company">
              <SelectNative
                id="d-company"
                value={form.companyId}
                onChange={(v) => setForm({ ...form, companyId: v })}
                placeholder="Aucune"
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label="Contact" htmlFor="d-contact">
              <SelectNative
                id="d-contact"
                value={form.contactId}
                onChange={(v) => setForm({ ...form, contactId: v })}
                placeholder="Aucun"
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label="Date de clôture prévue" htmlFor="d-close">
              <Input
                id="d-close"
                type="date"
                value={form.expectedCloseAt}
                onChange={(e) => setForm({ ...form, expectedCloseAt: e.target.value })}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Enregistrement…" : form.id ? "Enregistrer" : "Créer l'opportunité"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
