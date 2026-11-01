"use client"

import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react"
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts"

import { cn } from "@workspace/ui/lib/utils"
import { Card, CardContent } from "@workspace/ui/components/card"
import { compactMoney, deltaLabel, useDashboard } from "./dashboard-data"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"

const COLORS: Record<string, string> = {
  Sortant: "#FC5F00",
  Recommandation: "#17A673",
  Entrant: "#17212B",
  Partenaire: "#6B7B86",
  Autre: "#C9CFD4",
}

function DonutTooltip({ active, payload }: { active?: boolean; payload?: { name: string; value: number }[] }) {
  if (!active || !payload?.length) return null
  const t = useT()
  const item = payload[0]
  if (!item) return null
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 shadow-md">
      <p className="text-xs font-medium">{item.name === "-" ? t("dash.noData2") : t(`source.${item.name}` as TKey)}</p>
      <p className="text-xs text-muted-foreground">{compactMoney(item.value)}</p>
    </div>
  )
}

export function SourcedPipeline() {
  const t = useT()
  const { channels } = useDashboard()
  const total = channels.reduce((n, c) => n + c.value, 0)
  const top = [...channels].sort((a, b) => b.value - a.value)[0]
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0)
  const chartData = total > 0 ? channels : [{ name: "-", value: 1, delta: 0 }]

  return (
    <Card>
      <CardContent>
        <p className="text-sm font-semibold">{t("dash.bySource")}</p>

        <div className="mt-4 grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-6 2xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,0.7fr)]">
          <div className="relative size-36 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={chartData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={60} paddingAngle={total > 0 ? 3 : 0} strokeWidth={0}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={total > 0 ? COLORS[entry.name] : "var(--muted)"} />
                  ))}
                </Pie>
                {total > 0 && <Tooltip content={<DonutTooltip />} />}
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs text-muted-foreground">{t("dash.generated")}</span>
              <span className="text-lg font-semibold">{compactMoney(total)}</span>
            </div>
          </div>

          <div className="min-w-0 space-y-3">
            {channels.map((item) => {
              const up = item.delta === null || item.delta >= 0
              return (
                <div key={item.name} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: COLORS[item.name] }} />
                    <span className="truncate text-sm">{t(`source.${item.name}` as TKey)}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="w-9 text-right text-sm font-medium text-muted-foreground">{pct(item.value)}%</span>
                    <span className={cn("flex w-16 items-center justify-end gap-0.5 text-xs font-medium", item.delta === 0 ? "text-muted-foreground" : up ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
                      {item.delta !== 0 && (up ? <ArrowUpRightIcon className="size-3" /> : <ArrowDownRightIcon className="size-3" />)}
                      {deltaLabel(item.delta, " %", t("dash.new"))}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="hidden min-w-0 border-l pl-6 2xl:flex 2xl:flex-col 2xl:justify-center">
            <p className="text-xs text-muted-foreground">{t("dash.topChannel")}</p>
            <p className="mt-1 text-lg font-semibold tracking-tight break-words xl:text-xl">{total > 0 && top ? t(`source.${top.name}` as TKey) : "—"}</p>
            <p className="mt-1 max-w-[220px] text-xs leading-5 text-muted-foreground">
              {total > 0 && top
                ? t("dash.topChannelNote", { pct: pct(top.value) })
                : t("dash.sourceHint")}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
