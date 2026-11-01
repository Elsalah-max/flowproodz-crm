import { useLoaderData, useNavigate } from "@tanstack/react-router"
import type { getDashboard } from "@/server/dashboard"
import { getFormatLocale } from "@/lib/format"

export type DashboardData = Awaited<ReturnType<typeof getDashboard>>

export const PERIODS = [
  { value: "mois", label: "Ce mois-ci" },
  { value: "30j", label: "30 derniers jours" },
  { value: "trimestre", label: "Ce trimestre" },
  { value: "annee", label: "Cette année" },
] as const
export type Period = (typeof PERIODS)[number]["value"]

export function periodBounds(p: Period, now = new Date()) {
  const y = now.getFullYear()
  const m = now.getMonth()
  const end = new Date(y, m, now.getDate() + 1)
  if (p === "30j") return { from: new Date(y, m, now.getDate() - 29), to: end }
  if (p === "trimestre") return { from: new Date(y, m - (m % 3), 1), to: end }
  if (p === "annee") return { from: new Date(y, 0, 1), to: end }
  return { from: new Date(y, m, 1), to: end }
}

export function useDashboard() {
  return useLoaderData({ from: "/_app/dashboard" })
}

/** Séries du tableau de bord avec un libellé de période dans la langue de l'interface. */
export function useSeries() {
  const { series, seriesUnit } = useDashboard()
  const locale = getFormatLocale()
  const fmt = new Intl.DateTimeFormat(
    locale,
    seriesUnit === "year" ? { year: "numeric" } : seriesUnit === "month" ? { month: "short" } : { day: "2-digit", month: "short" },
  )
  return series.map((s) => ({ ...s, label: fmt.format(new Date(s.start)) }))
}

export function useDashboardSearch() {
  const navigate = useNavigate({ from: "/dashboard" })
  return {
    setPeriod: (periode: Period) => void navigate({ search: (s) => ({ ...s, periode }) }),
    setUnit: (echelle: "week" | "month" | "year") => void navigate({ search: (s) => ({ ...s, echelle }) }),
  }
}

/** « +12 % », « Nouveau » (pas de période précédente) ou « 0 % ». */
export function deltaLabel(value: number | null, suffix = " %", newLabel = "Nouveau") {
  if (value === null) return newLabel
  return `${value > 0 ? "+" : ""}${value}${suffix}`
}

export const deltaTrend = (value: number | null) => (value === null || value >= 0 ? "up" : "down")

export { formatMoneyCompact as compactMoney } from "@/lib/format"
