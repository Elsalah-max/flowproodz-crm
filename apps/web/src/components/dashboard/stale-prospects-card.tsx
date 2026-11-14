"use client"

import * as React from "react"
import { Link } from "@tanstack/react-router"
import { AlertTriangleIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardFooter, CardHeader } from "@workspace/ui/components/card"
import { getStaleProspects } from "@/server/dashboard"
import { formatDate } from "@/lib/format"
import { useT } from "@/i18n"

export function StaleProspectsCard() {
  const t = useT()
  const [prospects, setProspects] = React.useState<{ id: string; name: string; since: string }[] | null>(null)

  React.useEffect(() => {
    let active = true
    getStaleProspects({ data: { days: 10 } })
      .then((r) => {
        if (active) setProspects(r.prospects)
      })
      .catch(() => {
        if (active) setProspects([])
      })
    return () => {
      active = false
    }
  }, [])

  if (prospects === null || prospects.length === 0) return null

  return (
    <Card className="flex h-full flex-col border-amber-500/30">
      <CardHeader className="flex flex-row items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
          <AlertTriangleIcon className="size-4" />
        </span>
        <p className="text-sm font-semibold">{t("dash.stale.title", { count: prospects.length })}</p>
      </CardHeader>
      <CardContent>
        <div className="divide-y">
          {prospects.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 py-2.5">
              <Link to="/contacts/$contactId" params={{ contactId: p.id }} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                {p.name || t("dash.stale.unnamed")}
              </Link>
              <span className="shrink-0 text-xs text-muted-foreground">{formatDate(p.since)}</span>
            </div>
          ))}
        </div>
      </CardContent>
      <CardFooter className="border-t bg-background">
        <Button variant="outline" className="w-full gap-1.5" nativeButton={false} render={<Link to="/leads" />}>
          {t("dash.stale.cta")}
        </Button>
      </CardFooter>
    </Card>
  )
}
