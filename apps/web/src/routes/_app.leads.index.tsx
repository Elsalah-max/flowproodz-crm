import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, HandshakeIcon, PencilIcon, PlusIcon, UserCheckIcon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { ConfirmDialog, EmptyState, PageHeader, SearchInput, useAction } from "@/components/crm/kit"
import { ContactSheet, EMPTY_CONTACT } from "@/components/crm/contact-sheet"
import type { ContactDraft } from "@/components/crm/contact-sheet"
import { formatDate, fullName } from "@/lib/format"
import { archiveContact, listContacts, setContactStatus } from "@/server/contacts"
import type { ContactRow } from "@/server/contacts"
import { listCompanies } from "@/server/companies"

/** Prospects = contacts au statut « prospect ». Convertis, ils deviennent des clients (statut « actif »). */
export const Route = createFileRoute("/_app/leads/")({
  validateSearch: z.object({ q: z.string().optional() }),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps }) => {
    const [leads, companies] = await Promise.all([
      listContacts({ data: { q: deps.q, status: "prospect" } }),
      listCompanies({}),
    ])
    return { leads, companies: companies.map((c) => ({ id: c.id, name: c.name })) }
  },
  component: LeadsPage,
})

const NEW_LEAD: ContactDraft = { ...EMPTY_CONTACT, status: "prospect" }

function LeadsPage() {
  const { leads, companies } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [q, setQ] = useState(search.q ?? "")
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const [sheet, setSheet] = useState<{ open: boolean; draft: ContactDraft }>({ open: false, draft: NEW_LEAD })
  const [toArchive, setToArchive] = useState<ContactRow | null>(null)
  const { run } = useAction()

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(setTimeout(() => void navigate({ search: { q: value || undefined }, replace: true }), 250))
  }

  const edit = (c: ContactRow) =>
    setSheet({
      open: true,
      draft: {
        id: c.id,
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email ?? "",
        phone: c.phone ?? "",
        companyId: c.companyId ?? "",
        status: c.status,
      },
    })

  const convert = (c: ContactRow) =>
    run(() => setContactStatus({ data: { id: c.id, status: "actif" } }), `${fullName(c)} est maintenant client`)

  const newButton = (
    <Button onClick={() => setSheet({ open: true, draft: NEW_LEAD })}>
      <PlusIcon /> Nouveau prospect
    </Button>
  )

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Prospects"
        description={`${leads.length} prospect${leads.length > 1 ? "s" : ""} à convertir en clients`}
        actions={newButton}
      />
      <SearchInput value={q} onChange={onSearch} placeholder="Rechercher nom, e-mail, téléphone, entreprise…" />

      {leads.length === 0 ? (
        <EmptyState
          title={search.q ? "Aucun prospect ne correspond" : "Aucun prospect pour le moment"}
          hint={
            search.q
              ? "Modifiez votre recherche."
              : "Ajoutez un prospect ou recevez-en via WhatsApp, le formulaire de votre site ou l'API."
          }
          action={!search.q ? newButton : undefined}
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nom</TableHead>
                <TableHead>E-mail</TableHead>
                <TableHead>Téléphone</TableHead>
                <TableHead>Entreprise</TableHead>
                <TableHead>Ajouté le</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map((c) => {
                const name = fullName(c)
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">
                      <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="hover:underline">
                        {name}
                      </Link>
                    </TableCell>
                    <TableCell>{c.email ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell>{c.phone ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell>{c.companyName ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell>{formatDate(c.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" aria-label={`Convertir ${name} en client`} onClick={() => convert(c)}>
                          <UserCheckIcon /> Convertir en client
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Créer une opportunité pour ${name}`}
                          title="Créer une opportunité"
                          onClick={() => void navigate({ to: "/deals", search: { vue: "liste", contact: c.id } })}
                        >
                          <HandshakeIcon />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${name}`} onClick={() => edit(c)}>
                          <PencilIcon />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Archiver ${name}`} onClick={() => setToArchive(c)}>
                          <ArchiveIcon />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <ContactSheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        initial={sheet.draft}
        companies={companies}
      />
      <ConfirmDialog
        open={toArchive !== null}
        onOpenChange={(open) => !open && setToArchive(null)}
        title="Archiver ce prospect ?"
        description={toArchive ? `${fullName(toArchive)} sera retiré de la liste.` : ""}
        confirmLabel="Archiver"
        onConfirm={async () => {
          if (toArchive) await run(() => archiveContact({ data: { id: toArchive.id } }), "Prospect archivé")
        }}
      />
    </div>
  )
}
