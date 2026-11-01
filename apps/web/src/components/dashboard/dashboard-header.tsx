"use client"

import * as React from "react"
import { CalendarDaysIcon, ChevronDownIcon, DownloadIcon } from "lucide-react"
import { useSearch } from "@tanstack/react-router"

import { Button } from "@workspace/ui/components/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { PERIODS, useDashboardSearch } from "./dashboard-data"
import { exportDealsCsv } from "./export-csv"
import { useI18n } from "@/i18n"

const PERIOD_KEY = { mois: "dash.period.month", "30j": "dash.period.30d", trimestre: "dash.period.quarter", annee: "dash.period.year" } as const

export function DashboardHeader() {
  const { periode } = useSearch({ from: "/_app/dashboard" })
  const { setPeriod } = useDashboardSearch()
  const i18n = useI18n()
  const t = i18n.t
  const [busy, setBusy] = React.useState(false)
  const current = PERIODS.find((p) => p.value === (periode ?? "mois")) ?? PERIODS[0]

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">{t("dash.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("dash.subtitle")}</p>
      </div>

      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="gap-2 font-medium" />}>
            <CalendarDaysIcon className="size-4" />
            <span>{t(PERIOD_KEY[current.value])}</span>
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {PERIODS.map((p) => (
              <DropdownMenuItem key={p.value} onClick={() => setPeriod(p.value)}>
                {t(PERIOD_KEY[p.value])}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await exportDealsCsv(i18n)
            setBusy(false)
          }}
        >
          <DownloadIcon className="size-4" />
          <span>{t("common.export")}</span>
        </Button>
      </div>
    </div>
  )
}
