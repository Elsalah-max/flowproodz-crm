import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { MegaphoneIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { EmptyState, PageHeader, SelectNative } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate, formatMoneyExact } from "@/lib/format"
import { AD_PERIODS, getAdsReport } from "@/server/meta-ads"

export const Route = createFileRoute("/_app/ads")({
  validateSearch: z.object({ periode: z.enum(AD_PERIODS).optional() }),
  loaderDeps: ({ search }) => ({ period: search.periode ?? "last_30d" }),
  loader: ({ deps }) => getAdsReport({ data: { period: deps.period } }),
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

function AdsPage() {
  const r = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { t } = useI18n()
  const period = search.periode ?? "last_30d"

  if (!r.connected)
    return (
      <div className="grid gap-5">
        <PageHeader title={t("ads.title")} description={t("ads.subtitle")} />
        <EmptyState
          title={t("ads.notConnected")}
          hint={t("ads.notConnectedHint")}
          action={
            <Button nativeButton={false} render={<Link to="/integrations" />} data-testid="ads-connect">
              <MegaphoneIcon /> {t("ads.connect")}
            </Button>
          }
        />
      </div>
    )

  const ad = (v: number) => formatMoneyExact(v, r.currency)
  const crm = (v: number) => formatMoneyExact(v, r.error ? r.currency : r.crmCurrency)
  const sameCurrency = !r.error && r.currency === r.crmCurrency
  return (
    <div className="grid gap-5">
      <PageHeader
        title={t("ads.title")}
        description={t("ads.account", { account: r.account, since: formatDate(r.since), until: formatDate(r.until) })}
        actions={
          <SelectNative
            ariaLabel={t("ads.period")}
            className="w-48"
            value={period}
            options={AD_PERIODS.map((p) => ({ value: p, label: t(`ads.p.${p}` as TKey) }))}
            onChange={(v) => void navigate({ search: { periode: v as (typeof AD_PERIODS)[number] } })}
          />
        }
      />
      {r.error ? (
        <p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          {r.error}
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label={t("ads.k.spend")} value={ad(r.totals.spend)} testId="ads-spend" />
            <Kpi label={t("ads.k.leads")} value={String(r.totals.metaLeads)} hint={t("ads.k.leadsHint", { n: r.totals.crmLeads })} testId="ads-leads" />
            <Kpi label={t("ads.k.cpl")} value={r.totals.costPerLead === null ? "—" : ad(r.totals.costPerLead)} testId="ads-cpl" />
            <Kpi
              label={t("ads.k.won")}
              value={crm(r.totals.wonAmount)}
              hint={
                sameCurrency && r.totals.spend > 0
                  ? t("ads.k.roas", { x: (r.totals.wonAmount / r.totals.spend).toLocaleString("fr-FR", { maximumFractionDigits: 1 }), n: r.totals.wonDeals })
                  : t("ads.k.wonHint", { n: r.totals.wonDeals })
              }
              testId="ads-won"
            />
          </div>
          {r.campaigns.length === 0 ? (
            <EmptyState title={t("ads.empty")} />
          ) : (
            <>
              <div className="h-64 rounded-xl border bg-card p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={r.campaigns.map((c) => ({ name: c.name.length > 18 ? c.name.slice(0, 18) + "…" : c.name, Dépense: c.spend, Leads: c.metaLeads }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={50} />
                    <YAxis tick={{ fontSize: 11 }} width={48} />
                    <Tooltip formatter={(v) => ad(Number(v))} />
                    <Bar dataKey="Dépense" fill="#FC5F00" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto rounded-xl border bg-card">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("ads.c.campaign")}</TableHead>
                    <TableHead className="text-right">{t("ads.c.spend")}</TableHead>
                    <TableHead className="text-right">{t("ads.c.leads")}</TableHead>
                    <TableHead className="text-right">{t("ads.c.cpl")}</TableHead>
                    <TableHead className="text-right">{t("ads.c.crm")}</TableHead>
                    <TableHead className="text-right">{t("ads.c.won")}</TableHead>
                    <TableHead className="text-right">{t("ads.c.cashed")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.campaigns.map((c) => (
                    <TableRow key={c.id} data-testid="ads-row">
                      <TableCell className="max-w-64 truncate font-medium">{c.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{ad(c.spend)}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.metaLeads}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.costPerLead === null ? "—" : ad(c.costPerLead)}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.crmLeads}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {c.wonDeals ? `${c.wonDeals} · ${crm(c.wonAmount)}` : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{c.cashed ? crm(c.cashed) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </>
          )}
          <p className="text-xs text-muted-foreground">{t("ads.note")}</p>
        </>
      )}
    </div>
  )
}
