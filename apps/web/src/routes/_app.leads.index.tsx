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
import { useI18n } from "@/i18n"
import { countryLabel } from "@/lib/countries"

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
  const { t, tp, tv, lang } = useI18n()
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
        country: c.country ?? "",
        companyId: c.companyId ?? "",
        status: c.status,
        sector: c.sector ?? "",
      },
    })

  const convert = (c: ContactRow) =>
    run(() => setContactStatus({ data: { id: c.id, status: "actif" } }), t("leads.converted", { name: fullName(c) }))

  const newButton = (
    <Button onClick={() => setSheet({ open: true, draft: NEW_LEAD })}>
      <PlusIcon /> {t("leads.new")}
    </Button>
  )

  return (
    <div className="grid gap-4">
      <PageHeader
        title={t("leads.title")}
        description={tp("leads.count", leads.length)}
        actions={newButton}
      />
      <SearchInput value={q} onChange={onSearch} placeholder={t("leads.search")} />

      {leads.length === 0 ? (
        <EmptyState
          title={search.q ? t("leads.noMatch") : t("leads.empty")}
          hint={
            search.q ? t("leads.noMatchHint") : t("leads.emptyHint")
          }
          action={!search.q ? newButton : undefined}
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("leads.col.name")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("leads.col.email")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("leads.col.phone")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("leads.col.country")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("leads.col.origin")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("leads.col.company")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("leads.col.added")}</TableHead>
                <TableHead className="text-right">{t("leads.col.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map((c) => {
                const name = fullName(c)
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium whitespace-normal">
                      <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="hover:underline">
                        {name}
                      </Link>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{c.email ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden md:table-cell">{c.phone ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden md:table-cell whitespace-nowrap">{c.country ? countryLabel(c.country, lang) : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {c.source ? (
                        <span className="grid max-w-48">
                          <span className="truncate">{tv("source", c.source)}</span>
                          {c.campaign && <span className="truncate text-xs text-muted-foreground">{c.campaign}</span>}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{c.companyName ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden md:table-cell">{formatDate(c.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" aria-label={t("leads.convertAria", { name })} onClick={() => convert(c)}>
                          <UserCheckIcon /> <span className="hidden sm:inline">{t("leads.convert")}</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("leads.dealAria", { name })}
                          title={t("leads.deal")}
                          onClick={() => void navigate({ to: "/deals", search: { vue: "liste", contact: c.id } })}
                        >
                          <HandshakeIcon />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t("leads.editAria", { name })} onClick={() => edit(c)}>
                          <PencilIcon />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t("leads.archiveAria", { name })} onClick={() => setToArchive(c)}>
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
        title={t("leads.archiveTitle")}
        description={toArchive ? t("leads.archiveText", { name: fullName(toArchive) }) : ""}
        confirmLabel={t("common.archive")}
        onConfirm={async () => {
          if (toArchive) await run(() => archiveContact({ data: { id: toArchive.id } }), t("leads.archived"))
        }}
      />
    </div>
  )
}
