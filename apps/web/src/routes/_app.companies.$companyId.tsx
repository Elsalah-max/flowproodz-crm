import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, ArrowLeftIcon, PencilIcon, PlusIcon, UnlinkIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { ConfirmDialog, EmptyState, Pill, SelectNative, STAGE_TONE, useAction } from "@/components/crm/kit"
import { CompanySheet } from "@/components/crm/company-sheet"
import { ContactSheet, EMPTY_CONTACT } from "@/components/crm/contact-sheet"
import { formatDateTime, formatMoney, fullName } from "@/lib/format"
import { archiveCompany, getCompany, linkContact } from "@/server/companies"
import { listContacts } from "@/server/contacts"

export const Route = createFileRoute("/_app/companies/$companyId")({
  loader: async ({ params }) => {
    const [detail, allContacts] = await Promise.all([getCompany({ data: { id: params.companyId } }), listContacts({})])
    return { ...detail, allContacts }
  },
  errorComponent: ({ error }) => (
    <EmptyState
      title="Entreprise introuvable"
      hint={error.message}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/companies" />}>
          Retour aux entreprises
        </Button>
      }
    />
  ),
  component: CompanyDetail,
})

function CompanyDetail() {
  const { company, contacts, deals, activities, allContacts } = Route.useLoaderData()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [creating, setCreating] = useState(false)
  const [pick, setPick] = useState("")
  const { run, busy } = useAction()

  const attachable = allContacts.filter((c) => c.companyId !== company.id)

  return (
    <div className="grid gap-6">
      <Button variant="ghost" size="sm" className="w-fit" nativeButton={false} render={<Link to="/companies" />}>
        <ArrowLeftIcon /> Entreprises
      </Button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{company.name}</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            <PencilIcon /> Modifier
          </Button>
          <Button variant="outline" onClick={() => setArchiving(true)}>
            <ArchiveIcon /> Archiver
          </Button>
        </div>
      </div>

      <section className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Site web", company.website],
            ["E-mail", company.email],
            ["Téléphone", company.phone],
            ["Adresse", company.address],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-sm font-medium">{value || <span className="text-muted-foreground">—</span>}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Contacts ({contacts.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SelectNative
              ariaLabel="Associer un contact existant"
              className="w-56"
              value={pick}
              onChange={setPick}
              placeholder="Associer un contact existant…"
              options={attachable.map((c) => ({ value: c.id, label: fullName(c) }))}
            />
            <Button
              variant="outline"
              disabled={!pick || busy}
              onClick={async () => {
                const ok = await run(() => linkContact({ data: { contactId: pick, companyId: company.id } }), "Contact associé")
                if (ok) setPick("")
              }}
            >
              Associer
            </Button>
            <Button onClick={() => setCreating(true)}>
              <PlusIcon /> Créer un contact
            </Button>
          </div>
        </div>
        {contacts.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Aucun contact rattaché.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="font-medium hover:underline">
                    {fullName(c)}
                  </Link>
                  <p className="text-xs text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => run(() => linkContact({ data: { contactId: c.id, companyId: null } }), "Contact détaché")}
                >
                  <UnlinkIcon /> Détacher
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2">
          <h2 className="font-medium">Opportunités</h2>
          {deals.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Aucune opportunité.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {deals.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="font-medium">{d.name}</span>
                  <span className="flex items-center gap-2">
                    {formatMoney(Number(d.amount))}
                    <Pill tone={STAGE_TONE[d.stage]}>{d.stage}</Pill>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="grid content-start gap-2">
          <h2 className="font-medium">Activités</h2>
          {activities.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Aucune activité.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {activities.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className={a.done ? "text-muted-foreground line-through" : "font-medium"}>{a.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.type} · {formatDateTime(a.dueDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <CompanySheet
        open={editing}
        onOpenChange={setEditing}
        initial={{
          id: company.id,
          name: company.name,
          website: company.website ?? "",
          email: company.email ?? "",
          phone: company.phone ?? "",
          address: company.address ?? "",
        }}
      />
      <ContactSheet
        open={creating}
        onOpenChange={setCreating}
        initial={{ ...EMPTY_CONTACT, companyId: company.id }}
        companies={[{ id: company.id, name: company.name }]}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title="Archiver cette entreprise ?"
        description="Ses contacts sont conservés, simplement détachés."
        confirmLabel="Archiver"
        onConfirm={async () => {
          const ok = await run(() => archiveCompany({ data: { id: company.id } }), "Entreprise archivée")
          if (ok) await navigate({ to: "/companies" })
        }}
      />
    </div>
  )
}
