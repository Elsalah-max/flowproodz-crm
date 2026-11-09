import { useState } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { DownloadIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field, PageHeader, Pill } from "@/components/crm/kit"
import { StatusPill } from "@/components/billing/billing-ui"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate, formatMoneyExact } from "@/lib/format"
import { addDays, currencyDecimals, localToday, roundTo, taxBreakdown } from "@/lib/invoice-math"
import type { InvoiceStatus } from "@/lib/invoice-math"
import { getAccountingData, getBillingStats } from "@/server/billing"

export const Route = createFileRoute("/_app/billing/revenue")({
  loader: () => getBillingStats({ data: { today: localToday() } }),
  component: RevenuePage,
})

function Kpi({ label, value, testId, hint, tone }: { label: string; value: string; testId: string; hint?: string; tone?: string }) {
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

function csvCell(v: string | number | null | undefined) {
  const s = String(v ?? "")
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function download(name: string, rows: (string | number | null | undefined)[][]) {
  const csv = "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

function RevenuePage() {
  const stats = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const { t, lang } = useI18n()
  const cur = session.currency
  const decimals = currencyDecimals(cur)
  const today = localToday()
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today)
  const [busy, setBusy] = useState(false)

  // Nombre au format du tableur : virgule décimale en français, point en anglais.
  const n = (v: number) => (lang === "fr" ? v.toFixed(decimals).replace(".", ",") : v.toFixed(decimals))
  const monthLabel = (m: string) => new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { month: "short" }).format(new Date(`${m}-01T12:00:00`))
  const chart = stats.series.map((s) => ({ ...s, label: monthLabel(s.month) }))
  const hasChart = chart.some((s) => s.invoiced > 0 || s.collected > 0)
  const maxTop = Math.max(1, ...stats.topClients.map((c) => c.total))

  const exportCsv = async (kind: "sales" | "payments" | "vat") => {
    setBusy(true)
    try {
      const d = await getAccountingData({ data: { from, to } })
      const stamp = `${from}_${to}`
      if (kind === "sales") {
        if (d.invoices.length === 0) return toast.error(t("bill.export.empty"))
        download(`journal-des-ventes-${stamp}.csv`, [
          [t("bill.col.number"), t("bill.col.issue"), t("bill.col.due"), t("bill.col.client"), t("bill.doc.taxId"), t("bill.form.subtotal"), t("bill.form.taxTotal"), t("bill.form.stamp"), t("bill.form.total"), t("rs.export.withholding"), t("rs.form.net"), t("rs.export.cert")],
          ...d.invoices.map((i) => [
            i.number,
            i.issueDate,
            i.dueDate,
            i.clientName,
            i.clientTaxId,
            n(i.subtotal),
            n(i.taxTotal),
            n(i.stamp),
            n(i.total),
            n(i.withholding),
            n(roundTo(i.total - i.withholding, decimals)),
            i.withholdingCertDate ? [i.withholdingCertRef, i.withholdingCertDate].filter(Boolean).join(" — ") : "",
          ]),
        ])
      } else if (kind === "payments") {
        if (d.payments.length === 0) return toast.error(t("bill.export.empty"))
        download(`encaissements-${stamp}.csv`, [
          [t("bill.pay.date"), t("bill.col.number"), t("bill.col.client"), t("bill.pay.amount"), t("bill.pay.method"), t("bill.pay.reference")],
          ...d.payments.map((p) => [p.paidAt, p.number, p.clientName, n(p.amount), t(`bill.pay.method.${p.method}` as TKey), p.reference]),
        ])
      } else {
        const lines = d.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate }))
        const rows = taxBreakdown(lines, decimals)
        if (rows.length === 0) return toast.error(t("bill.export.empty"))
        download(`tva-collectee-${stamp}.csv`, [
          [t("bill.form.tax"), t("bill.doc.base"), t("bill.form.taxTotal")],
          ...rows.map((r) => [r.rate, n(r.base), n(r.tax)]),
          ["Total", n(roundTo(rows.reduce((s, r) => s + r.base, 0), decimals)), n(roundTo(rows.reduce((s, r) => s + r.tax, 0), decimals))],
        ])
      }
      toast.ok(t("dash.exported"))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const order: InvoiceStatus[] = ["draft", "sent", "partial", "paid", "overdue", "void"]

  return (
    <div className="grid gap-5">
      <PageHeader title={t("bill.rev.title")} description={t("bill.rev.subtitle")} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testId="rev-collected-month" label={t("bill.kpi.collectedMonth")} value={formatMoneyExact(stats.collectedMonth, cur)} />
        <Kpi testId="rev-collected-year" label={t("bill.kpi.collectedYear")} value={formatMoneyExact(stats.collectedYear, cur)} hint={`${t("bill.kpi.invoiced")} : ${formatMoneyExact(stats.invoicedYear, cur)}`} />
        <Kpi testId="rev-outstanding" label={t("bill.kpi.outstanding")} value={formatMoneyExact(stats.outstanding, cur)} hint={t("bill.kpi.invoicesCount", { count: stats.outstandingCount })} />
        <Kpi testId="rev-overdue" label={t("bill.kpi.overdue")} value={formatMoneyExact(stats.overdue, cur)} hint={t("bill.kpi.invoicesCount", { count: stats.overdueCount })} tone={stats.overdue > 0 ? "text-destructive" : ""} />
      </div>

      <section className="rounded-xl border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium">{t("bill.rev.chart")}</h2>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[#17212B] dark:bg-[#F6F4F1]" />{t("bill.rev.invoiced")}</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" />{t("bill.rev.collected")}</span>
          </div>
        </div>
        {hasChart ? (
          <div className="h-64" role="img" aria-label={t("bill.rev.chart")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                  formatter={(v) => formatMoneyExact(Number(v), cur)}
                  contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                />
                <Bar dataKey="invoiced" name={t("bill.rev.invoiced")} fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="collected" name={t("bill.rev.collected")} fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("bill.rev.noData")}</p>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5">
          <h2 className="mb-3 font-medium">{t("bill.rev.unpaid")}</h2>
          {stats.unpaid.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("bill.rev.noUnpaid")}</p>
          ) : (
            <ul className="divide-y">
              {stats.unpaid.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <Link to="/billing/$invoiceId" params={{ invoiceId: u.id }} className="font-medium hover:underline">
                      {u.number}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {u.clientName} · {t("bill.rev.dueOn", { date: formatDate(u.dueDate) })}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {u.overdue && <Pill tone="red">{t("bill.rev.late")}</Pill>}
                    <span className="tabular-nums font-medium">{formatMoneyExact(u.balance, cur)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border bg-card p-5">
          <h2 className="mb-3 font-medium">{t("bill.rev.topClients")}</h2>
          {stats.topClients.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("bill.rev.noData")}</p>
          ) : (
            <ol className="grid gap-3">
              {stats.topClients.map((c, i) => (
                <li key={c.name} className="grid gap-1">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate"><span className="mr-2 text-muted-foreground">{i + 1}</span>{c.name}</span>
                    <span className="shrink-0 font-medium tabular-nums">{formatMoneyExact(c.total, cur)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(c.total / maxTop) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
          <h3 className="mt-6 mb-2 text-sm font-medium">{t("bill.rev.breakdown")}</h3>
          <div className="flex flex-wrap gap-2">
            {order.map((s) => (
              <span key={s} className="flex items-center gap-1.5 text-xs">
                <StatusPill status={s} />
                <span className="font-medium tabular-nums">{stats.counts[s]}</span>
              </span>
            ))}
          </div>
        </section>
      </div>

      {stats.withholding.count > 0 && (
        <section className="rounded-xl border bg-card p-5" data-testid="rs-revenue">
          <h2 className="font-medium">{t("rs.rev.title", { year: today.slice(0, 4) })}</h2>
          <p className="mb-4 text-sm text-muted-foreground">{t("rs.rev.hint")}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Kpi label={t("rs.rev.total")} value={formatMoneyExact(stats.withholding.total, cur)} testId="kpi-rs-total" hint={t("rs.rev.count", { n: stats.withholding.count })} />
            <Kpi label={t("rs.rev.received")} value={formatMoneyExact(stats.withholding.received, cur)} testId="kpi-rs-received" />
            <Kpi
              label={t("rs.rev.missing")}
              value={formatMoneyExact(stats.withholding.missingAmount, cur)}
              testId="kpi-rs-missing"
              hint={t("rs.rev.missingCount", { n: stats.withholding.missingCount })}
              tone={stats.withholding.missingCount > 0 ? "text-amber-700 dark:text-amber-300" : undefined}
            />
          </div>
          {stats.withholding.missingCount === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">{t("rs.rev.allOk")}</p>
          ) : (
            <>
              <ul className="mt-4 divide-y">
                {stats.withholding.missing.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <Link to="/billing/$invoiceId" params={{ invoiceId: r.id }} className="font-medium hover:underline">
                        {r.number}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {r.clientName} · {formatDate(r.issueDate)}
                      </p>
                    </div>
                    <span className="shrink-0 font-medium tabular-nums">{formatMoneyExact(r.amount, cur)}</span>
                  </li>
                ))}
              </ul>
              <Link to="/billing" search={{ statut: "cert" }} className="mt-2 inline-block text-sm font-medium text-primary hover:underline">
                {t("rs.rev.seeAll")}
              </Link>
            </>
          )}
        </section>
      )}

      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-medium">{t("bill.export.title")}</h2>
        <p className="mb-4 text-sm text-muted-foreground">{t("bill.export.hint")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("bill.export.from")} htmlFor="ex-from">
            <Input id="ex-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t("bill.export.to")} htmlFor="ex-to">
            <Input id="ex-to" type="date" value={to} min={from} max={addDays(today, 3650)} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Button variant="outline" disabled={busy} onClick={() => void exportCsv("sales")}>
            <DownloadIcon /> {t("bill.export.sales")}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void exportCsv("payments")}>
            <DownloadIcon /> {t("bill.export.payments")}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void exportCsv("vat")}>
            <DownloadIcon /> {t("bill.export.vat")}
          </Button>
        </div>
      </section>
    </div>
  )
}
