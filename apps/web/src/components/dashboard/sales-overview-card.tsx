"use client"

import { useSearch } from "@tanstack/react-router"
import { ChevronDownIcon } from "lucide-react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { compactMoney, useDashboard, useDashboardSearch, useSeries } from "./dashboard-data"
import { useT } from "@/i18n"

const RANGES = [
  { value: "week", label: "dash.byWeek" },
  { value: "month", label: "dash.byMonth" },
  { value: "year", label: "dash.byYear" },
] as const

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length || !payload[0]) return null
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 shadow-md">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold">{compactMoney(payload[0].value)}</p>
    </div>
  )
}

export function SalesOverviewCard() {
  const t = useT()
  const { kpis } = useDashboard()
  const series = useSeries()
  const { echelle } = useSearch({ from: "/_app/dashboard" })
  const { setUnit } = useDashboardSearch()
  const range = RANGES.find((r) => r.value === (echelle ?? "month")) ?? RANGES[1]

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground">{t("dash.salesOverview")}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{compactMoney(kpis.revenue.value)}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="gap-1.5" />}>
            {t(range.label)}
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {RANGES.map((r) => (
              <DropdownMenuItem key={r.value} onClick={() => setUnit(r.value)}>
                {t(r.label)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </CardHeader>

      <CardContent>
        <ResponsiveContainer width="100%" height={145}>
          <AreaChart data={series} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.25} />
                <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} dy={8} />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--border)", strokeDasharray: "4 4" }} />
            <Area type="monotone" dataKey="revenue" stroke="var(--primary)" strokeWidth={2} fill="url(#revenueFill)" activeDot={{ r: 4, strokeWidth: 2 }} />
          </AreaChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  )
}
