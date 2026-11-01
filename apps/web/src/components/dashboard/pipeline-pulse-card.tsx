"use client"

import { Link } from "@tanstack/react-router"
import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"
import { Button } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { Card, CardContent, CardFooter } from "@workspace/ui/components/card"
import { compactMoney, useDashboard } from "./dashboard-data"
import { exportDealsCsv } from "./export-csv"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"

const STAGE_CLASS: Record<string, string> = {
  Prospect: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
  Qualification: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-400",
  Proposition: "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-400",
  Négociation: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-400",
}

function Ring({ percent, label }: { percent: number; label: string }) {
  const size = 96
  const stroke = 8
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (percent / 100) * circumference
  return (
    <div className="relative flex size-24 shrink-0 items-center justify-center">
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label={`${percent} %`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className="text-lg font-semibold">{percent}%</span>
        <span className="text-[10px] text-muted-foreground">{label}</span>
      </div>
    </div>
  )
}

function Trend({ value, suffix }: { value: number; suffix: string }) {
  const up = value >= 0
  return (
    <span className={cn("flex items-center gap-0.5 text-xs font-medium", value === 0 ? "text-muted-foreground" : up ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
      {value !== 0 && (up ? <ArrowUpRightIcon className="size-3" /> : <ArrowDownRightIcon className="size-3" />)}
      {value > 0 ? "+" : ""}
      {value}
      {suffix}
    </span>
  )
}

export function PipelinePulseCard() {
  const i18n = useI18n()
  const t = i18n.t
  const { pulse } = useDashboard()
  const stats = [
    { label: t("dash.pipelineValue"), value: compactMoney(pulse.pipelineValue) },
    { label: t("dash.weighted"), value: compactMoney(pulse.weightedValue) },
    { label: t("dash.winRate"), value: `${pulse.winRate}%`, trend: { v: pulse.winRateDelta, s: " pts" } },
    { label: t("dash.avgCycle"), value: t("dash.days", { count: pulse.cycleDays }), trend: { v: pulse.cycleDaysDelta, s: " j" } },
  ]

  return (
    <Card>
      <CardContent>
        <div className="flex items-center justify-between">
          <p className="text-base font-semibold">{t("dash.pulse")}</p>
        </div>

        <div className="mt-5 flex items-center gap-6">
          <Ring percent={pulse.winRate} label={t("dash.successRate")} />
          <div className="flex flex-1 flex-col gap-3 border-l pl-6">
            {stats.map((stat) => (
              <div key={stat.label} className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">{stat.label}</p>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold">{stat.value}</p>
                  {stat.trend && <Trend value={stat.trend.v} suffix={stat.trend.s} />}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 border-t" />

        <div className="mt-4 rounded-lg bg-muted/50 p-3">
          <p className="text-base font-semibold">{t("dash.inProgress")}</p>
          <div className="mt-3 mb-2 space-y-1">
            {pulse.inMotion.length === 0 && <p className="py-3 text-sm text-muted-foreground">{t("dash.noOpenDeals")}</p>}
            {pulse.inMotion.map((deal) => (
              <div key={deal.id} className="-mx-2 flex items-center justify-between rounded-md px-2 py-1 hover:bg-background">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{deal.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{deal.company ?? t("dash.noCompany")}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-sm font-semibold">{compactMoney(deal.amount)}</span>
                  <Badge variant="outline" className={cn("w-24 justify-center rounded-md px-2 py-0.5 text-xs font-medium", STAGE_CLASS[deal.stage])}>
                    {t(`stage.${deal.stage}` as TKey)}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
      <CardFooter className="gap-2 border-t">
        <Button variant="outline" className="flex-1" onClick={() => void exportDealsCsv(i18n)}>
          {t("dash.exportCsv")}
        </Button>
        <Button className="flex-1" nativeButton={false} render={<Link to="/deals" search={{ vue: "pipeline" }} />}>
          {t("dash.openPipeline")}
        </Button>
      </CardFooter>
    </Card>
  )
}
