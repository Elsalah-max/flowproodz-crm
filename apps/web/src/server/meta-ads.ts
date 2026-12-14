// Statistiques Meta Ads : fonction appelée par l'écran (le travail serveur est dans meta-ads-run.ts).
import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { metaAdsReport } from "./meta-ads-run"
import { ownerOnly } from "./session"

export const AD_PERIODS = ["last_7d", "last_30d", "last_90d", "this_month"] as const
export type AdPeriod = (typeof AD_PERIODS)[number]

export const getAdsReport = createServerFn({ method: "GET" })
  .middleware([ownerOnly])
  .validator(z.object({ period: z.enum(AD_PERIODS).default("last_30d") }))
  .handler(async ({ data, context }) => metaAdsReport(context.session.organizationId, data.period, context.session.currency))
