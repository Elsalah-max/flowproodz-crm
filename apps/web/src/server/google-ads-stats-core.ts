// Statistiques Google Ads : règles pures (sans base) — contrôle de ce que le script envoie, périodes, rapprochement des campagnes.
import { z } from "zod"
import { addDays } from "@/lib/subscription"

export const GADS_PERIODS = ["last_7d", "last_30d", "last_90d", "this_month"] as const
export type GadsPeriod = (typeof GADS_PERIODS)[number]

/** Dates couvertes par une période (mêmes règles que la page Meta : « 30 derniers jours » s'arrête hier). */
export function periodRange(period: GadsPeriod, today: string) {
  if (period === "this_month") return { since: `${today.slice(0, 8)}01`, until: today }
  const n = period === "last_7d" ? 7 : period === "last_30d" ? 30 : 90
  return { since: addDays(today, -n), until: addDays(today, -1) }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const validDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)
const day = z.string().refine(validDay, "Date invalide")
const amount = z.number().finite().min(0).max(1e11)

export const MAX_PUSH_ROWS = 60_000
export const MAX_PUSH_DAYS = 100

/** Ce que le script Google Ads envoie. Tout le reste est refusé. */
export const pushSchema = z
  .object({
    customerId: z.string().trim().max(20).regex(/^[\d-]*$/, "Numéro de compte invalide").default(""),
    accountName: z.string().trim().max(200).default(""),
    currency: z.string().trim().regex(/^[A-Z]{3}$/, "Devise invalide"),
    from: day,
    to: day,
    rows: z
      .array(
        z.object({
          id: z.string().regex(/^\d{1,20}$/, "Identifiant de campagne invalide"),
          name: z.string().trim().min(1).max(300),
          date: day,
          cost: amount,
          impressions: z.number().int().min(0).max(2e9),
          clicks: z.number().int().min(0).max(2e9),
          conversions: amount,
        }),
      )
      .max(MAX_PUSH_ROWS),
  })
  .superRefine((p, ctx) => {
    if (p.from > p.to) ctx.addIssue({ code: "custom", message: "Période inversée" })
    else if ((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000 > MAX_PUSH_DAYS) ctx.addIssue({ code: "custom", message: `Période trop longue (${MAX_PUSH_DAYS} jours au plus)` })
    if (p.rows.some((r) => r.date < p.from || r.date > p.to)) ctx.addIssue({ code: "custom", message: "Une ligne est hors de la période envoyée" })
    const seen = new Set<string>()
    for (const r of p.rows) {
      const k = `${r.id}|${r.date}`
      if (seen.has(k)) return ctx.addIssue({ code: "custom", message: "Une campagne apparaît deux fois le même jour" })
      seen.add(k)
    }
  })
export type GadsPush = z.infer<typeof pushSchema>

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()

/**
 * Le prospect vient-il de cette campagne ? Le CRM garde la campagne sous trois formes :
 * le nom (utm_campaign du site), l'identifiant (utm_campaign={campaignid}) ou « Google Ads <id> » (formulaires Google Ads).
 */
export function leadMatchesCampaign(leadCampaign: string | null, campaign: { id: string; name: string }): boolean {
  if (!leadCampaign) return false
  const v = leadCampaign.trim()
  return v === campaign.id || v === `Google Ads ${campaign.id}` || norm(v) === norm(campaign.name)
}
