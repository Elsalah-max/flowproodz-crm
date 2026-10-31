"use client"

import { Link } from "@tanstack/react-router"
import { ArrowRightIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardFooter, CardHeader } from "@workspace/ui/components/card"
import { compactMoney, useDashboard } from "./dashboard-data"
import { useT } from "@/i18n"

export function TopRegionsCard() {
  const t = useT()
  const { topCompanies } = useDashboard()
  const total = topCompanies.reduce((n, c) => n + c.total, 0)

  return (
    <Card>
      <CardHeader>
        <p className="text-sm font-semibold">{t("dash.topCompanies")}</p>
      </CardHeader>

      <CardContent>
        {topCompanies.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("dash.noData")}</p>
        ) : (
          <div className="divide-y">
            {topCompanies.map((c, i) => (
              <div key={c.name + i} className="flex items-center justify-between py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="text-sm text-muted-foreground">{i + 1}</span>
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">
                    {c.name.slice(0, 1).toUpperCase()}
                  </span>
                  <p className="truncate text-sm font-medium">{c.name}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-sm font-semibold">{compactMoney(c.total)}</span>
                  <span className="w-10 text-right text-xs text-muted-foreground">{total > 0 ? Math.round((c.total / total) * 100) : 0}%</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <CardFooter className="border-t bg-background">
        <Button variant="outline" className="w-full gap-1.5" nativeButton={false} render={<Link to="/companies" />}>
          {t("dash.viewCompanies")}
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </CardFooter>
    </Card>
  )
}
