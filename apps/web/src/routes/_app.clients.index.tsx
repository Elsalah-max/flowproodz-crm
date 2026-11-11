import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { MegaphoneIcon } from "lucide-react"
import { z } from "zod"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { EmptyState, PageHeader, Pill, SearchInput } from "@/components/crm/kit"
import { formatMoney, formatDate, fullName } from "@/lib/format"
import { listClients } from "@/server/clients"
import { useI18n } from "@/i18n"

/** Clients actifs : ce qui a été fait et gagné avec chacun, séparé des prospects. */
export const Route = createFileRoute("/_app/clients/")({
  validateSearch: z.object({ q: z.string().optional() }),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => listClients({ data: { q: deps.q } }),
  component: ClientsPage,
})

function ClientsPage() {
  const clients = Route.useLoaderData()
  const { t, tp } = useI18n()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [q, setQ] = useState(search.q ?? "")
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(setTimeout(() => void navigate({ search: { q: value || undefined }, replace: true }), 250))
  }

  return (
    <div className="grid gap-4">
      <PageHeader title={t("clients.title")} description={tp("clients.count", clients.length)} />
      <SearchInput value={q} onChange={onSearch} placeholder={t("clients.search")} />

      {clients.length === 0 ? (
        <EmptyState title={search.q ? t("clients.noMatch") : t("clients.empty")} hint={search.q ? t("clients.noMatchHint") : t("clients.emptyHint")} />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("clients.col.name")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("clients.col.company")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("clients.col.owner")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("clients.col.since")}</TableHead>
                <TableHead className="text-right">{t("clients.col.billed")}</TableHead>
                <TableHead className="text-right">{t("clients.col.due")}</TableHead>
                <TableHead className="hidden sm:table-cell text-right">{t("clients.col.campaigns")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((c) => {
                const name = fullName(c)
                const due = c.billed - c.paid
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium whitespace-normal">
                      <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="hover:underline">
                        {name}
                      </Link>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{c.companyName ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden lg:table-cell">{c.ownerName ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden lg:table-cell">{c.clientSince ? formatDate(c.clientSince) : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(c.billed)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {due > 0 ? <Pill tone="amber">{formatMoney(due)}</Pill> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-right">
                      {c.campaigns > 0 ? (
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          <MegaphoneIcon className="size-3.5" /> {c.campaigns}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
