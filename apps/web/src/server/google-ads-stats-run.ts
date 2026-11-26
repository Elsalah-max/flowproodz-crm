// Statistiques Google Ads : travail serveur (base). Réception des chiffres envoyés par le script et rapport croisé avec le CRM.
// Fichier SERVEUR uniquement : jamais importé par un écran (les fonctions appelées par l'écran sont dans google-ads-stats.ts).
import { and, eq, gte, inArray, lt, lte } from "drizzle-orm"
import { db } from "@/db"
import { contact, deal, googleAdsDaily, integrationGoogleAdsStats, invoice, invoicePayment } from "@/db/schema"
import { addDays, todayTunis } from "@/lib/subscription"
import { leadMatchesCampaign, periodRange, pushSchema } from "./google-ads-stats-core"
import type { GadsPeriod } from "./google-ads-stats-core"

export type PushResult = { status: 200 | 400 | 404; body: { ok: true; rows: number } | { error: string } }

/** Envoi du script : l'adresse secrète désigne l'espace ; les jours couverts sont REMPLACÉS (un nouvel envoi ne double jamais rien). */
export async function ingestGoogleAdsPush(token: string, raw: unknown): Promise<PushResult> {
  if (!/^[a-f0-9]{48}$/.test(token)) return { status: 404, body: { error: "Introuvable" } }
  const [s] = await db.select().from(integrationGoogleAdsStats).where(eq(integrationGoogleAdsStats.token, token)).limit(1)
  if (!s) return { status: 404, body: { error: "Introuvable" } }
  const parsed = pushSchema.safeParse(raw)
  if (!parsed.success) return { status: 400, body: { error: parsed.error.issues[0]?.message ?? "Données invalides" } }
  const p = parsed.data
  const orgId = s.organizationId
  await db.transaction(async (tx) => {
    await tx.delete(googleAdsDaily).where(and(eq(googleAdsDaily.organizationId, orgId), gte(googleAdsDaily.day, p.from), lte(googleAdsDaily.day, p.to)))
    for (let i = 0; i < p.rows.length; i += 1000) {
      await tx.insert(googleAdsDaily).values(
        p.rows.slice(i, i + 1000).map((r) => ({
          organizationId: orgId,
          campaignId: r.id,
          day: r.date,
          campaignName: r.name,
          cost: r.cost.toFixed(3),
          impressions: r.impressions,
          clicks: r.clicks,
          conversions: r.conversions.toFixed(2),
        })),
      )
    }
    await tx
      .update(integrationGoogleAdsStats)
      .set({ customerId: p.customerId || null, accountName: p.accountName || null, currency: p.currency, lastPushAt: new Date() })
      .where(eq(integrationGoogleAdsStats.organizationId, orgId))
  })
  return { status: 200, body: { ok: true, rows: p.rows.length } }
}

/** Rapport d'une période : dépense, clics et conversions Google par campagne, croisés avec les prospects, ventes et encaissements du CRM. */
export async function googleAdsReport(orgId: string, period: GadsPeriod, crmCurrency: string, today = todayTunis()) {
  const [s] = await db.select().from(integrationGoogleAdsStats).where(eq(integrationGoogleAdsStats.organizationId, orgId)).limit(1)
  if (!s) return { connected: false as const }
  const { since, until } = periodRange(period, today)
  const base = { connected: true as const, account: s.accountName || s.customerId || "Google Ads", currency: s.currency || crmCurrency, crmCurrency, since, until, lastPushAt: s.lastPushAt }
  if (!s.lastPushAt) return { ...base, waiting: true as const, campaigns: [], totals: null }

  const days = await db
    .select()
    .from(googleAdsDaily)
    .where(and(eq(googleAdsDaily.organizationId, orgId), gte(googleAdsDaily.day, since), lte(googleAdsDaily.day, until)))
  const byId = new Map<string, { id: string; name: string; lastDay: string; spend: number; impressions: number; clicks: number; conversions: number }>()
  for (const d of days) {
    const c = byId.get(d.campaignId) ?? { id: d.campaignId, name: d.campaignName, lastDay: d.day, spend: 0, impressions: 0, clicks: 0, conversions: 0 }
    // Le nom le plus récent gagne (une campagne renommée garde ses chiffres).
    if (d.day >= c.lastDay) {
      c.name = d.campaignName
      c.lastDay = d.day
    }
    c.spend += Number(d.cost)
    c.impressions += d.impressions
    c.clicks += d.clicks
    c.conversions += Number(d.conversions)
    byId.set(d.campaignId, c)
  }

  // Prospects arrivés de Google Ads sur la période (formulaires Google Ads ou site avec gclid / utm Google).
  const start = new Date(`${since}T00:00:00+01:00`)
  const end = new Date(`${addDays(until, 1)}T00:00:00+01:00`)
  const leads = await db
    .select({ id: contact.id, campaign: contact.campaign })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.source, "Google Ads"), gte(contact.createdAt, start), lt(contact.createdAt, end)))
  const campaignOf = new Map<string, string>()
  for (const l of leads) {
    const c = [...byId.values()].find((x) => leadMatchesCampaign(l.campaign, x))
    if (c) campaignOf.set(l.id, c.id)
  }
  const ids = [...campaignOf.keys()]
  const won = ids.length ? await db.select({ contactId: deal.contactId, amount: deal.amount }).from(deal).where(and(eq(deal.organizationId, orgId), inArray(deal.contactId, ids), eq(deal.stage, "Gagnée"))) : []
  const invs = ids.length ? await db.select({ id: invoice.id, contactId: invoice.contactId }).from(invoice).where(and(eq(invoice.organizationId, orgId), inArray(invoice.contactId, ids))) : []
  const paid = invs.length ? await db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount }).from(invoicePayment).where(inArray(invoicePayment.invoiceId, invs.map((i) => i.id))) : []
  const contactOfInvoice = new Map(invs.map((i) => [i.id, i.contactId ?? ""]))

  const campaigns = [...byId.values()].map((c) => {
    const mine = ids.filter((id) => campaignOf.get(id) === c.id)
    const sales = won.filter((w) => w.contactId && campaignOf.get(w.contactId) === c.id)
    const cashed = paid.filter((p) => campaignOf.get(contactOfInvoice.get(p.invoiceId) ?? "") === c.id).reduce((n, p) => n + Number(p.amount), 0)
    return {
      id: c.id,
      name: c.name,
      spend: round(c.spend),
      impressions: c.impressions,
      clicks: c.clicks,
      conversions: round(c.conversions),
      crmLeads: mine.length,
      costPerConversion: c.conversions > 0 ? round(c.spend / c.conversions) : null,
      wonDeals: sales.length,
      wonAmount: sales.reduce((n, w) => n + Number(w.amount), 0),
      cashed,
    }
  })
  campaigns.sort((a, b) => b.spend - a.spend)
  const sum = (k: "spend" | "clicks" | "conversions" | "crmLeads" | "wonDeals" | "wonAmount" | "cashed") => round(campaigns.reduce((n, c) => n + c[k], 0))
  const totals = { spend: sum("spend"), clicks: sum("clicks"), conversions: sum("conversions"), crmLeads: sum("crmLeads"), wonDeals: sum("wonDeals"), wonAmount: sum("wonAmount"), cashed: sum("cashed") }
  return { ...base, waiting: false as const, campaigns, totals: { ...totals, costPerConversion: totals.conversions > 0 ? round(totals.spend / totals.conversions) : null } }
}

const round = (n: number) => Math.round(n * 1000) / 1000
