import { CircleDollarSignIcon, HandshakeIcon, TargetIcon, TrendingUpIcon } from "lucide-react"

import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Badge } from "@workspace/ui/components/badge"
import { compactMoney, deltaLabel, useDashboard } from "./dashboard-data"
import { useT } from "@/i18n"

const TONE = {
  up: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400",
  down: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400",
  neutral: "border-border bg-muted text-muted-foreground",
} as const

export function DashboardKpi() {
  const { kpis } = useDashboard()
  const t = useT()
  const items = [
    { title: "dash.kpi.prospects" as const, value: String(kpis.prospects.value), delta: kpis.prospects.delta, icon: TargetIcon, iconBg: "bg-gradient-to-br from-[#17212B] to-[#2B3945]", testId: "kpi-prospects" },
    { title: "dash.kpi.openDeals" as const, value: String(kpis.openDeals.value), delta: kpis.openDeals.delta, icon: HandshakeIcon, iconBg: "bg-gradient-to-br from-[#FC5F00] to-[#FF8A3D]", testId: "kpi-open-deals" },
    { title: "dash.kpi.pipeline" as const, value: compactMoney(kpis.pipelineValue.value), delta: kpis.pipelineValue.delta, icon: TrendingUpIcon, iconBg: "bg-gradient-to-br from-[#6B7B86] to-[#8A99A3]", testId: "kpi-pipeline" },
    { title: "dash.kpi.won" as const, value: compactMoney(kpis.revenue.value), delta: kpis.revenue.delta, icon: CircleDollarSignIcon, iconBg: "bg-gradient-to-br from-[#17A673] to-[#2FD09A]", testId: "kpi-won" },
  ]

  return (
    <div className="grid grid-cols-12 gap-4">
      {items.map((kpi) => {
        const Icon = kpi.icon
        const tone = kpi.delta === null ? TONE.up : kpi.delta === 0 ? TONE.neutral : kpi.delta > 0 ? TONE.up : TONE.down
        return (
          <Card
            key={kpi.title}
            className="relative col-span-12 overflow-hidden bg-card/80 backdrop-blur-sm bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#1f2937_1px,transparent_1px)] [background-size:16px_16px] sm:col-span-6 xl:col-span-3"
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t(kpi.title)}</CardTitle>
              <div className="flex size-10 items-center justify-center rounded-lg border border-border p-0.5 shadow">
                <div className={`flex size-full items-center justify-center rounded-md text-white ${kpi.iconBg}`}>
                  <Icon className="size-5" />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-xl font-semibold tracking-tight" data-testid={kpi.testId}>
                {kpi.value}
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-xs">
                <Badge variant="outline" className={`rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}>
                  {deltaLabel(kpi.delta, " %", t("dash.new"))}
                </Badge>
                <span className="text-muted-foreground">{t("dash.vsPrevious")}</span>
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
