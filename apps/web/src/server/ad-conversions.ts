// Conversions publicitaires — partie SERVEUR : on fige les conversions (prospect qualifié, vente gagnée), on les envoie à Meta
// (API Conversions) et on les expose à Google Ads dans un fichier relu chaque jour. Voir ad-conversions-core.ts pour les formats.
import { createServerFn } from "@tanstack/react-start"
import { and, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { adConversion, contact, deal, integrationConversions, metaLead, organization } from "@/db/schema"
import { GOOGLE_MAX_AGE_DAYS, META_MAX_AGE_DAYS, QUALIFIED_STAGES, WON_STAGE, googleCsv, metaEvent, metaIdentifiable } from "./ad-conversions-core"
import type { ConversionKind, ConversionRow } from "./ad-conversions-core"
import { auditS } from "./audit"
import { decryptSecret, encryptSecret, randomToken } from "./crypto"
import { authed, ownerNotDemo } from "./session"

const graphBase = () => (process.env.META_GRAPH_BASE ?? "https://graph.facebook.com").replace(/\/$/, "")
const graphVersion = () => process.env.META_GRAPH_VERSION ?? "v21.0"

/**
 * Fige les nouvelles conversions d'un espace : une opportunité qui a dépassé « Prospect » devient « qualified » (une fois),
 * une opportunité « Gagnée » devient « won » (une fois, avec son montant). La date est celle de la première détection : elle ne bouge plus.
 */
export async function snapshotConversions(orgId: string, now = new Date()) {
  const [org] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const currency = org?.currency ?? "TND"
  const since = new Date(now.getTime() - GOOGLE_MAX_AGE_DAYS * 86_400_000)
  const deals = await db
    .select({ id: deal.id, stage: deal.stage, amount: deal.amount, contactId: deal.contactId, updatedAt: deal.updatedAt })
    .from(deal)
    .where(and(eq(deal.organizationId, orgId), eq(deal.archived, false), inArray(deal.stage, [...QUALIFIED_STAGES]), gte(deal.updatedAt, since)))
  const rows: (typeof adConversion.$inferInsert)[] = []
  for (const d of deals) {
    const at = d.updatedAt > now ? now : d.updatedAt
    rows.push({ organizationId: orgId, dealId: d.id, kind: "qualified", contactId: d.contactId, occurredAt: at, value: "0", currency })
    if (d.stage === WON_STAGE) rows.push({ organizationId: orgId, dealId: d.id, kind: "won", contactId: d.contactId, occurredAt: at, value: String(Number(d.amount) || 0), currency })
  }
  if (!rows.length) return 0
  const inserted = await db.insert(adConversion).values(rows).onConflictDoNothing().returning({ dealId: adConversion.dealId })
  return inserted.length
}

type Settings = typeof integrationConversions.$inferSelect

export async function conversionSettings(orgId: string): Promise<Settings | null> {
  const [s] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
  return s ?? null
}

/** Envoie à Meta les conversions pas encore envoyées (moins de 7 jours, contact identifiable). Une erreur est gardée et réessayée plus tard. */
export async function sendMetaConversions(orgId: string, s: Settings, now = new Date()) {
  if (!s.metaDatasetId || !s.metaTokenEnc) return { sent: 0, skipped: 0, error: null as string | null }
  let token: string
  try {
    token = decryptSecret(s.metaTokenEnc)
  } catch {
    return { sent: 0, skipped: 0, error: "Jeton Meta illisible : enregistrez-le de nouveau." }
  }
  const since = new Date(now.getTime() - META_MAX_AGE_DAYS * 86_400_000)
  const pending = await db
    .select()
    .from(adConversion)
    .where(and(eq(adConversion.organizationId, orgId), isNull(adConversion.metaSentAt), gte(adConversion.occurredAt, since)))
    .limit(500)
  if (!pending.length) return { sent: 0, skipped: 0, error: null }
  const contactIds = [...new Set(pending.map((p) => p.contactId).filter((x): x is string => !!x))]
  const contacts = contactIds.length
    ? await db
        .select({ id: contact.id, email: contact.email, phone: contact.phone, firstName: contact.firstName, lastName: contact.lastName, country: contact.country, adClick: contact.adClick })
        .from(contact)
        .where(and(eq(contact.organizationId, orgId), inArray(contact.id, contactIds)))
    : []
  const leads = contactIds.length ? await db.select({ contactId: metaLead.contactId, leadId: metaLead.leadId }).from(metaLead).where(and(eq(metaLead.organizationId, orgId), inArray(metaLead.contactId, contactIds))) : []
  const events: { p: (typeof pending)[number]; e: ReturnType<typeof metaEvent> }[] = []
  let skipped = 0
  for (const p of pending) {
    const c = contacts.find((x) => x.id === p.contactId)
    const leadId = leads.find((l) => l.contactId === p.contactId)?.leadId ?? null
    if (!c || !metaIdentifiable(c, leadId)) {
      skipped++
      continue
    }
    const row: ConversionRow = { dealId: p.dealId, kind: p.kind as ConversionKind, occurredAt: p.occurredAt, value: Number(p.value), currency: p.currency }
    events.push({ p, e: metaEvent(row, c, leadId) })
  }
  // Les conversions sans aucun identifiant ne seront jamais envoyables : marquées pour ne plus être relues.
  const unsendable = pending.filter((p) => !events.some((x) => x.p === p))
  if (unsendable.length)
    await db
      .update(adConversion)
      .set({ metaSentAt: now, metaError: "contact sans e-mail, téléphone ni identifiant Meta : non envoyé" })
      .where(and(eq(adConversion.organizationId, orgId), isNull(adConversion.metaSentAt), inArray(sql`${adConversion.dealId} || ':' || ${adConversion.kind}`, unsendable.map((u) => `${u.dealId}:${u.kind}`))))
  let sent = 0
  let error: string | null = null
  for (let i = 0; i < events.length; i += 100) {
    const batch = events.slice(i, i + 100)
    const res = await fetch(`${graphBase()}/${graphVersion()}/${encodeURIComponent(s.metaDatasetId)}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: batch.map((x) => x.e), access_token: token, ...(s.metaTestCode ? { test_event_code: s.metaTestCode } : {}) }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    const json = res ? ((await res.json().catch(() => ({}))) as { events_received?: number; error?: { message?: string } }) : {}
    const keys = batch.map((x) => `${x.p.dealId}:${x.p.kind}`)
    const where = and(eq(adConversion.organizationId, orgId), inArray(sql`${adConversion.dealId} || ':' || ${adConversion.kind}`, keys))
    if (res?.ok && (json.events_received ?? 0) > 0) {
      await db.update(adConversion).set({ metaSentAt: now, metaError: null }).where(where)
      sent += batch.length
    } else {
      error = json.error?.message ? `Meta a refusé l'envoi : ${json.error.message}` : "Meta ne répond pas : nouvel essai demain."
      await db.update(adConversion).set({ metaError: error.slice(0, 300) }).where(where)
    }
  }
  return { sent, skipped, error }
}

/** Tâche du matin : pour chaque espace configuré, figer les nouvelles conversions et les envoyer à Meta. */
export async function runAllConversions() {
  const all = await db.select().from(integrationConversions)
  let sent = 0
  for (const s of all) {
    try {
      await snapshotConversions(s.organizationId)
      sent += (await sendMetaConversions(s.organizationId, s)).sent
    } catch (e) {
      console.error("[conversions]", s.organizationId, e)
    }
  }
  return { orgs: all.length, sent }
}

/** Fichier lu par Google Ads (importation planifiée) : conversions des 90 derniers jours dont le contact vient d'un clic Google. */
export async function googleFeed(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null
  const [s] = await db.select().from(integrationConversions).where(eq(integrationConversions.googleFeedToken, token)).limit(1)
  if (!s) return null
  await snapshotConversions(s.organizationId)
  const since = new Date(Date.now() - GOOGLE_MAX_AGE_DAYS * 86_400_000)
  const rows = await db
    .select({ dealId: adConversion.dealId, kind: adConversion.kind, occurredAt: adConversion.occurredAt, value: adConversion.value, currency: adConversion.currency, adClick: contact.adClick })
    .from(adConversion)
    .innerJoin(contact, and(eq(contact.id, adConversion.contactId), eq(contact.organizationId, adConversion.organizationId)))
    .where(and(eq(adConversion.organizationId, s.organizationId), gte(adConversion.occurredAt, since), isNotNull(contact.adClick)))
  return googleCsv(
    rows.map((r) => ({ row: { dealId: r.dealId, kind: r.kind as ConversionKind, occurredAt: r.occurredAt, value: Number(r.value), currency: r.currency }, gclid: r.adClick?.gclid })),
    { won: s.googleWonName, qualified: s.googleQualifiedName },
  )
}

// ---------- Réglages (Intégrations) ----------
export const getConversionSettings = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const [s] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    const [stats] = await db
      .select({
        total: sql<number>`count(*)::int`,
        metaSent: sql<number>`count(*) filter (where ${adConversion.metaSentAt} is not null and ${adConversion.metaError} is null)::int`,
        lastError: sql<string | null>`max(${adConversion.metaError})`,
      })
      .from(adConversion)
      .where(eq(adConversion.organizationId, orgId))
    return {
      owner: context.session.role === "owner" && !context.session.demo,
      meta: { connected: !!(s?.metaDatasetId && s.metaTokenEnc), datasetId: s?.metaDatasetId ?? "", testCode: s?.metaTestCode ?? "" },
      google: { feedToken: s?.googleFeedToken ?? null, wonName: s?.googleWonName ?? "Vente CRM", qualifiedName: s?.googleQualifiedName ?? "Prospect qualifié CRM" },
      stats: { total: stats?.total ?? 0, metaSent: stats?.metaSent ?? 0, lastError: stats?.lastError ?? null },
    }
  })

