"use client"

import type * as React from "react"
import { Link, useRouter } from "@tanstack/react-router"
import { CalendarIcon, CheckCircle2Icon, PhoneIcon, UsersIcon } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Card, CardContent, CardFooter, CardHeader } from "@workspace/ui/components/card"
import { toast } from "@/components/toast"
import { errorMessage, getFormatLocale } from "@/lib/format"
import { setActivityDone } from "@/server/activities"
import { useDashboard } from "./dashboard-data"
import { useT } from "@/i18n"

const KIND: Record<string, { icon: React.ElementType; className: string }> = {
  Appel: { icon: PhoneIcon, className: "text-sky-600 bg-sky-50 dark:bg-sky-500/10" },
  "Rendez-vous": { icon: UsersIcon, className: "text-violet-600 bg-violet-50 dark:bg-violet-500/10" },
  Tâche: { icon: CheckCircle2Icon, className: "text-amber-600 bg-amber-50 dark:bg-amber-500/10" },
  Note: { icon: CheckCircle2Icon, className: "text-slate-600 bg-slate-100 dark:bg-slate-500/10" },
}


export function UpcomingTasksCard() {
  const t = useT()
  const { today, lateActivities } = useDashboard()
  const router = useRouter()
  const pending = today.filter((task) => !task.done).length

  const toggle = async (id: string, done: boolean) => {
    try {
      await setActivityDone({ data: { id, done } })
      await router.invalidate()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold">{t("dash.today")}</p>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground" data-testid="kpi-activities">
            {t("dash.remaining", { count: pending })}
            {lateActivities > 0 ? t("dash.lateCount", { count: lateActivities }) : ""}
          </span>
        </div>
      </CardHeader>

      <CardContent>
        <div className="divide-y">
          {today.map((item) => {
            const { icon: Icon, className } = KIND[item.type] ?? KIND["Tâche"]!
            return (
              <div key={item.id} className="flex items-center gap-3 py-3">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", item.done && "text-muted-foreground line-through")}>{item.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.type}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-xs text-muted-foreground">{item.dueDate ? new Date(item.dueDate).toLocaleTimeString(getFormatLocale(), { hour: "2-digit", minute: "2-digit" }) : ""}</span>
                  <Checkbox checked={item.done} aria-label={item.title} onCheckedChange={(v) => void toggle(item.id, !!v)} />
                </div>
              </div>
            )
          })}
          {today.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{t("dash.nothingToday")}</p>}
        </div>
      </CardContent>

      <CardFooter className="border-t bg-background">
        <Button variant="outline" className="w-full gap-1.5" nativeButton={false} render={<Link to="/calendar" />}>
          <CalendarIcon className="size-3.5" />
          {t("dash.fullCalendar")}
        </Button>
      </CardFooter>
    </Card>
  )
}
