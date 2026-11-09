import { Link, createFileRoute } from "@tanstack/react-router"
import { AlertTriangleIcon, PlusIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { EmptyState, PageHeader } from "@/components/crm/kit"
import { RecurrenceStatusPill, useEvery } from "@/components/billing/recurring-ui"
import { useT } from "@/i18n"
import { formatDate, formatMoneyExact } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { listRecurrences } from "@/server/recurring"

export const Route = createFileRoute("/_app/billing/recurring/")({
  loader: () => listRecurrences({ data: { today: localToday() } }),
  component: RecurringPage,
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

function RecurringPage() {
  const { list, stats } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const every = useEvery()
  const cur = session.currency
  const m = (v: number) => formatMoneyExact(v, cur)

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t("rec.title")}
        description={t("rec.subtitle")}
        actions={
          <Button nativeButton={false} render={<Link to="/billing/recurring/new" />}>
            <PlusIcon /> {t("rec.new")}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("rec.kpi.active")} value={String(stats.active)} testId="kpi-rec-active" />
        <Kpi label={t("rec.kpi.monthly")} value={m(stats.monthly)} hint={t("rec.kpi.monthlyHint")} testId="kpi-rec-monthly" />
        <Kpi label={t("rec.kpi.yearly")} value={m(stats.yearly)} testId="kpi-rec-yearly" />
        <Kpi label={t("rec.kpi.next30")} value={m(stats.next30Amount)} hint={t("rec.kpi.next30Hint", { n: stats.next30Count })} testId="kpi-rec-next30" />
      </div>

      {list.length === 0 ? (
        <EmptyState
          title={t("rec.empty")}
          hint={t("rec.emptyHint")}
          action={
            <Button nativeButton={false} render={<Link to="/billing/recurring/new" />}>
              <PlusIcon /> {t("rec.new")}
            </Button>
          }
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("bill.col.client")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("rec.col.frequency")}</TableHead>
                <TableHead>{t("rec.col.next")}</TableHead>
                <TableHead className="text-right">{t("rec.col.amount")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("rec.col.mode")}</TableHead>
                <TableHead>{t("bill.col.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r) => (
                <TableRow key={r.id} data-testid="rec-row">
                  <TableCell>
                    <Link to="/billing/recurring/$recurrenceId" params={{ recurrenceId: r.id }} className="font-medium hover:underline">
                      {r.clientName}
                    </Link>
                    <p className="max-w-56 truncate text-xs text-muted-foreground">{r.description}</p>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{every(r.intervalMonths)}</TableCell>
                  <TableCell className="whitespace-nowrap">{r.status === "ended" ? "—" : formatDate(r.nextDate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m(r.amount)}</TableCell>
                  <TableCell className="hidden md:table-cell">{t(r.mode === "send" ? "rec.mode.sendShort" : "rec.mode.draftShort")}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <RecurrenceStatusPill status={r.status} />
                      {r.lastError && (
                        <span title={r.lastError} className="text-amber-600" aria-label={t("rec.errorShort")}>
                          <AlertTriangleIcon className="size-4" />
                        </span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