export const saveMetaConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(
    z.object({
      datasetId: z.string().trim().regex(/^\d{6,25}$/, "Identifiant du jeu de données invalide (des chiffres)"),
      token: z.string().trim().max(1000).default(""),
      testCode: z.string().trim().max(40).regex(/^[A-Za-z0-9_]*$/, "Code de test invalide").default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [cur] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    if (!data.token && !cur?.metaTokenEnc) throw new Error("Collez le jeton d'accès de l'API Conversions.")
    const set = { metaDatasetId: data.datasetId, metaTestCode: data.testCode || null, ...(data.token ? { metaTokenEnc: encryptSecret(data.token) } : {}) }
    await db.insert(integrationConversions).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: integrationConversions.organizationId, set })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.conversions_meta", "Conversions Meta configurées")
    return { ok: true }
  })

export const disconnectMetaConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.update(integrationConversions).set({ metaDatasetId: null, metaTokenEnc: null, metaTestCode: null }).where(eq(integrationConversions.organizationId, context.session.organizationId))
    return { ok: true }
  })

export const enableGoogleConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ wonName: z.string().trim().min(1).max(100), qualifiedName: z.string().trim().min(1).max(100), regenerate: z.boolean().default(false) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [cur] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    const token = !cur?.googleFeedToken || data.regenerate ? randomToken(24) : cur.googleFeedToken
    const set = { googleFeedToken: token, googleWonName: data.wonName, googleQualifiedName: data.qualifiedName }
    await db.insert(integrationConversions).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: integrationConversions.organizationId, set })
    return { ok: true }
  })

export const disableGoogleConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.update(integrationConversions).set({ googleFeedToken: null }).where(eq(integrationConversions.organizationId, context.session.organizationId))
    return { ok: true }
  })

/** « Envoyer maintenant » : fige et envoie tout de suite (sans attendre la tâche du matin). */
export const sendConversionsNow = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const [s] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    const found = await snapshotConversions(orgId)
    const meta = s ? await sendMetaConversions(orgId, s) : { sent: 0, skipped: 0, error: null }
    return { found, ...meta }
  })
