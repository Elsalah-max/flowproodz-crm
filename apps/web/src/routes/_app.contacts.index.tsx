import { useMemo, useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, PencilIcon, PlusIcon } from "lucide-react"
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
import {
  CONTACT_STATUS_LABEL,
  CONTACT_STATUS_TONE,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Pill,
  SearchInput,
  SelectNative,
  useAction,
} from "@/components/crm/kit"
import { ContactSheet, EMPTY_CONTACT  } from "@/components/crm/contact-sheet"
import type {ContactDraft} from "@/components/crm/contact-sheet";
import { fullName } from "@/lib/format"
import { archiveContact, listContacts  } from "@/server/contacts"
import type {ContactRow} from "@/server/contacts";
import { listCompanies } from "@/server/companies"

const searchSchema = z.object({
  q: z.string().optional(),
  status: z.enum(["prospect", "actif", "inactif"]).optional(),
})

export const Route = createFileRoute("/_app/contacts/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ q: search.q, status: search.status }),
  loader: async ({ deps }) => {
    const [contacts, companies] = await Promise.all([
      listContacts({ data: { q: deps.q, status: deps.status } }),
      listCompanies({}),
    ])
    return { contacts, companies: companies.map((c) => ({ id: c.id, name: c.name })) }
  },
  component: ContactsPage,
})

function ContactsPage() {
  const { contacts, companies } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [q, setQ] = useState(search.q ?? "")
  const [sheet, setSheet] = useState<{ open: boolean; draft: ContactDraft }>({ open: false, draft: EMPTY_CONTACT })
  const [toArchive, setToArchive] = useState<ContactRow | null>(null)
  const { run } = useAction()

  // Recherche appliquée côté serveur avec un léger délai.
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(
      setTimeout(() => {
        void navigate({ search: (s) => ({ ...s, q: value || undefined }), replace: true })
      }, 250),
    )
  }

  const openEdit = (c: ContactRow) =>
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

  const statusOptions = useMemo(
    () => Object.entries(CONTACT_STATUS_LABEL).map(([value, label]) => ({ value, label })),
    [],
  )

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Contacts"
        description={`${contacts.length} contact${contacts.length > 1 ? "s" : ""}`}
        actions={
          <Button onClick={() => setSheet({ open: true, draft: EMPTY_CONTACT })}>
            <PlusIcon /> Nouveau contact
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={onSearch} placeholder="Rechercher nom, e-mail, téléphone, entreprise…" />
        <SelectNative
          ariaLabel="Filtrer par statut"
          className="w-40"
          value={search.status ?? ""}
          placeholder="Tous les statuts"
          options={statusOptions}
          onChange={(v) =>
            void navigate({ search: (s) => ({ ...s, status: (v || undefined) as typeof search.status }) })
          }
        />
      </div>

      {contacts.length === 0 ? (
        <EmptyState
          title={search.q || search.status ? "Aucun contact ne correspond" : "Aucun contact pour le moment"}
          hint={search.q || search.status ? "Modifiez votre recherche ou vos filtres." : "Ajoutez votre premier contact pour démarrer."}
          action={
            !search.q && !search.status ? (
              <Button onClick={() => setSheet({ open: true, draft: EMPTY_CONTACT })}>
                <PlusIcon /> Nouveau contact
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nom</TableHead>
                <TableHead>Entreprise</TableHead>
                <TableHead>E-mail</TableHead>
                <TableHead>Téléphone</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {contacts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="hover:underline">
                      {fullName(c)}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {c.companyId ? (
                      <Link to="/companies/$companyId" params={{ companyId: c.companyId }} className="hover:underline">
                        {c.companyName}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>{c.email ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>{c.phone ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>
                    <Pill tone={CONTACT_STATUS_TONE[c.status]}>{CONTACT_STATUS_LABEL[c.status] ?? c.status}</Pill>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${fullName(c)}`} onClick={() => openEdit(c)}>
                        <PencilIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Archiver ${fullName(c)}`} onClick={() => setToArchive(c)}>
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

      <ContactSheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        initial={sheet.draft}
        companies={companies}
      />
      <ConfirmDialog
        open={toArchive !== null}
        onOpenChange={(open) => !open && setToArchive(null)}
        title="Archiver ce contact ?"
        description={toArchive ? `${fullName(toArchive)} sera retiré de la liste active.` : ""}
        confirmLabel="Archiver"
        onConfirm={async () => {
          if (toArchive) await run(() => archiveContact({ data: { id: toArchive.id } }), "Contact archivé")
        }}
      />
    </div>
  )
}
