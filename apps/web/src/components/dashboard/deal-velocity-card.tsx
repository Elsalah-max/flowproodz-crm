"use client"

import { useSearch } from "@tanstack/react-router"
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts"

import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { useDashboard, useDashboardSearch, useSeries } from "./dashboard-data"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"

const stageColors = {
  qualified: "color-mix(in srgb, var(--primary) 35%, transparent)",
  proposal: "color-mix(in srgb, var(--primary) 65%, transparent)",
  negotiation: "var(--primary)",
} as const

const legend = [
  { key: "qualified", label: "dash.qualified" },
  { key: "proposal", label: "dash.proposal" },
  { key: "negotiation", label: "dash.negotiation" },
] as const

const LABEL: Record<string, TKey> = { qualified: "dash.qualified", proposal: "dash.proposal", negotiation: "dash.negotiation" }

function StageTooltip({ t, active, payload, label }: { t: (k: TKey) => string } & Parameters<typeof StageTooltipInner>[0]) {
  return StageTooltipInner({ ...{ active, payload, label }, t })
}

function StageTooltipInner({ active, payload, label, t }: { active?: boolean; payload?: { value: number; dataKey: string }[]; label?: string; t: (k: TKey) => string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 shadow-md">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {payload.map((entry) => (
        <p key={entry.dataKey} className="text-xs">
          {t(LABEL[entry.dataKey] as TKey)} : <span className="font-semibold">{entry.value}</span>
        </p>
      ))}
    </div>
  )
}

export function DealVelocityCard() {
  const t = useT()
  const { speed } = useDashboard()
  const series = useSeries()
  const { echelle } = useSearch({ from: "/_app/dashboard" })
  const { setUnit } = useDashboardSearch()
  const range = echelle ?? "month"

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <p className="text-sm font-semibold">{t("dash.velocity")}</p>
        <Tabs value={range} onValueChange={(v) => setUnit(v as "week" | "month" | "year")}>
          <TabsList className="h-8">
            <TabsTrigger value="week" className="px-2.5 text-xs">{t("dash.week")}</TabsTrigger>
            <TabsTrigger value="month" className="px-2.5 text-xs">{t("dash.month")}</TabsTrigger>
            <TabsTrigger value="year" className="px-2.5 text-xs">{t("dash.year")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHeader>

      <CardContent>
        <div className="flex items-center justify-between">
          <div className="flex items-baseline gap-2">
            <p className="text-2xl font-semibold tracking-tight">{speed.rate}%</p>
            <span className="text-xs font-medium text-muted-foreground">
              {t("dash.winRateNote", { delta: `${speed.rateDelta > 0 ? "+" : ""}${speed.rateDelta}` })}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {legend.map((item) => (
              <div key={item.key} className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: stageColors[item.key] }} />
                <span className="text-xs text-muted-foreground">{t(item.label)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3 h-44 sm:h-[120px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} barSize={20} barGap={2} barCategoryGap="30%">
              <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} />
              <Tooltip content={<StageTooltip t={t as (k: TKey) => string} />} cursor={{ fill: "var(--muted)", opacity: 0.3 }} />
              <Bar dataKey="qualified" stackId="stage" fill={stageColors.qualified} radius={[0, 0, 4, 4]} />
              <Bar dataKey="proposal" stackId="stage" fill={stageColors.proposal} />
              <Bar dataKey="negotiation" stackId="stage" fill={stageColors.negotiation} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}
