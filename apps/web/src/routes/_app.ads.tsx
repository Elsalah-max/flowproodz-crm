import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { MegaphoneIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { EmptyState, PageHeader, SelectNative } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate, formatDateTime, formatMoneyExact } from "@/lib/format"
import { getGoogleAdsReport } from "@/server/google-ads-stats"
import { AD_PERIODS, getAdsReport } from "@/server/meta-ads"

const SOURCES = ["meta", "google"] as const

export const Route = createFileRoute("/_app/ads")({
  validateSearch: z.object({ periode: z.enum(AD_PERIODS).optional().catch(undefined), source: z.enum(SOURCES).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ period: search.periode ?? "last_30d" }),
  loader: async ({ deps }) => {
    const [meta, google] = await Promise.all([getAdsReport({ data: { period: deps.period } }), getGoogleAdsReport({ data: { period: deps.period } })])
    return { meta, google }
  },
  errorComponent: ({ error }) => <EmptyState title={errorMessage(error)} />,
  component: AdsPage,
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

/** Une campagne, quelle que soit la plateforme : « results » = prospects Meta ou conversions Google. */
type Row = { id: string; name: string; spend: number; results: number; costPerResult: number | null; crmLeads: number; wonDeals: number; wonAmount: number; cashed: number }
type Totals = { spend: number; results: number; costPerResult: number | null; crmLeads: number; wonDeals: number; wonAmount: number }
type Labels = { kResults: TKey; kCost: TKey; cResults: TKey; cCost: TKey; note: string }

function Report({ rows, totals, currency, crmCurrency, labels }: { rows: Row[]; totals: Totals; currency: string; crmCurrency: string; labels: Labels }) {
  const { t } = useI18n()
  const ad = (v: number) => formatMoneyExact(v, currency)
  const crm = (v: number) => formatMoneyExact(v, crmCurrency)
  const sameCurrency = currency === crmCurrency
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("ads.k.spend")} value={ad(totals.spend)} testId="ads-spend" />
        <Kpi label={t(labels.kResults)} value={String(totals.results)} hint={t("ads.k.leadsHint", { n: totals.crmLeads })} testId="ads-leads" />
        <Kpi label={t(labels.kCost)} value={totals.costPerResult === null ? "—" : ad(totals.costPerResult)} testId="ads-cpl" />
        <Kpi
          label={t("ads.k.won")}
          value={crm(totals.wonAmount)}
          hint={
            sameCurrency && totals.spend > 0
              ? t("ads.k.roas", { x: (totals.wonAmount / totals.spend).toLocaleString("fr-FR", { maximumFractionDigits: 1 }), n: totals.wonDeals })
              : t("ads.k.wonHint", { n: totals.wonDeals })
          }
          testId="ads-won"
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t("ads.empty")} />
      ) : (
        <>
          <div className="h-64 rounded-xl border bg-card p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows.map((c) => ({ name: c.name.length > 18 ? c.name.slice(0, 18) + "…" : c.name, [t("ads.k.spend")]: c.spend }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={50} />
                <YAxis tick={{ fontSize: 11 }} width={48} />
                <Tooltip formatter={(v) => ad(Number(v))} />
                <Bar dataKey={t("ads.k.spend")} fill="#FC5F00" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("ads.c.campaign")}</TableHead>
                  <TableHead className="text-right">{t("ads.c.spend")}</TableHead>
                  <TableHead className="text-right">{t(labels.cResults)}</TableHead>
                  <TableHead className="text-right">{t(labels.cCost)}</TableHead>
                  <TableHead className="text-right">{t("ads.c.crm")}</TableHead>
                  <TableHead className="text-right">{t("ads.c.won")}</TableHead>
                  <TableHead className="text-right">{t("ads.c.cashed")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id} data-testid="ads-row">
                    <TableCell className="max-w-64 truncate font-medium">{c.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{ad(c.spend)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.results.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.costPerResult === null ? "—" : ad(c.costPerResult)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.crmLeads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.wonDeals ? `${c.wonDeals} · ${crm(c.wonAmount)}` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.cashed ? crm(c.cashed) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">{labels.note}</p>
    </>
  )
}

