import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"

import { DashboardPage } from "@/components/admin-pages/_admin.dashboard"
import { periodBounds } from "@/components/dashboard/dashboard-data"
import { dayBounds } from "@/lib/format"
import { getDashboard } from "@/server/dashboard"

export const Route = createFileRoute("/_app/dashboard")({
  validateSearch: z.object({
    periode: z.enum(["mois", "30j", "trimestre", "annee"]).optional().catch(undefined),
    echelle: z.enum(["week", "month", "year"]).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ periode: search.periode ?? "mois", echelle: search.echelle ?? "month" }),
  loader: ({ deps }) => {
    const { from, to } = periodBounds(deps.periode)
    const { dayStart, dayEnd } = dayBounds()
    return getDashboard({
      data: { from: from.toISOString(), to: to.toISOString(), dayStart, dayEnd, unit: deps.echelle },
    })
  },
  component: DashboardPage,
})
