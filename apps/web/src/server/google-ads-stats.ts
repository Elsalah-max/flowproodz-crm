// Statistiques Google Ads : fonctions appelées par les écrans (le travail serveur est dans google-ads-stats-run.ts).
import { createServerFn } from "@tanstack/react-start"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { googleAdsDaily, integrationGoogleAdsStats } from "@/db/schema"
import { auditS } from "./audit"
import { randomToken } from "./crypto"
import { GADS_PERIODS } from "./google-ads-stats-core"
import { googleAdsReport } from "./google-ads-stats-run"
import { authed, ownerNotDemo, ownerOnly } from "./session"

type AuditSession = { session: { organizationId: string; userId: string; name: string } }

export const getGoogleAdsStatsSettings = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const owner = context.session.role === "owner" && !context.session.demo
    const [s] = await db.select().from(integrationGoogleAdsStats).where(eq(integrationGoogleAdsStats.organizationId, orgId)).limit(1)
    const [n] = s ? await db.select({ campaigns: sql<number>`count(distinct ${googleAdsDaily.campaignId})::int` }).from(googleAdsDaily).where(and(eq(googleAdsDaily.organizationId, orgId))) : [{ campaigns: 0 }]
    return {
      owner,
      enabled: !!s,
      // L'adresse secrète n'est montrée qu'au propriétaire.
      token: owner ? (s?.token ?? null) : null,
      account: s?.accountName || s?.customerId || "",
      lastPushAt: s?.lastPushAt ?? null,
      campaigns: n?.campaigns ?? 0,
    }
  })

export const enableGoogleAdsStats = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ regenerate: z.boolean().default(false) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [cur] = await db.select().from(integrationGoogleAdsStats).where(eq(integrationGoogleAdsStats.organizationId, orgId)).limit(1)
    if (cur && !data.regenerate) return { ok: true }
    const token = randomToken(24)
    await db.insert(integrationGoogleAdsStats).values({ organizationId: orgId, token }).onConflictDoUpdate({ target: integrationGoogleAdsStats.organizationId, set: { token } })
    await auditS((context as unknown as AuditSession).session, "integrations.gads_stats", data.regenerate ? "Adresse des statistiques Google Ads renouvelée" : "Statistiques Google Ads activées")
    return { ok: true }
  })

/** Désactiver : l'adresse ne marche plus et les chiffres reçus sont effacés. */
export const disableGoogleAdsStats = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    await db.delete(googleAdsDaily).where(eq(googleAdsDaily.organizationId, orgId))
    await db.delete(integrationGoogleAdsStats).where(eq(integrationGoogleAdsStats.organizationId, orgId))
    await auditS((context as unknown as AuditSession).session, "integrations.gads_stats_removed", "Statistiques Google Ads désactivées")
    return { ok: true }
  })

export const getGoogleAdsReport = createServerFn({ method: "GET" })
  .middleware([ownerOnly])
  .validator(z.object({ period: z.enum(GADS_PERIODS).default("last_30d") }))
  .handler(async ({ data, context }) => googleAdsReport(context.session.organizationId, data.period, context.session.currency))