function AdsPage() {
  const { meta, google } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { t } = useI18n()
  const period = search.periode ?? "last_30d"
  const source = search.source ?? (!meta.connected && google.connected ? "google" : "meta")

  const periodSelect = (
    <SelectNative
      ariaLabel={t("ads.period")}
      className="w-48"
      value={period}
      options={AD_PERIODS.map((p) => ({ value: p, label: t(`ads.p.${p}` as TKey) }))}
      onChange={(v) => void navigate({ search: (s) => ({ ...s, periode: v as (typeof AD_PERIODS)[number] }) })}
    />
  )
  const tabs = (
    <div className="flex gap-1 rounded-lg border bg-card p-1 w-fit" role="tablist">
      {SOURCES.map((s) => (
        <Button key={s} role="tab" aria-selected={source === s} size="sm" variant={source === s ? "default" : "ghost"} onClick={() => void navigate({ search: (x) => ({ ...x, source: s }) })} data-testid={`ads-tab-${s}`}>
          {t(`ads.src.${s}` as TKey)}
        </Button>
      ))}
    </div>
  )
  const notConnected = (title: TKey, hint: TKey, label: TKey, testId: string) => (
    <EmptyState
      title={t(title)}
      hint={t(hint)}
      action={
        <Button nativeButton={false} render={<Link to="/integrations" />} data-testid={testId}>
          <MegaphoneIcon /> {t(label)}
        </Button>
      }
    />
  )

  let body: ReactNode
  let description = t("ads.subtitle")
  if (source === "meta") {
    if (!meta.connected) body = notConnected("ads.notConnected", "ads.notConnectedHint", "ads.connect", "ads-connect")
    else {
      description = t("ads.account", { account: meta.account, since: formatDate(meta.since), until: formatDate(meta.until) })
      body = meta.error ? (
        <p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          {meta.error}
        </p>
      ) : (
        <Report
          rows={meta.campaigns.map((c) => ({ ...c, results: c.metaLeads, costPerResult: c.costPerLead }))}
          totals={{ ...meta.totals, results: meta.totals.metaLeads, costPerResult: meta.totals.costPerLead }}
          currency={meta.currency}
          crmCurrency={meta.crmCurrency}
          labels={{ kResults: "ads.k.leads", kCost: "ads.k.cpl", cResults: "ads.c.leads", cCost: "ads.c.cpl", note: t("ads.note") }}
        />
      )
    }
  } else if (!google.connected) body = notConnected("ads.g.notConnected", "ads.g.notConnectedHint", "ads.g.connect", "ads-connect-google")
  else {
    description = t("ads.account", { account: google.account, since: formatDate(google.since), until: formatDate(google.until) })
    body =
      google.waiting || !google.totals ? (
        <EmptyState title={t("ads.g.waiting")} hint={t("ads.g.waitingHint")} />
      ) : (
        <Report
          rows={google.campaigns.map((c) => ({ ...c, results: c.conversions, costPerResult: c.costPerConversion }))}
          totals={{ ...google.totals, results: google.totals.conversions, costPerResult: google.totals.costPerConversion }}
          currency={google.currency}
          crmCurrency={google.crmCurrency}
          labels={{ kResults: "ads.g.kConv", kCost: "ads.g.kCost", cResults: "ads.g.cConv", cCost: "ads.g.cCost", note: t("ads.g.note", { at: google.lastPushAt ? formatDateTime(google.lastPushAt) : "—" }) }}
        />
      )
  }

  return (
    <div className="grid gap-5">
      <PageHeader title={t("ads.title")} description={description} actions={periodSelect} />
      {tabs}
      {body}
    </div>
  )
}
