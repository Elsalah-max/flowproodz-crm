// Statistiques Meta Ads (lecture seule) croisées avec le CRM : fichier SERVEUR uniquement (jamais importé par un écran).
import { and, eq, gte, inArray, lt, or } from "drizzle-orm"
import { db } from "@/db"
import { contact, deal, integrationMeta, invoice, invoicePayment } from "@/db/schema"
import { addDays, todayTunis } from "@/lib/subscription"
import { decryptSecret } from "./crypto"
import { graph } from "./meta-oauth"

export const AD_PERIODS = ["last_7d", "last_30d", "last_90d", "this_month"] as const
export type AdPeriod = (typeof AD_PERIODS)[number]

function range(period: AdPeriod, today: string) {
  if (period === "this_month") return { since: `${today.slice(0, 8)}01`, until: today }
  const n = period === "last_7d" ? 7 : period === "last_30d" ? 30 : 90
  return { since: addDays(today, -n), until: addDays(today, -1) }
}

type Insight = { campaign_id?: string; campaign_name?: string; spend?: string; impressions?: string; clicks?: string; actions?: { action_type: string; value: string }[] }
const LEAD_ACTIONS = new Set(["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead", "leadgen_grouped"])

const cache = new Map<string, { at: number; data: Insight[] }>()

export type MetaAdsCampaignRow = {
  id: string
  name: string
  spend: number
  impressions: number
  clicks: number
  metaLeads: number
  crmLeads: number
  costPerLead: number | null
  wonDeals: number
  wonAmount: number
  cashed: number
}

export type MetaAdsReportResult =
  | { connected: false }
  | { connected: true; error: string; account: string; currency: string; since: string; until: string }
  | {
      connected: true
      error: null
      account: string
      currency: string
      crmCurrency: string
      since: string
      until: string
      campaigns: MetaAdsCampaignRow[]
      totals: {
        spend: number
        metaLeads: number
        crmLeads: number
        wonDeals: number
        wonAmount: number
        cashed: number
        costPerLead: number | null
      }
    }

export async function metaAdsReport(orgId: string, period: AdPeriod, crmCurrency: string) {
  const [conn] = await db.select().from(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, "ads"))).limit(1)
  if (!conn) return { connected: false as const }
  const currency = (JSON.parse(conn.extra ?? "{}") as { currency?: string }).currency || conn.detail || "USD"
  const { since, until } = range(period, todayTunis())

  const key = `${orgId}:${period}`
  let rows: Insight[]
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 10 * 60_000) rows = hit.data
  else {
    try {
      const r = await graph<{ data?: Insight[] }>(`/${conn.accountId}/insights`, {
        access_token: decryptSecret(conn.tokenEnc),
        level: "campaign",
        fields: "campaign_id,campaign_name,spend,impressions,clicks,actions",
        time_range: JSON.stringify({ since, until }),
        limit: "200",
      })
      rows = r.data ?? []
      cache.set(key, { at: Date.now(), data: rows })
    } catch (e) {
      const msg = e instanceof Error ? e.message : ""
      return {
        connected: true as const,
        error: /expired|session|190|OAuth/i.test(msg) ? ("La connexion à Meta Ads a expiré : reconnectez-la dans Intégrations." as const) : ("Meta Ads ne répond pas pour le moment. Réessayez dans quelques minutes." as const),
        account: conn.accountName,
        currency,
        since,
        until,
      }
    }
  }

  const start = new Date(`${since}T00:00:00+01:00`)
  const end = new Date(`${addDays(until, 1)}T00:00:00+01:00`)
  const names = rows.map((r) => r.campaign_name ?? "").filter(Boolean)
  const leads = names.length
    ? await db
        .select({ id: contact.id, campaign: contact.campaign })
        .from(contact)
        .where(and(eq(contact.organizationId, orgId), inArray(contact.campaign, names), gte(contact.createdAt, start), lt(contact.createdAt, end), or(eq(contact.origin, "meta"), inArray(contact.source, ["Facebook", "Instagram", "Meta"]))))
    : []
  const ids = leads.map((l) => l.id)
  const won = ids.length ? await db.select({ contactId: deal.contactId, amount: deal.amount }).from(deal).where(and(eq(deal.organizationId, orgId), inArray(deal.contactId, ids), eq(deal.stage, "Gagnée"))) : []
  const invs = ids.length ? await db.select({ id: invoice.id, contactId: invoice.contactId }).from(invoice).where(and(eq(invoice.organizationId, orgId), inArray(invoice.contactId, ids))) : []
  const paid = invs.length ? await db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount }).from(invoicePayment).where(inArray(invoicePayment.invoiceId, invs.map((i) => i.id))) : []
  const contactOfInvoice = new Map(invs.map((i) => [i.id, i.contactId]))
  const campaignOf = new Map(leads.map((l) => [l.id, l.campaign ?? ""]))

  const campaigns: MetaAdsCampaignRow[] = rows.map((r) => {
    const name = r.campaign_name ?? "—"
    const spend = Number(r.spend ?? 0)
    const metaLeads = (r.actions ?? []).filter((a) => LEAD_ACTIONS.has(a.action_type)).reduce((n, a) => Math.max(n, Number(a.value)), 0)
    const mine = leads.filter((l) => l.campaign === name).map((l) => l.id)
    const sales = won.filter((w) => w.contactId && mine.includes(w.contactId))
    const cashed = paid.filter((p) => campaignOf.get(contactOfInvoice.get(p.invoiceId) ?? "") === name).reduce((n, p) => n + Number(p.amount), 0)
    return {
      id: r.campaign_id ?? name,
      name,
      spend,
      impressions: Number(r.impressions ?? 0),
      clicks: Number(r.clicks ?? 0),
      metaLeads,
      crmLeads: mine.length,
      costPerLead: metaLeads > 0 ? spend / metaLeads : null,
      wonDeals: sales.length,
      wonAmount: sales.reduce((n, w) => n + Number(w.amount), 0),
      cashed,
    }
  })
  campaigns.sort((a, b) => b.spend - a.spend)
  const sum = (k: "spend" | "metaLeads" | "crmLeads" | "wonDeals" | "wonAmount" | "cashed") => campaigns.reduce((n, c) => n + c[k], 0)
  const totals = { spend: sum("spend"), metaLeads: sum("metaLeads"), crmLeads: sum("crmLeads"), wonDeals: sum("wonDeals"), wonAmount: sum("wonAmount"), cashed: sum("cashed") }
  return {
    connected: true as const,
    error: null,
    account: conn.accountName,
    currency,
    crmCurrency,
    since,
    until,
    campaigns,
    totals: { ...totals, costPerLead: totals.metaLeads > 0 ? totals.spend / totals.metaLeads : null },
  }
}
