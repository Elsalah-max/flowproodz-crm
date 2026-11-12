import { useState } from "react"
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { AlertTriangleIcon, ArrowLeftIcon, PauseIcon, PencilIcon, PlayIcon, Trash2Icon, ZapIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { ConfirmDialog, EmptyState, PageHeader, useAction } from "@/components/crm/kit"
import { StatusPill } from "@/components/billing/billing-ui"
import { RecurrenceStatusPill, useEvery } from "@/components/billing/recurring-ui"
import { toast } from "@/components/toast"
import { useT } from "@/i18n"
import { errorMessage, formatDate, formatMoneyExact } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import type { InvoiceStatus } from "@/lib/invoice-math"
import { deleteRecurrence, getRecurrence, runRecurrenceNow, setRecurrenceStatus } from "@/server/recurring"

export const Route = createFileRoute("/_app/billing/recurring/$recurrenceId")({
  loader: ({ params }) => getRecurrence({ data: { id: params.recurrenceId } }),
  errorComponent: ({ error }) => (
    <EmptyState
      title={errorMessage(error)}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/billing/recurring" />}>
          <ArrowLeftIcon /> Factures récurrentes
        </Button>
      }
    />
  ),
  component: RecurrenceDetail,
})

function RecurrenceDetail() {
  const { recurrence: r, invoices, upcoming, emailReady } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const every = useEvery()
  const navigate = useNavigate()
  const router = useRouter()
  const { run, busy } = useAction()
  const [confirm, setConfirm] = useState<"now" | "delete" | null>(null)
  const m = (v: number) => formatMoneyExact(v, session.currency)

  const createNow = async () => {
    try {
      const g = await runRecurrenceNow({ data: { id: r.id, today: localToday() } })
      toast.ok(t(g.emailed ? "rec.toast.generatedSent" : "rec.toast.generated", { number: g.number }))
      if (g.error) toast.error(g.error)
      await router.invalidate()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="grid max-w-5xl gap-5">
      <Link to="/billing/recurring" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeftIcon className="size-4" /> {t("rec.title")}
      </Link>
      <PageHeader
        title={r.clientName}
        description={t("rec.detail.summary", { every: every(r.intervalMonths).toLowerCase(), amount: m(r.total) })}
        actions={
          <div className="flex flex-wrap gap-2">
            {r.status !== "ended" && (
              <Button onClick={() => setConfirm("now")} disabled={busy} data-testid="rec-now">
                <ZapIcon /> {t("rec.action.now")}
              </Button>
            )}
            {r.status === "active" && (
              <Button
                variant="outline"
                disabled={busy}
                data-testid="rec-pause"
                onClick={() => run(() => setRecurrenceStatus({ data: { id: r.id, status: "paused", today: localToday() } }), t("rec.toast.paused"))}
              >
                <PauseIcon /> {t("rec.action.pause")}
              </Button>
            )}
            {r.status === "paused" && (
              <Button
                variant="outline"
                disabled={busy}
                data-testid="rec-resume"
                onClick={() => run(() => setRecurrenceStatus({ data: { id: r.id, status: "active", today: localToday() } }), t("rec.toast.resumed"))}
              >
                <PlayIcon /> {t("rec.action.resume")}
              </Button>
            )}
            <Button variant="outline" nativeButton={false} render={<Link to="/billing/recurring/edit/$recurrenceId" params={{ recurrenceId: r.id }} />}>
              <PencilIcon /> {t("rec.action.edit")}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm("delete")} aria-label={t("rec.action.delete")}>
              <Trash2Icon />
            </Button>
          </div>
        }
      />

      {r.lastError && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200" data-testid="rec-error">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" /> {r.lastError}
        </p>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <section className="grid content-start gap-1 rounded-xl border bg-card p-4" data-testid="rec-next">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">{t("rec.detail.next")}</h2>
            <RecurrenceStatusPill status={r.status} />
          </div>
          {r.status === "ended" ? (
            <p className="text-sm text-muted-foreground">{t("rec.detail.ended", { date: r.endDate ? formatDate(r.endDate) : "—" })}</p>
          ) : (
            <>
              <p className="text-2xl font-semibold tracking-tight">{formatDate(r.nextDate)}</p>
              {r.status === "paused" && <p className="text-xs text-muted-foreground">{t("rec.detail.pausedHint")}</p>}
              {upcoming.length > 1 && (
                <p className="text-xs text-muted-foreground">
                  {t("rec.detail.then")} {upcoming.slice(1).map((d) => formatDate(d)).join(", ")}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{r.endDate ? t("rec.detail.until", { date: formatDate(r.endDate) }) : t("rec.detail.noEnd")}</p>
            </>
          )}
        </section>
        <section className="grid content-start gap-1 rounded-xl border bg-card p-4" data-testid="rec-mode">
          <h2 className="text-sm font-medium">{t("rec.form.mode")}</h2>
          <p className="text-sm">{t(r.mode === "send" ? "rec.mode.send" : "rec.mode.draft")}</p>
          <p className="text-xs text-muted-foreground">
            {r.mode === "send" ? t("rec.detail.sendTo", { email: r.clientEmail ?? "—" }) : t("rec.mode.draftHint")}
          </p>
          {r.mode === "send" && !emailReady && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t("rec.detail.noMail")}{" "}
              <Link to="/integrations" className="underline">
                {t("rec.detail.noMailLink")}
              </Link>
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">{t("rec.detail.terms", { n: r.termsDays })}</p>
        </section>
        <section className="grid content-start gap-1 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">{t("rec.detail.count")}</h2>
          <p className="text-2xl font-semibold tracking-tight tabular-nums" data-testid="rec-count">
            {r.generatedCount}
          </p>
          <p className="text-xs text-muted-foreground">{t("rec.detail.countHint", { amount: m(invoices.reduce((n, i) => n + (i.status === "void" ? 0 : i.total), 0)) })}</p>
        </section>
      </div>

      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <h2 className="text-sm font-medium">{t("rec.detail.lines")}</h2>
        <ul className="divide-y text-sm">
          {r.items.map((i, idx) => (
            <li key={idx} className="flex justify-between gap-3 py-2">
              <span className="min-w-0">
                {i.description} <span className="text-muted-foreground">× {i.quantity}</span>
              </span>
              <span className="shrink-0 tabular-nums">{m(i.quantity * i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <div className="ml-auto grid w-full max-w-xs gap-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">{t("bill.form.subtotal")}</span>
            <span className="tabular-nums">{m(r.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">{t("bill.form.taxTotal")}</span>
            <span className="tabular-nums">{m(r.taxTotal)}</span>
          </div>
          {r.stamp > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("bill.form.stamp")}</span>
              <span className="tabular-nums">{m(r.stamp)}</span>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <span>{t("bill.form.total")}</span>
            <span className="tabular-nums" data-testid="rec-total">
              {m(r.total)}
            </span>
          </div>
          {r.withholdingRate > 0 && (
            <p className="text-xs text-muted-foreground">{t("rec.detail.withholding", { rate: String(r.withholdingRate).replace(".", ",") })}</p>
          )}
        </div>
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="rec-history">
        <h2 className="text-sm font-medium">{t("rec.detail.history")}</h2>
        {invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("rec.detail.noHistory")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("bill.col.number")}</TableHead>
                <TableHead>{t("bill.col.issue")}</TableHead>
                <TableHead className="text-right">{t("bill.col.total")}</TableHead>
                <TableHead>{t("bill.col.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Link to="/billing/$invoiceId" params={{ invoiceId: i.id }} className="font-medium hover:underline">
                      {i.number}
                    </Link>
                  </TableCell>
                  <TableCell>{formatDate(i.issueDate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m(i.total)}</TableCell>
                  <TableCell>
                    <StatusPill status={i.status as InvoiceStatus} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <ConfirmDialog
        open={confirm === "now"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("rec.confirm.nowTitle")}
        description={t(r.mode === "send" ? "rec.confirm.nowTextSend" : "rec.confirm.nowText", { date: formatDate(r.nextDate) })}
        confirmLabel={t("rec.action.now")}
        onConfirm={createNow}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("rec.confirm.deleteTitle")}
        description={t("rec.confirm.deleteText")}
        confirmLabel={t("rec.action.delete")}
        onConfirm={async () => {
          await deleteRecurrence({ data: { id: r.id } })
          toast.ok(t("rec.toast.deleted"))
          await navigate({ to: "/billing/recurring" })
        }}
      />
    </div>
  )
}
