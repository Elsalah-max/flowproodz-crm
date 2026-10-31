"use client"

import { Card, CardContent } from "@workspace/ui/components/card"
import { useDashboard } from "./dashboard-data"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"

const COLORS: Record<string, string> = {
  Prospect: "#94A3B8",
  Qualification: "#6B7B86",
  Proposition: "#17212B",
  Négociation: "#F6B07A",
  Gagnée: "#17A673",
  Perdue: "#D92D20",
}

export function LifecycleCard() {
  const t = useT()
  const { byStage } = useDashboard()
  const max = Math.max(1, ...byStage.map((s) => s.count))

  return (
    <Card>
      <CardContent>
        <p className="text-sm font-semibold">{t("dash.salesCycle")}</p>
        <div className="mt-4 space-y-2.5">
          {byStage.map((stage) => (
            <div key={stage.stage} className="flex items-center gap-3">
              <div className="flex w-28 shrink-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: COLORS[stage.stage] }} />
                <span className="truncate text-xs font-medium">{t(`stage.${stage.stage}` as TKey)}</span>
              </div>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full transition-all" style={{ width: `${(stage.count / max) * 100}%`, backgroundColor: COLORS[stage.stage] }} />
              </div>
              <span className="w-6 shrink-0 text-right text-sm font-medium text-muted-foreground">{stage.count}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
