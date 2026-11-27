import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { DownloadIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { z } from "zod"
import type { ReactNode } from "react"
import { Button } from "@workspace/ui/components/button"
import { PageHeader } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { formatDate, formatMoneyExact } from "@/lib/format"
import { addDays, localToday } from "@/lib/invoice-math"
import { getReports } from "@/server/reports"

const PERIODS = ["mois", "mois-precedent", "trimestre", "annee", "12m", "annee-precedente"] as const
type Period = (typeof PERIODS)[number]

/** Bornes AAAA-MM-JJ (incluses) de la période, à partir d'aujourd'hui. */
function periodRange(p: Period, today = localToday()) {
  const [y, m] = today.split("-").map(Number) as [number, number]
  const iso = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10)
  switch (p) {
    case "mois":
      return { from: iso(y, m, 1), to: today }
    case "mois-precedent":
      return { from: iso(y, m - 1, 1), to: iso(y, m, 0) }
    case "trimestre": {
      const q = Math.floor((m - 1) / 3) * 3 + 1
      return { from: iso(y, q, 1), to: today }
    }
    case "annee":
      return { from: iso(y, 1, 1), to: today }
    case "12m":
      return { from: addDays(today, -364), to: today }
    case "annee-precedente":
      return { from: iso(y - 1, 1, 1), to: iso(y - 1, 12, 31) }
  }
}

export const Route = createFileRoute("/_app/reports")({
  validateSearch: z.object({ periode: z.enum(PERIODS).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ periode: search.periode ?? "mois" }),
  loader: ({ deps }) => getReports({ data: { ...periodRange(deps.periode), today: localToday() } }),
  component: ReportsPage,
})

type Row = (string | number | null | undefined)[]

