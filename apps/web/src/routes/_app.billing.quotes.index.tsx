import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { EyeIcon, PencilIcon, PlusIcon, ReceiptTextIcon, Trash2Icon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { ConfirmDialog, EmptyState, PageHeader, SearchInput, SelectNative, useAction } from "@/components/crm/kit"
import { QuoteStatusPill } from "@/components/billing/billing-ui"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { formatDate, formatMoneyExact } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { deleteQuote, listQuotes } from "@/server/quotes"
import type { QuoteRow } from "@/server/quotes"

const STATUSES = ["all", "draft", "sent", "accepted", "declined", "expired"] as const

export const Route = createFileRoute("/_app/billing/quotes/")({
  validateSearch: z.object({ q: z.string().optional(), statut: z.enum(STATUSES).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ q: search.q, statut: search.statut }),
  loader: ({ deps }) => listQuotes({ data: { today: localToday(), q: deps.q, status: deps.statut } }),
  component: QuotesPage,
})

function Kpi({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums" data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function QuotesPage() {
  const { quotes, stats } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const t = useT()
  const cur = session.currency
  const [q, setQ] = useState(search.q ?? "")
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const [toDelete, setToDelete] = useState<QuoteRow | null>(null)
  const { run } = useAction()

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(setTimeout(() => void navigate({ search: (s) => ({ ...s, q: value || undefined }), replace: true }), 250))
  }
  const filtered = !!(search.q || search.statut)

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t("quote.title")}
        description={t("quote.subtitle")}
        actions={
          <Button nativeButton={false} render={<Link to="/billing/quotes/new" />}>
            <PlusIcon /> {t("quote.new")}
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testId="kpi-q-pending" label={t("quote.kpi.pending")} value={formatMoneyExact(stats.pendingTotal, cur)} hint={t("quote.kpi.count", { count: stats.pendingCount })} />
        <Kpi testId="kpi-q-accepted" label={t("quote.kpi.accepted")} value={formatMoneyExact(stats.acceptedTotal, cur)} hint={t("quote.kpi.count", { count: stats.acceptedCount })} />
        <Kpi testId="kpi-q-rate" label={t("quote.kpi.rate")} value={stats.rate === null ? "—" : `${stats.rate} %`} hint={t("quote.kpi.rateHint")} />
        <Kpi testId="kpi-q-toinvoice" label={t("quote.kpi.toInvoice")} value={String(stats.toInvoice)} hint={t("quote.kpi.toInvoiceHint")} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={onSearch} placeholder={t("bill.searchPlaceholder")} />
        <SelectNative
          ariaLabel={t("bill.col.status")}
          className="w-52"
          value={search.statut ?? "all"}
          options={STATUSES.map((s) => ({ value: s, label: s === "all" ? t("bill.allStatuses") : t(`quote.status.${s}` as TKey) }))}
          onChange={(v) => void navigate({ search: (s) => ({ ...s, statut: v === "all" ? undefined : (v as (typeof STATUSES)[number]) }) })}
        />
      </div>

      {quotes.length === 0 ? (
        <EmptyState
          title={filtered ? t("bill.noMatch") : t("quote.empty")}
          hint={filtered ? undefined : t("quote.emptyHint")}
          action={
            !filtered ? (
              <Button nativeButton={false} render={<Link to="/billing/quotes/new" />}>
                <PlusIcon /> {t("quote.new")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("bill.col.number")}</TableHead>
                <TableHead>{t("bill.col.client")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("quote.col.date")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("quote.col.validUntil")}</TableHead>
                <TableHead className="text-right">{t("bill.col.total")}</TableHead>
                <TableHead>{t("bill.col.status")}</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotes.map((r) => (
                <TableRow key={r.id} data-testid="quote-row">
                  <TableCell className="font-medium">
                    <Link to="/billing/quotes/$quoteId" params={{ quoteId: r.id }} className="hover:underline">
                      {r.number}
                    </Link>
                  </TableCell>
                  <TableCell>{r.clientName}</TableCell>
                  <TableCell className="hidden md:table-cell">{formatDate(r.issueDate)}</TableCell>
                  <TableCell className={`hidden md:table-cell ${r.status === "expired" ? "font-medium text-amber-700 dark:text-amber-300" : ""}`}>{formatDate(r.validUntil)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoneyExact(r.total, r.currency)}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1">
                      <QuoteStatusPill status={r.status} />
                      {r.invoiceId && (
                        <span title={t("quote.invoiced")} aria-label={t("quote.invoiced")}>
                          <ReceiptTextIcon className="size-4 text-emerald-600" />
                        </span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={`${t("bill.action.view")} ${r.number}`} nativeButton={false} render={<Link to="/billing/quotes/$quoteId" params={{ quoteId: r.id }} />}>
                        <EyeIcon />
                      </Button>
                      {r.status === "draft" && (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label={`${t("bill.action.edit")} ${r.number}`} nativeButton={false} render={<Link to="/billing/quotes/edit/$quoteId" params={{ quoteId: r.id }} />}>
                            <PencilIcon />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`${t("bill.action.delete")} ${r.number}`} onClick={() => setToDelete(r)}>
                            <Trash2Icon />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t("quote.confirm.deleteTitle")}
        description={toDelete ? t("quote.confirm.deleteText", { number: toDelete.number }) : ""}
        confirmLabel={t("bill.action.delete")}
        onConfirm={async () => {
          if (toDelete) await run(() => deleteQuote({ data: { id: toDelete.id } }), t("quote.toast.deleted"))
        }}
      />
    </div>
  )
}
