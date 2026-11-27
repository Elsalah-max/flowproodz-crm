import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ChartColumnIcon } from "lucide-react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { EmptyState, PageHeader, SelectNative } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate } from "@/lib/format"
import { GADS_PERIODS } from "@/server/google-ads-stats-core"
import { getGoogleAnalyticsReport } from "@/server/ganalytics-fns"

export const Route = createFileRoute("/_app/site-stats")({
  validateSearch: z.object({ periode: z.enum(GADS_PERIODS).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ period: search.periode ?? "last_30d" }),
  loader: ({ deps }) => getGoogleAnalyticsReport({ data: { period: deps.period } }),
  errorComponent: ({ error }) => <EmptyState title={errorMessage(error)} />,
  component: SiteStatsPage,
})

function Kpi({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums" data-testid={testId}>
        {value}
      </p>
    </div>
  )
}

const mins = (sec: number) => `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, "0")}`

function SiteStatsPage() {
  const r = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { t } = useI18n()
  const period = search.periode ?? "last_30d"

  if (!r.connected)
    return (
      <div className="grid gap-5">
        <PageHeader title={t("gastats.title")} description={t("gastats.subtitle")} />
        <EmptyState
          title={t("gastats.notConnected")}
          hint={t("gastats.notConnectedHint")}
          action={
            <Button nativeButton={false} render={<Link to="/integrations" />} data-testid="gastats-connect">
              <ChartColumnIcon /> {t("gastats.connect")}
            </Button>
          }
        />
      </div>
    )

  const periodSelect = (
    <SelectNative
      ariaLabel={t("ads.period")}
      className="w-48"
      value={period}
      options={GADS_PERIODS.map((p) => ({ value: p, label: t(`ads.p.${p}` as TKey) }))}
      onChange={(v) => void navigate({ search: { periode: v as (typeof GADS_PERIODS)[number] } })}
    />
  )

  return (
    <div className="grid gap-5">
      <PageHeader title={t("gastats.title")} description={t("gastats.period", { since: formatDate(r.since), until: formatDate(r.until) })} actions={periodSelect} />
      {!r.report ? (
        <p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          {t("gastats.error")}
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label={t("gastats.k.users")} value={r.report.totals.users.toLocaleString("fr-FR")} testId="gastats-users" />
            <Kpi label={t("gastats.k.pageviews")} value={r.report.totals.pageViews.toLocaleString("fr-FR")} testId="gastats-pageviews" />
            <Kpi label={t("gastats.k.sessions")} value={r.report.totals.sessions.toLocaleString("fr-FR")} testId="gastats-sessions" />
            <Kpi label={t("gastats.k.duration")} value={mins(r.report.totals.avgDurationSec)} testId="gastats-duration" />
          </div>
          {r.report.trend.length === 0 ? (
            <EmptyState title={t("gastats.empty")} />
          ) : (
            <>
              <div className="h-64 rounded-xl border bg-card p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={r.report.trend.map((d) => ({ name: formatDate(d.date), [t("gastats.k.users")]: d.users }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 11 }} width={40} allowDecimals={false} />
                    <Tooltip />
                    <Area type="monotone" dataKey={t("gastats.k.users")} stroke="#F9AB00" fill="#F9AB0033" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto rounded-xl border bg-card">
                <Table className="min-w-[480px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("gastats.c.page")}</TableHead>
                      <TableHead className="text-right">{t("gastats.k.pageviews")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.report.topPages.map((p) => (
                      <TableRow key={p.path} data-testid="gastats-page">
                        <TableCell className="max-w-96 truncate font-mono text-sm">{p.path}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.views.toLocaleString("fr-FR")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
          <p className="text-xs text-muted-foreground">{t("gastats.note")}</p>
        </>
      )}
    </div>
  )
}