function downloadCsv(name: string, rows: Row[], lang: "fr" | "en") {
  const cell = (v: Row[number]) => {
    const s = typeof v === "number" ? (lang === "fr" ? String(v).replace(".", ",") : String(v)) : String(v ?? "")
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Kpi({ label, value, hint, testId, tone }: { label: string; value: string; hint?: string; testId: string; tone?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${tone ?? ""}`} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function Card({ title, hint, onExport, children, id }: { title: string; hint?: string; onExport?: () => void; children: ReactNode; id: string }) {
  const { t } = useI18n()
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={id} className="font-medium">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {onExport && (
          <Button variant="ghost" size="sm" onClick={onExport} aria-label={`${t("rep.export")} — ${title}`}>
            <DownloadIcon /> CSV
          </Button>
        )}
      </div>
      {children}
    </section>
  )
}

/** Tableau qui défile horizontalement dans sa carte sur petit écran. */
function Table({ head, rows, testId, empty }: { head: string[]; rows: ReactNode[][]; testId: string; empty: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm" data-testid={testId}>
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`px-1 py-2 font-medium ${i > 0 ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-b last:border-0">
              {r.map((c, ci) => (
                <td key={ci} className={`px-1 py-2 ${ci > 0 ? "text-right tabular-nums" : "font-medium"}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ReportsPage() {
  const r = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const { periode = "mois" } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { t, tv, lang } = useI18n()
  const cur = session.currency
  const m = (v: number) => formatMoneyExact(v, cur)
  const p = (v: number | null) => (v === null ? "—" : `${v} %`)
  const s = r.summary
  const stamp = `${r.period.from}_${r.period.to}`
  const exported = () => toast.ok(t("set.data.exported"))
  const monthLabel = (ym: string) => new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { month: "short", year: "2-digit" }).format(new Date(`${ym}-01T12:00:00`))
  const chart = r.months.map((x) => ({ ...x, label: monthLabel(x.month) }))
  const hasChart = chart.some((x) => x.invoiced + x.collected + x.won > 0)
  const noOwner = t("rep.team.unassigned")
  const srcName = (v: string) => (v ? tv("leadSource", v) : t("rep.src.unknown"))

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t("rep.title")}
        description={t("rep.subtitle", { from: formatDate(r.period.from), to: formatDate(r.period.to) })}
        actions={
          <select
            aria-label={t("rep.period")}
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={periode}
            onChange={(e) => void navigate({ search: { periode: e.target.value as Period } })}
            data-testid="rep-period"
          >
            {PERIODS.map((x) => (
              <option key={x} value={x}>{t(`rep.p.${x}` as TKey)}</option>
            ))}
          </select>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testId="rep-invoiced" label={t("rep.k.invoiced")} value={m(s.invoiced)} hint={t("rep.k.invoiceCount", { n: s.invoiceCount })} />
        <Kpi testId="rep-collected" label={t("rep.k.collected")} value={m(s.collected)} hint={s.expenses !== null ? t("rep.k.expenses", { v: m(s.expenses) }) : undefined} />
        <Kpi testId="rep-won" label={t("rep.k.won")} value={m(s.wonValue)} hint={t("rep.k.winRate", { n: s.wonCount, rate: p(s.winRate) })} />
        <Kpi testId="rep-unpaid" label={t("rep.k.unpaid")} value={m(s.unpaid)} hint={t("rep.k.overdue", { v: m(s.overdue) })} tone={s.overdue > 0 ? "text-destructive" : ""} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi testId="rep-contacts" label={t("rep.k.newContacts")} value={String(s.newContacts)} hint={t("rep.k.newClients", { n: s.newClients, rate: p(s.newContacts ? Math.round((s.newClients / s.newContacts) * 100) : null) })} />
        <Kpi testId="rep-lost" label={t("rep.k.lost")} value={m(s.lostValue)} hint={t("rep.k.lostCount", { n: s.lostCount })} />
        <Kpi testId="rep-margin" label={s.expenses !== null ? t("rep.k.margin") : t("rep.k.avgDeal")} value={s.expenses !== null ? m(s.collected - s.expenses) : m(s.wonCount ? s.wonValue / s.wonCount : 0)} tone={s.expenses !== null && s.collected - s.expenses < 0 ? "text-destructive" : ""} />
      </div>

      <Card
        id="rep-months"
        title={t("rep.months.title")}
        hint={t("rep.months.hint")}
        onExport={() => {
          downloadCsv(`rapport-mensuel-${stamp}.csv`, [
            [t("rep.col.month"), t("rep.k.invoiced"), t("rep.k.collected"), t("rep.k.won"), ...(r.isOwner ? [t("rep.col.expenses")] : [])],
            ...r.months.map((x) => [x.month, x.invoiced, x.collected, x.won, ...(r.isOwner ? [x.expenses] : [])]),
          ], lang)
          exported()
        }}
      >
        {hasChart ? (
          <div className="h-64" role="img" aria-label={t("rep.months.title")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <YAxis tickLine={false} axisLine={false} width={60} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.4 }} formatter={(v) => m(Number(v))} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="won" name={t("rep.k.won")} fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="invoiced" name={t("rep.k.invoiced")} fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="collected" name={t("rep.k.collected")} fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("rep.empty")}</p>
        )}
      </Card>

      <Card
        id="rep-team"
        title={t("rep.team.title")}
        hint={t("rep.team.hint")}
        onExport={() => {
          downloadCsv(`rapport-equipe-${stamp}.csv`, [
            [t("rep.col.member"), t("rep.col.open"), t("rep.col.openValue"), t("rep.col.created"), t("rep.col.won"), t("rep.col.wonValue"), t("rep.col.lost"), t("rep.col.winRate"), t("rep.col.done"), t("rep.col.late"), t("rep.col.convs")],
            ...r.team.map((x) => [x.name || noOwner, x.openCount, x.openValue, x.createdCount, x.wonCount, x.wonValue, x.lostCount, x.winRate, x.activitiesDone, x.activitiesLate, x.openConversations]),
          ], lang)
          exported()
        }}
      >
        <Table
          testId="rep-team-table"
          empty={t("rep.empty")}
          head={[t("rep.col.member"), t("rep.col.open"), t("rep.col.won"), t("rep.col.winRate"), t("rep.col.done"), t("rep.col.late"), t("rep.col.convs")]}
          rows={r.team.map((x) => [
            x.name || <span className="text-muted-foreground">{noOwner}</span>,
            <span key="o">{x.openCount} · {m(x.openValue)}</span>,
            <span key="w">{x.wonCount} · {m(x.wonValue)}</span>,
            p(x.winRate),
            x.activitiesDone,
            <span key="l" className={x.activitiesLate > 0 ? "text-destructive" : ""}>{x.activitiesLate}</span>,
            x.openConversations,
          ])}
        />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          id="rep-sources"
          title={t("rep.src.title")}
          hint={t("rep.src.hint")}
          onExport={() => {
            downloadCsv(`rapport-origines-${stamp}.csv`, [
              [t("rep.col.source"), t("rep.col.contacts"), t("rep.col.clients"), t("rep.col.rate"), t("rep.col.wonValue")],
              ...r.sources.map((x) => [srcName(x.name), x.contacts, x.clients, x.rate, x.wonValue]),
            ], lang)
            exported()
          }}
        >
          <Table
            testId="rep-sources-table"
            empty={t("rep.empty")}
            head={[t("rep.col.source"), t("rep.col.contacts"), t("rep.col.clients"), t("rep.col.rate"), t("rep.col.wonValue")]}
            rows={r.sources.map((x) => [srcName(x.name), x.contacts, x.clients, p(x.rate), m(x.wonValue)])}
          />
        </Card>

        <Card id="rep-campaigns" title={t("rep.camp.title")} hint={t("rep.camp.hint")}>
          <Table
            testId="rep-campaigns-table"
            empty={t("rep.camp.empty")}
            head={[t("rep.col.campaign"), t("rep.col.contacts"), t("rep.col.clients"), t("rep.col.rate")]}
            rows={r.campaigns.map((x) => [x.name, x.contacts, x.clients, p(x.rate)])}
          />
        </Card>

        <Card
          id="rep-aging"
          title={t("rep.aging.title")}
          hint={t("rep.aging.hint")}
          onExport={() => {
            downloadCsv(`impayes-par-anciennete-${r.period.to}.csv`, [
              [t("rep.col.delay"), t("rep.col.invoices"), t("rep.col.amount")],
              ...r.aging.map((x) => [t(`rep.aging.${x.key}` as TKey), x.count, x.amount]),
            ], lang)
            exported()
          }}
        >
          <ul className="grid gap-2" data-testid="rep-aging">
            {r.aging.map((x) => {
              const max = Math.max(1, ...r.aging.map((a) => a.amount))
              return (
                <li key={x.key} className="grid gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span>{t(`rep.aging.${x.key}` as TKey)}</span>
                    <span className="tabular-nums">
                      <span className="text-xs text-muted-foreground">{t("rep.k.invoiceCount", { n: x.count })} · </span>
                      {m(x.amount)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-muted">
                    <div className={`h-2 rounded-full ${x.key === "notDue" ? "bg-chart-2" : x.key === "d30" ? "bg-amber-500" : "bg-destructive"}`} style={{ width: `${(x.amount / max) * 100}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>

        <Card
          id="rep-clients"
          title={t("rep.clients.title")}
          hint={t("rep.clients.hint")}
          onExport={() => {
            downloadCsv(`meilleurs-clients-${stamp}.csv`, [
              [t("rep.col.client"), t("rep.col.invoices"), t("rep.k.invoiced"), t("rep.col.paid")],
              ...r.topClients.map((x) => [x.name, x.count, x.invoiced, x.paid]),
            ], lang)
            exported()
          }}
        >
          <Table
            testId="rep-clients-table"
            empty={t("rep.empty")}
            head={[t("rep.col.client"), t("rep.col.invoices"), t("rep.k.invoiced"), t("rep.col.paid")]}
            rows={r.topClients.map((x) => [x.name, x.count, m(x.invoiced), m(x.paid)])}
          />
        </Card>
      </div>
    </div>
  )
}
