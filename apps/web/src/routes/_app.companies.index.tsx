import { useState } from "react"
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
import { ConfirmDialog, EmptyState, PageHeader, SearchInput, useAction } from "@/components/crm/kit"
import { CompanySheet, EMPTY_COMPANY  } from "@/components/crm/company-sheet"
import type {CompanyDraft} from "@/components/crm/company-sheet";
import { archiveCompany, listCompanies  } from "@/server/companies"
import type {CompanyRow} from "@/server/companies";

export const Route = createFileRoute("/_app/companies/")({
  validateSearch: z.object({ q: z.string().optional() }),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => listCompanies({ data: { q: deps.q } }),
  component: CompaniesPage,
})

function CompaniesPage() {
  const companies = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [q, setQ] = useState(search.q ?? "")
  const [sheet, setSheet] = useState<{ open: boolean; draft: CompanyDraft }>({ open: false, draft: EMPTY_COMPANY })
  const [toArchive, setToArchive] = useState<CompanyRow | null>(null)
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const { run } = useAction()

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(
      setTimeout(() => {
        void navigate({ search: { q: value || undefined }, replace: true })
      }, 250),
    )
  }

  const openEdit = (c: CompanyRow) =>
    setSheet({
      open: true,
      draft: {
        id: c.id,
        name: c.name,
        website: c.website ?? "",
        email: c.email ?? "",
        phone: c.phone ?? "",
        address: c.address ?? "",
      },
    })

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Entreprises"
        description={`${companies.length} entreprise${companies.length > 1 ? "s" : ""}`}
        actions={
          <Button onClick={() => setSheet({ open: true, draft: EMPTY_COMPANY })}>
            <PlusIcon /> Nouvelle entreprise
          </Button>
        }
      />
      <SearchInput value={q} onChange={onSearch} placeholder="Rechercher nom, site, adresse…" />

      {companies.length === 0 ? (
        <EmptyState
          title={search.q ? "Aucune entreprise ne correspond" : "Aucune entreprise pour le moment"}
          hint={search.q ? "Modifiez votre recherche." : "Ajoutez votre première entreprise."}
          action={
            !search.q ? (
              <Button onClick={() => setSheet({ open: true, draft: EMPTY_COMPANY })}>
                <PlusIcon /> Nouvelle entreprise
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
                <TableHead>Site web</TableHead>
                <TableHead>Téléphone</TableHead>
                <TableHead>Adresse</TableHead>
                <TableHead className="text-right">Contacts</TableHead>
                <TableHead className="text-right">Opportunités</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {companies.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    <Link to="/companies/$companyId" params={{ companyId: c.id }} className="hover:underline">
                      {c.name}
                    </Link>
                  </TableCell>
                  <TableCell>{c.website ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>{c.phone ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="max-w-56 truncate">{c.address ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.contactCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.dealCount}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${c.name}`} onClick={() => openEdit(c)}>
                        <PencilIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Archiver ${c.name}`} onClick={() => setToArchive(c)}>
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

      <CompanySheet open={sheet.open} onOpenChange={(open) => setSheet((s) => ({ ...s, open }))} initial={sheet.draft} />
      <ConfirmDialog
        open={toArchive !== null}
        onOpenChange={(open) => !open && setToArchive(null)}
        title="Archiver cette entreprise ?"
        description={
          toArchive
            ? `${toArchive.name} sera retirée de la liste. Ses contacts sont conservés, simplement détachés.`
            : ""
        }
        confirmLabel="Archiver"
        onConfirm={async () => {
          if (toArchive) await run(() => archiveCompany({ data: { id: toArchive.id } }), "Entreprise archivée")
        }}
      />
    </div>
  )
}
