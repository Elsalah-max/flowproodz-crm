import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { EyeIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { ConfirmDialog, EmptyState, PageHeader, Pill, SearchInput, SelectNative, useAction } from "@/components/crm/kit"
import { StatusPill } from "@/components/billing/billing-ui"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { formatDate, formatMoneyExact } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { deleteInvoice, getBillingStats, listInvoices } from "@/server/billing"
import type { InvoiceRow } from "@/server/billing"

const STATUSES = ["all", "draft", "sent", "partial", "paid", "overdue", "void", "cert"] as const

export const Route = createFileRoute("/_app/billing/")({
  validateSearch: z.object({ q: z.string().optional(), statut: z.enum(STATUSES).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ q: search.q, statut: search.statut }),
  loader: async ({ deps }) => {
    const today = localToday()
    const [invoices, stats] = await Promise.all([
      listInvoices({ data: { today, q: deps.q, status: deps.statut } }),
      getBillingStats({ data: { today } }),
    ])
    return { invoices, stats }
  },
  component: InvoicesPage,
})

function Kpi({ label, value, hint, testId, tone }: { label: string; value: string; hint?: string; testId: string; tone?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${tone ?? ""}`} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function InvoicesPage() {
  const { invoices, stats } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const t = useT()
  const cur = session.currency
  const [q, setQ] = useState(search.q ?? "")
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const [toDelete, setToDelete] = useState<InvoiceRow | null>(null)
  const { run } = useAction()

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(setTimeout(() => void navigate({ search: (s) => ({ ...s, q: value || undefined }), replace: true }), 250))
  }

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t("bill.title")}
        description={t("bill.subtitle")}
        actions={
          <Button nativeButton={false} render={<Link to="/billing/new" />}>
            <PlusIcon /> {t("bill.new")}
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testId="kpi-collected-month" label={t("bill.kpi.collectedMonth")} value={formatMoneyExact(stats.collectedMonth, cur)} />
        <Kpi testId="kpi-collected-year" label={t("bill.kpi.collectedYear")} value={formatMoneyExact(stats.collectedYear, cur)} hint={`${t("bill.kpi.invoiced")} : ${formatMoneyExact(stats.invoicedYear, cur)}`} />
        <Kpi testId="kpi-outstanding" label={t("bill.kpi.outstanding")} value={formatMoneyExact(stats.outstanding, cur)} hint={t("bill.kpi.invoicesCount", { count: stats.outstandingCount })} />
        <Kpi testId="kpi-overdue" label={t("bill.kpi.overdue")} value={formatMoneyExact(stats.overdue, cur)} hint={t("bill.kpi.invoicesCount", { count: stats.overdueCount })} tone={stats.overdue > 0 ? "text-destructive" : ""} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={onSearch} placeholder={t("bill.searchPlaceholder")} />
        <SelectNative
          ariaLabel={t("bill.col.status")}
          className="w-52"
          value={search.statut ?? "all"}
          options={STATUSES.map((s) => ({ value: s, label: s === "all" ? t("bill.allStatuses") : t(`bill.status.${s}` as TKey) }))}
          onChange={(v) => void navigate({ search: (s) => ({ ...s, statut: v === "all" ? undefined : (v as (typeof STATUSES)[number]) }) })}
        />
      </div>

      {invoices.length === 0 ? (
        <EmptyState
          title={search.q || search.statut ? t("bill.noMatch") : t("bill.empty")}
          hint={search.q || search.statut ? undefined : t("bill.emptyHint")}
          action={
            !search.q && !search.statut ? (
              <Button nativeButton={false} render={<Link to="/billing/new" />}>
                <PlusIcon /> {t("bill.new")}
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
                <TableHead className="hidden md:table-cell">{t("bill.col.issue")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("bill.col.due")}</TableHead>
                <TableHead className="hidden md:table-cell text-right">{t("bill.col.total")}</TableHead>
                <TableHead className="hidden md:table-cell text-right">{t("bill.col.paid")}</TableHead>
                <TableHead className="text-right">{t("bill.col.balance")}</TableHead>
                <TableHead>{t("bill.col.status")}</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="font-medium">
                    <Link to="/billing/$invoiceId" params={{ invoiceId: i.id }} className="hover:underline">
                      {i.number}
                    </Link>
                  </TableCell>
                  <TableCell>{i.clientName}</TableCell>
                  <TableCell className="hidden md:table-cell">{formatDate(i.issueDate)}</TableCell>
                  <TableCell className={`hidden md:table-cell ${i.status === "overdue" ? "font-medium text-destructive" : ""}`}>{formatDate(i.dueDate)}</TableCell>
                  <TableCell className="hidden md:table-cell text-right tabular-nums">{formatMoneyExact(i.total, i.currency)}</TableCell>
                  <TableCell className="hidden md:table-cell text-right tabular-nums">{formatMoneyExact(i.paid, i.currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoneyExact(i.balance, i.currency)}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <StatusPill status={i.status} />
                      {i.withholding > 0 && !i.certReceived && i.status !== "draft" && i.status !== "void" && (
                        <span title={t("rs.list.certTitle")} data-testid="rs-pill">
                          <Pill tone="amber">{t("rs.list.cert")}</Pill>
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={`${t("bill.action.view")} ${i.number}`} nativeButton={false} render={<Link to="/billing/$invoiceId" params={{ invoiceId: i.id }} />}>
                        <EyeIcon />
                      </Button>
                      {i.status === "draft" && (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label={`${t("bill.action.edit")} ${i.number}`} nativeButton={false} render={<Link to="/billing/edit/$invoiceId" params={{ invoiceId: i.id }} />}>
                            <PencilIcon />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`${t("bill.action.delete")} ${i.number}`} onClick={() => setToDelete(i)}>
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
        title={t("bill.confirm.deleteTitle")}
        description={toDelete ? t("bill.confirm.deleteText", { number: toDelete.number }) : ""}
        confirmLabel={t("bill.action.delete")}
        onConfirm={async () => {
          if (toDelete) await run(() => deleteInvoice({ data: { id: toDelete.id } }), t("bill.toast.deleted"))
        }}
      />
    </div>
  )
}
