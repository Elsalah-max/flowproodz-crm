"use client"

import * as React from "react"
import { Link } from "@tanstack/react-router"
import { BellIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { dayBounds, formatDateTime } from "@/lib/format"
import { listActivities } from "@/server/activities"
import type { ActivityRow } from "@/server/activities"
import { useT } from "@/i18n"

/** Notifications réelles : activités en retard et prévues aujourd'hui. */
export function HeaderNotifications() {
  const t = useT()
  const [items, setItems] = React.useState<ActivityRow[]>([])
  const [loaded, setLoaded] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      const { dayStart, dayEnd } = dayBounds()
      const [late, today] = await Promise.all([
        listActivities({ data: { view: "late", dayStart, dayEnd } }),
        listActivities({ data: { view: "today", dayStart, dayEnd } }),
      ])
      setItems([...late, ...today])
    } catch {
      setItems([])
    } finally {
      setLoaded(true)
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  const lateCount = items.filter((a) => a.dueDate && new Date(a.dueDate) < new Date(dayBounds().dayStart)).length

  return (
    <DropdownMenu onOpenChange={(open) => open && void load()}>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" className="relative size-8" aria-label={t("header.notifications")}>
            <BellIcon className="size-4" />
            {items.length > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" />}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-80 p-2" sideOffset={6}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>{t("header.notifications")}</span>
            {lateCount > 0 && <span className="text-xs font-normal text-destructive">{t("header.late", { count: lateCount })}</span>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {loaded && items.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted-foreground">{t("header.noNotifications")}</p>}
        <DropdownMenuGroup>
          {items.slice(0, 6).map((a) => (
            <DropdownMenuItem key={a.id} className="flex-col items-start gap-0.5" render={<Link to="/activities" />}>
              <span className="text-sm font-medium">{a.title}</span>
              <span className="text-xs text-muted-foreground">
                {a.type} · {formatDateTime(a.dueDate)}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
