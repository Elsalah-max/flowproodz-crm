import { and, asc, desc, eq, gte, ilike, lt, lte, or, sql } from "drizzle-orm"
import type { SQL } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, apiRequestLog, company, contact, contactNote, conversation, deal, integrationApiKey, invoice, invoiceItem, invoicePayment, message, organization, agentProfile } from "@/db/schema"
import { API_RATE_LIMIT_PER_MINUTE } from "@/lib/api-spec"
import { countryFromPhone, isCountryCode } from "@/lib/countries"
import { CONTACT_SECTORS } from "@/lib/contact-sectors"
import { subscriptionOf } from "@/lib/subscription"
import { PAYMENT_METHODS, currencyDecimals, deriveStatus, netToPay, roundTo } from "@/lib/invoice-math"
import { ACTIVITY_TYPES } from "./activities"
import { deliverInvoiceEmail, paidByInvoice, recordPayment } from "./billing-core"
import { sha256 } from "./crypto"
import { CONTACT_STATUSES, customFieldsSchema } from "./contacts"
import { receiveMessage } from "./inbound"
import { sendConversationEmail } from "./inbox-mail"
import { DEAL_SOURCES, DEAL_STAGES, STAGE_PROBABILITY, likePattern, newId } from "./util"
import { emitEvent } from "./webhooks"
import { onDealWon, onNewLead } from "./automations-core"

// ---------- outils ----------
class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } })
const fail = (status: number, code: string, message: string, details?: unknown) => new ApiError(status, code, message, details)

type Ctx = { orgId: string; keyId: string; keyName: string; scopes: string[]; url: URL; request: Request; currency: string }
type Params = Record<string, string>
type Handler = (ctx: Ctx, params: Params) => Promise<Response>

/** Retire le caractère de remplacement Unicode (texte envoyé avec un encodage cassé) de toutes les chaînes du corps. */
function stripBroken(v: unknown): unknown {
  if (typeof v === "string") return v.replace(/�/g, "")
  if (Array.isArray(v)) return v.map(stripBroken)
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripBroken(x)]))
  return v
}

async function body<T>(ctx: Ctx, schema: z.ZodType<T>): Promise<T> {
  const raw0 = await ctx.request.json().catch(() => null)
  if (raw0 === null || typeof raw0 !== "object") throw fail(400, "invalid_json", "Le corps de la requête doit être un objet JSON.")
  const raw = stripBroken(raw0)
  const r = schema.safeParse(raw)
  if (!r.success) throw fail(400, "validation_error", "Données invalides.", r.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })))
  return r.data
}

function paging(url: URL) {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50))
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0)
  return { limit, offset }
}

const page = <T>(data: T[], total: number, p: { limit: number; offset: number }) => json({ data, total, limit: p.limit, offset: p.offset })
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)
const optStr = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v.replace(/�/g, "").trim() || null : null))
const isoDate = z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), "Date invalide (format ISO attendu)")

// ---------- limite de débit (par clé, 120 requêtes par minute) ----------
const hits = new Map<string, number[]>()
function rateLimit(keyId: string) {
  const limit = Math.max(1, Number(process.env.API_RATE_LIMIT) || API_RATE_LIMIT_PER_MINUTE)
  const now = Date.now()
  const recent = (hits.get(keyId) ?? []).filter((t) => now - t < 60_000)
  if (recent.length >= limit) {
    hits.set(keyId, recent)
    return Math.max(1, Math.ceil((60_000 - (now - recent[0]!)) / 1000))
  }
  recent.push(now)
  hits.set(keyId, recent)
  return 0
}

// ---------- contacts ----------
const contactOut = (c: typeof contact.$inferSelect) => ({
  id: c.id,
  firstName: c.firstName,
  lastName: c.lastName,
  email: c.email,
  phone: c.phone,
  country: c.country ?? countryFromPhone(c.phone),
  status: c.status,
  source: c.source,
  campaign: c.campaign,
  companyId: c.companyId,
  tags: c.tags,
  website: c.website,
  sector: c.sector ?? null,
  linkedin: c.linkedin,
  facebook: c.facebook,
  instagram: c.instagram,
  twitter: c.twitter,
  tiktok: c.tiktok,
  customFields: c.customFields ?? {},
  createdAt: iso(c.createdAt),
  updatedAt: iso(c.updatedAt),
})

const contactFields = {
  firstName: z.string().trim().min(1, "Prénom requis").max(100),
  lastName: z.string().trim().max(100),
  email: z.string().trim().toLowerCase().email("E-mail invalide").nullish().transform((v) => v || null),
  phone: optStr(40),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || isCountryCode(v), "Pays invalide (code ISO à deux lettres, ex. TN, MA, FR)"),
  status: z.enum(CONTACT_STATUSES),
  source: optStr(60),
  campaign: optStr(100),
  companyId: optStr(100),
  tags: optStr(300),
  website: optStr(200),
  sector: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v === "" ? null : v ?? null))
    .refine((v) => v === null || (CONTACT_SECTORS as readonly string[]).includes(v), "Secteur invalide. Valeurs acceptées : " + CONTACT_SECTORS.join(", ")),
  linkedin: optStr(200),
  facebook: optStr(200),
  instagram: optStr(200),
  twitter: optStr(200),
  tiktok: optStr(200),
  customFields: customFieldsSchema.optional(),
}
// En modification, les informations sont fusionnées avec l'existant : une valeur vide retire l'information.
const customFieldsPatch = z.record(z.string().trim().min(1).max(60), z.string().trim().max(1000))
const contactCreate = z.object({ ...contactFields, lastName: contactFields.lastName.default(""), status: contactFields.status.default("prospect") })
const contactPatch = z.object({ ...contactFields, customFields: customFieldsPatch }).partial()

const digits = (v: string) => v.replace(/\D/g, "")

async function findDuplicate(orgId: string, email: string | null, phone: string | null, excludeId?: string) {
  const conds: SQL[] = []
  if (email) conds.push(sql`lower(${contact.email}) = ${email}`)
  const d = phone ? digits(phone) : ""
  if (d.length >= 8) conds.push(sql`right(regexp_replace(coalesce(${contact.phone}, ''), '\\D', '', 'g'), 8) = ${d.slice(-8)}`)
  if (conds.length === 0) return null
  const [row] = await db
    .select({ id: contact.id })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), or(...conds), excludeId ? sql`${contact.id} <> ${excludeId}` : undefined))
    .limit(1)
  return row?.id ?? null
}

async function assertCompany(orgId: string, id: string | null | undefined) {
  if (!id) return
  const [c] = await db.select({ id: company.id }).from(company).where(and(eq(company.id, id), eq(company.organizationId, orgId))).limit(1)
  if (!c) throw fail(422, "invalid_reference", "companyId : entreprise introuvable dans cet espace.")
}
async function assertContact(orgId: string, id: string | null | undefined, field = "contactId") {
  if (!id) return
  const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, id), eq(contact.organizationId, orgId))).limit(1)
  if (!c) throw fail(422, "invalid_reference", `${field} : contact introuvable dans cet espace.`)
}

const listContacts: Handler = async (ctx) => {
  const p = paging(ctx.url)
  const s = ctx.url.searchParams
  const where: (SQL | undefined)[] = [eq(contact.organizationId, ctx.orgId), eq(contact.archived, false)]
  const q = s.get("q")?.trim()
  if (q) {
    const like = likePattern(q)
    where.push(or(ilike(contact.firstName, like), ilike(contact.lastName, like), ilike(contact.email, like), ilike(contact.phone, like), ilike(sql`${contact.firstName} || ' ' || ${contact.lastName}`, like)))
  }
  const st = s.get("status")
  if (st) where.push(eq(contact.status, st))
  const src = s.get("source")
  if (src) where.push(eq(contact.source, src))
  const since = s.get("updated_since")
  if (since && !Number.isNaN(Date.parse(since))) where.push(gte(contact.updatedAt, new Date(since)))
  const w = and(...where)
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(contact).where(w)
  const rows = await db.select().from(contact).where(w).orderBy(desc(contact.createdAt)).limit(p.limit).offset(p.offset)
  return page(rows.map(contactOut), n, p)
}

const getContactH: Handler = async (ctx, params) => {
  const [c] = await db.select().from(contact).where(and(eq(contact.id, params.id!), eq(contact.organizationId, ctx.orgId))).limit(1)
  if (!c) throw fail(404, "not_found", "Contact introuvable.")
  return json(contactOut(c))
}

async function insertContact(orgId: string, d: z.infer<typeof contactCreate>, defaultSource: string, origin: "api" | "import") {
  const id = newId()
  await db.insert(contact).values({ id, organizationId: orgId, ...d, country: d.country ?? countryFromPhone(d.phone), source: d.source ?? defaultSource, origin })
  emitEvent(orgId, "contact.created", { id, firstName: d.firstName, lastName: d.lastName, email: d.email })
  if (origin === "api" && d.status === "prospect") await onNewLead(orgId, id, origin)
  return id
}

const createContact: Handler = async (ctx) => {
  const d = await body(ctx, contactCreate)
  await assertCompany(ctx.orgId, d.companyId)
  const dup = await findDuplicate(ctx.orgId, d.email, d.phone)
  if (dup) throw fail(409, "duplicate", "Un contact avec cet e-mail ou ce téléphone existe déjà.", { existingId: dup })
  const id = await insertContact(ctx.orgId, d, "API", "api")
  const [c] = await db.select().from(contact).where(eq(contact.id, id)).limit(1)
  return json(contactOut(c!), 201)
}

const bulkContacts: Handler = async (ctx) => {
  const { contacts } = await body(ctx, z.object({ contacts: z.array(z.unknown()).min(1, "Liste vide").max(500, "500 contacts maximum par appel") }))
  const created: string[] = []
  const skipped: { index: number; existingId: string }[] = []
  const errors: { index: number; message: string }[] = []
  const seen = new Set<string>()
  for (const [index, raw] of contacts.entries()) {
    const r = contactCreate.safeParse(raw)
    if (!r.success) {
      errors.push({ index, message: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" ; ") })
      continue
    }
    const d = r.data
    const key = d.email ?? (d.phone ? digits(d.phone).slice(-8) : "")
    if (key && seen.has(key)) {
      skipped.push({ index, existingId: "(doublon dans la liste envoyée)" })
      continue
    }
    try {
      await assertCompany(ctx.orgId, d.companyId)
      const dup = await findDuplicate(ctx.orgId, d.email, d.phone)
      if (dup) {
        skipped.push({ index, existingId: dup })
        continue
      }
      if (key) seen.add(key)
      created.push(await insertContact(ctx.orgId, d, "API", "import"))
    } catch (e) {
      errors.push({ index, message: e instanceof Error ? e.message : "Erreur" })
    }
  }
  return json({ created: created.length, skipped: skipped.length, failed: errors.length, ids: created, skippedItems: skipped, errors }, 201)
}

const patchContact: Handler = async (ctx, params) => {
  const d = await body(ctx, contactPatch)
  if (Object.keys(d).length === 0) throw fail(400, "validation_error", "Aucun champ à modifier.")
  await assertCompany(ctx.orgId, d.companyId)
  if (d.email || d.phone) {
    const dup = await findDuplicate(ctx.orgId, d.email ?? null, d.phone ?? null, params.id)
    if (dup) throw fail(409, "duplicate", "Un autre contact a déjà cet e-mail ou ce téléphone.", { existingId: dup })
  }
  const { customFields: patchFields, ...rest } = d
  let customFields: Record<string, string> | null | undefined
  if (patchFields) {
    const [cur] = await db.select({ f: contact.customFields }).from(contact).where(and(eq(contact.id, params.id!), eq(contact.organizationId, ctx.orgId))).limit(1)
    const merged = { ...(cur?.f ?? {}), ...patchFields }
    for (const [k, v] of Object.entries(merged)) if (v === "") delete merged[k]
    if (Object.keys(merged).length > 30) throw fail(400, "validation_error", "30 informations maximum.")
    customFields = Object.keys(merged).length ? merged : null
  }
  const [c] = await db.update(contact).set({ ...rest, ...(customFields !== undefined ? { customFields } : {}), updatedAt: new Date() }).where(and(eq(contact.id, params.id!), eq(contact.organizationId, ctx.orgId))).returning()
  if (!c) throw fail(404, "not_found", "Contact introuvable.")
  return json(contactOut(c))
}

const archiveContact: Handler = async (ctx, params) => {
  const r = await db.update(contact).set({ archived: true, updatedAt: new Date() }).where(and(eq(contact.id, params.id!), eq(contact.organizationId, ctx.orgId))).returning({ id: contact.id })
  if (r.length === 0) throw fail(404, "not_found", "Contact introuvable.")
  return json({ ok: true })
}

// ---------- entreprises ----------
const companyOut = (c: typeof company.$inferSelect) => ({ id: c.id, name: c.name, website: c.website, email: c.email, phone: c.phone, address: c.address, sector: c.sector ?? null, createdAt: iso(c.createdAt), updatedAt: iso(c.updatedAt) })
const companyFields = {
  name: z.string().trim().min(1, "Nom requis").max(150),
  website: optStr(200),
  email: optStr(150),
  phone: optStr(40),
  address: optStr(300),
  sector: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v === "" ? null : v ?? null))
    .refine((v) => v === null || (CONTACT_SECTORS as readonly string[]).includes(v), "Secteur invalide. Valeurs acceptées : " + CONTACT_SECTORS.join(", ")),
}

const listCompanies: Handler = async (ctx) => {
  const p = paging(ctx.url)
  const q = ctx.url.searchParams.get("q")?.trim()
  const w = and(eq(company.organizationId, ctx.orgId), eq(company.archived, false), q ? ilike(company.name, likePattern(q)) : undefined)
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(company).where(w)
  const rows = await db.select().from(company).where(w).orderBy(asc(company.name)).limit(p.limit).offset(p.offset)
  return page(rows.map(companyOut), n, p)
}
const getCompanyH: Handler = async (ctx, params) => {
  const [c] = await db.select().from(company).where(and(eq(company.id, params.id!), eq(company.organizationId, ctx.orgId))).limit(1)
  if (!c) throw fail(404, "not_found", "Entreprise introuvable.")
  return json(companyOut(c))
}
const createCompany: Handler = async (ctx) => {
  const d = await body(ctx, z.object(companyFields))
  const id = newId()
  await db.insert(company).values({ id, organizationId: ctx.orgId, ...d })
  const [c] = await db.select().from(company).where(eq(company.id, id)).limit(1)
  return json(companyOut(c!), 201)
}
const patchCompany: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object(companyFields).partial())
  if (Object.keys(d).length === 0) throw fail(400, "validation_error", "Aucun champ à modifier.")
  const [c] = await db.update(company).set({ ...d, updatedAt: new Date() }).where(and(eq(company.id, params.id!), eq(company.organizationId, ctx.orgId))).returning()
  if (!c) throw fail(404, "not_found", "Entreprise introuvable.")
  return json(companyOut(c))
}
const archiveCompany: Handler = async (ctx, params) => {
  const r = await db.update(company).set({ archived: true, updatedAt: new Date() }).where(and(eq(company.id, params.id!), eq(company.organizationId, ctx.orgId))).returning({ id: company.id })
  if (r.length === 0) throw fail(404, "not_found", "Entreprise introuvable.")
  return json({ ok: true })
}

// ---------- opportunités ----------
const dealOut = (d: typeof deal.$inferSelect) => ({
  id: d.id,
  name: d.name,
  amount: Number(d.amount),
  stage: d.stage,
  probability: d.probability,
  source: d.source,
  expectedCloseAt: iso(d.expectedCloseAt),
  contactId: d.contactId,
  companyId: d.companyId,
  createdAt: iso(d.createdAt),
  updatedAt: iso(d.updatedAt),
})
const dealFields = {
  name: z.string().trim().min(1, "Nom requis").max(150),
  amount: z.number().min(0, "Montant invalide").max(1e12),
  stage: z.enum(DEAL_STAGES),
  source: z.enum(DEAL_SOURCES).nullish().transform((v) => v ?? null),
  expectedCloseAt: isoDate.nullish().transform((v) => (v ? new Date(v) : null)),
  contactId: optStr(100),
  companyId: optStr(100),
}
const stagesH: Handler = async () => json({ data: DEAL_STAGES.map((name, position) => ({ name, position, probability: STAGE_PROBABILITY[name] })) })

const listDeals: Handler = async (ctx) => {
  const p = paging(ctx.url)
  const s = ctx.url.searchParams
  const q = s.get("q")?.trim()
  const w = and(
    eq(deal.organizationId, ctx.orgId),
    eq(deal.archived, false),
    q ? ilike(deal.name, likePattern(q)) : undefined,
    s.get("stage") ? eq(deal.stage, s.get("stage")!) : undefined,
    s.get("contactId") ? eq(deal.contactId, s.get("contactId")!) : undefined,
    s.get("companyId") ? eq(deal.companyId, s.get("companyId")!) : undefined,
  )
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(deal).where(w)
  const rows = await db.select().from(deal).where(w).orderBy(desc(deal.createdAt)).limit(p.limit).offset(p.offset)
  return page(rows.map(dealOut), n, p)
}
const getDealH: Handler = async (ctx, params) => {
  const [d] = await db.select().from(deal).where(and(eq(deal.id, params.id!), eq(deal.organizationId, ctx.orgId))).limit(1)
  if (!d) throw fail(404, "not_found", "Opportunité introuvable.")
  return json(dealOut(d))
}
const createDeal: Handler = async (ctx) => {
  const d = await body(ctx, z.object({ ...dealFields, amount: dealFields.amount.default(0), stage: dealFields.stage.default("Prospect") }))
  await assertContact(ctx.orgId, d.contactId)
  await assertCompany(ctx.orgId, d.companyId)
  const id = newId()
  await db.insert(deal).values({ id, organizationId: ctx.orgId, ...d, amount: String(d.amount), probability: STAGE_PROBABILITY[d.stage] })
  if (d.stage === "Gagnée") {
    emitEvent(ctx.orgId, "deal.won", { id })
    await onDealWon(ctx.orgId, id)
  }
  const [row] = await db.select().from(deal).where(eq(deal.id, id)).limit(1)
  return json(dealOut(row!), 201)
}
const patchDeal: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object(dealFields).partial())
  if (Object.keys(d).length === 0) throw fail(400, "validation_error", "Aucun champ à modifier.")
  await assertContact(ctx.orgId, d.contactId)
  await assertCompany(ctx.orgId, d.companyId)
  const [before] = await db.select({ stage: deal.stage }).from(deal).where(and(eq(deal.id, params.id!), eq(deal.organizationId, ctx.orgId))).limit(1)
  if (!before) throw fail(404, "not_found", "Opportunité introuvable.")
  const set: Partial<typeof deal.$inferInsert> = { ...d, amount: d.amount !== undefined ? String(d.amount) : undefined, updatedAt: new Date() }
  if (d.stage) set.probability = STAGE_PROBABILITY[d.stage]
  const [row] = await db.update(deal).set(set).where(and(eq(deal.id, params.id!), eq(deal.organizationId, ctx.orgId))).returning()
  if (d.stage === "Gagnée" && before.stage !== "Gagnée") {
    emitEvent(ctx.orgId, "deal.won", { id: params.id })
    await onDealWon(ctx.orgId, params.id!)
  }
  return json(dealOut(row!))
}
const archiveDeal: Handler = async (ctx, params) => {
  const r = await db.update(deal).set({ archived: true, updatedAt: new Date() }).where(and(eq(deal.id, params.id!), eq(deal.organizationId, ctx.orgId))).returning({ id: deal.id })
  if (r.length === 0) throw fail(404, "not_found", "Opportunité introuvable.")
  return json({ ok: true })
}

// ---------- activités ----------
const activityOut = (a: typeof activity.$inferSelect) => ({
  id: a.id,
  type: a.type,
  title: a.title,
  description: a.description,
  dueDate: iso(a.dueDate),
  done: a.done,
  completedAt: iso(a.completedAt),
  contactId: a.contactId,
  companyId: a.companyId,
  dealId: a.dealId,
  createdAt: iso(a.createdAt),
})
const activityFields = {
  title: z.string().trim().min(1, "Titre requis").max(200),
  type: z.enum(ACTIVITY_TYPES),
  description: optStr(2000),
  dueDate: isoDate.nullish().transform((v) => (v ? new Date(v) : null)),
  contactId: optStr(100),
  companyId: optStr(100),
  dealId: optStr(100),
}
const listActivities: Handler = async (ctx) => {
  const p = paging(ctx.url)
  const s = ctx.url.searchParams
  const done = s.get("done")
  const before = s.get("due_before")
  const w = and(
    eq(activity.organizationId, ctx.orgId),
    done === "true" || done === "false" ? eq(activity.done, done === "true") : undefined,
    s.get("type") ? eq(activity.type, s.get("type")!) : undefined,
    s.get("contactId") ? eq(activity.contactId, s.get("contactId")!) : undefined,
    before && !Number.isNaN(Date.parse(before)) ? lt(activity.dueDate, new Date(before)) : undefined,
  )
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(activity).where(w)
  const rows = await db.select().from(activity).where(w).orderBy(asc(activity.dueDate), desc(activity.createdAt)).limit(p.limit).offset(p.offset)
  return page(rows.map(activityOut), n, p)
}
const createActivity: Handler = async (ctx) => {
  const d = await body(ctx, z.object({ ...activityFields, type: activityFields.type.default("Tâche") }))
  await assertContact(ctx.orgId, d.contactId)
  await assertCompany(ctx.orgId, d.companyId)
  if (d.dealId) {
    const [x] = await db.select({ id: deal.id }).from(deal).where(and(eq(deal.id, d.dealId), eq(deal.organizationId, ctx.orgId))).limit(1)
    if (!x) throw fail(422, "invalid_reference", "dealId : opportunité introuvable dans cet espace.")
  }
  const id = newId()
  await db.insert(activity).values({ id, organizationId: ctx.orgId, ...d })
  const [a] = await db.select().from(activity).where(eq(activity.id, id)).limit(1)
  return json(activityOut(a!), 201)
}
const patchActivity: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object({ title: activityFields.title, description: activityFields.description, dueDate: activityFields.dueDate, done: z.boolean() }).partial())
  if (Object.keys(d).length === 0) throw fail(400, "validation_error", "Aucun champ à modifier.")
  const { done, ...rest } = d
  const set: Partial<typeof activity.$inferInsert> = { ...rest, updatedAt: new Date() }
  if (done !== undefined) {
    set.done = done
    set.completedAt = done ? new Date() : null
  }
  const [a] = await db.update(activity).set(set).where(and(eq(activity.id, params.id!), eq(activity.organizationId, ctx.orgId))).returning()
  if (!a) throw fail(404, "not_found", "Activité introuvable.")
  return json(activityOut(a))
}
const deleteActivity: Handler = async (ctx, params) => {
  const r = await db.delete(activity).where(and(eq(activity.id, params.id!), eq(activity.organizationId, ctx.orgId))).returning({ id: activity.id })
  if (r.length === 0) throw fail(404, "not_found", "Activité introuvable.")
  return json({ ok: true })
}

// ---------- factures ----------
type InvoiceRow = typeof invoice.$inferSelect
const today = () => new Date().toISOString().slice(0, 10)
function invoiceOut(r: InvoiceRow, paid: number) {
  const total = Number(r.total)
  const withholding = Number(r.withholding)
  const due = netToPay(total, withholding, currencyDecimals(r.currency))
  const status = deriveStatus({ status: r.status, total: due, paid, dueDate: r.dueDate }, today(), currencyDecimals(r.currency))
  return {
    id: r.id,
    number: r.number,
    status,
    clientName: r.clientName,
    clientEmail: r.clientEmail,
    contactId: r.contactId,
    issueDate: r.issueDate,
    dueDate: r.dueDate,
    currency: r.currency,
    total,
    withholding,
    netToPay: due,
    paid,
    balance: status === "draft" || status === "void" ? 0 : roundTo(due - paid, currencyDecimals(r.currency)),
    emailedAt: iso(r.emailedAt),
  }
}
const listInvoices: Handler = async (ctx) => {
  const p = paging(ctx.url)
  const s = ctx.url.searchParams
  const rows = await db
    .select()
    .from(invoice)
    .where(and(eq(invoice.organizationId, ctx.orgId), s.get("contactId") ? eq(invoice.contactId, s.get("contactId")!) : undefined, s.get("due_before") ? lte(invoice.dueDate, s.get("due_before")!) : undefined))
    .orderBy(desc(invoice.issueDate), desc(invoice.number))
  const paid = await paidByInvoice(ctx.orgId, rows.map((r) => r.id))
  let out = rows.map((r) => invoiceOut(r, paid.get(r.id) ?? 0))
  const st = s.get("status")
  if (st) out = out.filter((i) => i.status === st)
  return page(out.slice(p.offset, p.offset + p.limit), out.length, p)
}
const getInvoiceH: Handler = async (ctx, params) => {
  const [r] = await db.select().from(invoice).where(and(eq(invoice.id, params.id!), eq(invoice.organizationId, ctx.orgId))).limit(1)
  if (!r) throw fail(404, "not_found", "Facture introuvable.")
  const items = await db.select().from(invoiceItem).where(eq(invoiceItem.invoiceId, r.id)).orderBy(asc(invoiceItem.position))
  const pays = await db.select().from(invoicePayment).where(eq(invoicePayment.invoiceId, r.id)).orderBy(asc(invoicePayment.paidAt))
  const paid = roundTo(pays.reduce((n, x) => n + Number(x.amount), 0), currencyDecimals(r.currency))
  return json({
    ...invoiceOut(r, paid),
    items: items.map((i) => ({ description: i.description, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice), taxRate: Number(i.taxRate) })),
    payments: pays.map((x) => ({ id: x.id, amount: Number(x.amount), paidAt: x.paidAt, method: x.method, reference: x.reference })),
  })
}
const addPaymentH: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object({ amount: z.number().positive("Montant invalide"), paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide (AAAA-MM-JJ)").default(today()), method: z.enum(PAYMENT_METHODS).default("virement"), reference: optStr(100) }))
  try {
    await recordPayment(ctx.orgId, { invoiceId: params.id!, ...d })
  } catch (e) {
    const m = e instanceof Error ? e.message : "Erreur"
    throw fail(/introuvable/i.test(m) ? 404 : 422, /introuvable/i.test(m) ? "not_found" : "payment_refused", m)
  }
  return json({ ok: true }, 201)
}
const reminderH: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object({ to: z.string().trim().toLowerCase().email("Adresse invalide").nullish().transform((v) => v || null), message: optStr(1000), lang: z.enum(["fr", "en"]).default("fr") }))
  const [inv] = await db
    .select({ id: invoice.id, clientEmail: invoice.clientEmail, contactEmail: contact.email })
    .from(invoice)
    .leftJoin(contact, eq(contact.id, invoice.contactId))
    .where(and(eq(invoice.id, params.id!), eq(invoice.organizationId, ctx.orgId)))
    .limit(1)
  if (!inv) throw fail(404, "not_found", "Facture introuvable.")
  const to = d.to ?? inv.clientEmail ?? inv.contactEmail
  if (!to) throw fail(422, "no_recipient", "Aucune adresse e-mail connue pour ce client : précisez « to ».")
  try {
    await deliverInvoiceEmail(ctx.orgId, { id: params.id!, to, message: d.message, lang: d.lang, today: today() })
  } catch (e) {
    throw fail(422, "email_failed", e instanceof Error ? e.message : "Envoi impossible")
  }
  return json({ ok: true, to })
}

// ---------- Agent ----------
const agentProfileH: Handler = async (ctx) => {
  const [p] = await db.select().from(agentProfile).where(eq(agentProfile.organizationId, ctx.orgId)).limit(1)
  return json({
    sector: p?.sector ?? null,
    tone: p?.tone ?? null,
    languages: p?.languages ?? [],
    summary: p?.summary ?? null,
    summaryValidatedAt: iso(p?.summaryValidatedAt ?? null),
    offers: p?.offers ?? [],
    faq: p?.faq ?? [],
    answers: p?.answers ?? {},
  })
}

// ---------- Inbox ----------
const messageH: Handler = async (ctx) => {
  const d = await body(
    ctx,
    z.object({ channel: z.string().trim().max(30).default("Autre"), name: z.string().trim().max(200).optional(), phone: z.string().trim().max(40).optional(), email: z.string().trim().email("E-mail invalide").optional(), text: z.string().trim().min(1, "Texte requis").max(5000), subject: z.string().trim().max(200).optional() }),
  )
  try {
    return json(await receiveMessage(ctx.orgId, d), 201)
  } catch (e) {
    throw fail(422, "invalid_message", e instanceof Error ? e.message : "Message refusé")
  }
}
const listConversations: Handler = async (ctx) => {
  const p = paging(ctx.url)
  const s = ctx.url.searchParams
  const w = and(eq(conversation.organizationId, ctx.orgId), s.get("status") ? eq(conversation.status, s.get("status")!) : undefined, s.get("contactId") ? eq(conversation.contactId, s.get("contactId")!) : undefined)
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(conversation).where(w)
  const rows = await db.select().from(conversation).where(w).orderBy(desc(conversation.updatedAt)).limit(p.limit).offset(p.offset)
  return page(rows.map((c) => ({ id: c.id, subject: c.subject, channel: c.channel, status: c.status, priority: c.priority, contactId: c.contactId, updatedAt: iso(c.updatedAt) })), n, p)
}
const getConversationH: Handler = async (ctx, params) => {
  const [c] = await db.select().from(conversation).where(and(eq(conversation.id, params.id!), eq(conversation.organizationId, ctx.orgId))).limit(1)
  if (!c) throw fail(404, "not_found", "Conversation introuvable.")
  const msgs = await db.select().from(message).where(eq(message.conversationId, c.id)).orderBy(asc(message.createdAt))
  return json({
    id: c.id,
    subject: c.subject,
    channel: c.channel,
    status: c.status,
    priority: c.priority,
    contactId: c.contactId,
    messages: msgs.map((m) => ({ id: m.id, text: m.content, authorName: m.authorName, fromCustomer: m.fromCustomer, createdAt: iso(m.createdAt) })),
  })
}
const replyH: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object({ text: z.string().trim().min(1, "Texte requis").max(5000), authorName: z.string().trim().max(100).optional(), sendEmail: z.boolean().optional() }))
  const [c] = await db.select({ id: conversation.id, contactId: conversation.contactId, subject: conversation.subject }).from(conversation).where(and(eq(conversation.id, params.id!), eq(conversation.organizationId, ctx.orgId))).limit(1)
  if (!c) throw fail(404, "not_found", "Conversation introuvable.")
  const authorName = d.authorName || ctx.keyName
  let sentTo: string | null = null
  if (d.sendEmail) {
    const [ct] = c.contactId ? await db.select({ email: contact.email }).from(contact).where(eq(contact.id, c.contactId)).limit(1) : []
    if (!ct?.email) throw fail(422, "no_email", "Le contact de cette conversation n'a pas d'adresse e-mail.")
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, ctx.orgId)).limit(1)
    try {
      await sendConversationEmail(ctx.orgId, { to: ct.email, subject: c.subject, content: d.text, senderName: authorName, orgName: org?.name ?? "" })
    } catch (e) {
      throw fail(502, "email_failed", e instanceof Error ? e.message : "Envoi impossible.")
    }
    sentTo = ct.email
  }
  const id = newId()
  await db.transaction(async (tx) => {
    await tx.insert(message).values({ id, conversationId: c.id, content: d.text, authorId: null, authorName, delivery: sentTo ? "email" : null, sentTo })
    await tx.update(conversation).set({ updatedAt: new Date() }).where(eq(conversation.id, c.id))
  })
  return json({ id, sent: !!sentTo }, 201)
}

// ---------- notes et comptes rendus ----------
const noteOut = (n: typeof contactNote.$inferSelect) => ({ id: n.id, contactId: n.contactId, content: n.content, authorName: n.authorName, createdAt: iso(n.createdAt), updatedAt: iso(n.updatedAt) })

const listNotes: Handler = async (ctx, params) => {
  await assertContact(ctx.orgId, params.id, "id")
  const rows = await db.select().from(contactNote).where(and(eq(contactNote.contactId, params.id!), eq(contactNote.organizationId, ctx.orgId))).orderBy(desc(contactNote.createdAt))
  return json({ data: rows.map(noteOut) })
}

const addNote: Handler = async (ctx, params) => {
  const d = await body(ctx, z.object({ content: z.string().trim().min(1, "Texte requis").max(10_000), authorName: z.string().trim().max(100).optional() }))
  await assertContact(ctx.orgId, params.id, "id")
  const id = newId()
  await db.insert(contactNote).values({ id, organizationId: ctx.orgId, contactId: params.id!, content: d.content.replace(/�/g, "").trim() || d.content, authorName: d.authorName ?? ctx.keyName })
  await db.update(contact).set({ updatedAt: new Date() }).where(eq(contact.id, params.id!))
  const [n] = await db.select().from(contactNote).where(eq(contactNote.id, id)).limit(1)
  return json(noteOut(n!), 201)
}

const meH: Handler = async (ctx) => {
  const [org] = await db.select({ id: organization.id, name: organization.name, currency: organization.currency }).from(organization).where(eq(organization.id, ctx.orgId)).limit(1)
  return json({ version: "v1", organization: org, key: { name: ctx.keyName, scopes: ctx.scopes } })
}

// ---------- table de routage ----------
type Route = { method: string; pattern: string; scope: "read" | "write"; handler: Handler }
export const ROUTES: Route[] = [
  { method: "GET", pattern: "/me", scope: "read", handler: meH },
  { method: "GET", pattern: "/stages", scope: "read", handler: stagesH },
  { method: "GET", pattern: "/contacts", scope: "read", handler: listContacts },
  { method: "POST", pattern: "/contacts", scope: "write", handler: createContact },
  { method: "POST", pattern: "/contacts/bulk", scope: "write", handler: bulkContacts },
  { method: "GET", pattern: "/contacts/:id", scope: "read", handler: getContactH },
  { method: "PATCH", pattern: "/contacts/:id", scope: "write", handler: patchContact },
  { method: "DELETE", pattern: "/contacts/:id", scope: "write", handler: archiveContact },
  { method: "GET", pattern: "/contacts/:id/notes", scope: "read", handler: listNotes },
  { method: "POST", pattern: "/contacts/:id/notes", scope: "write", handler: addNote },
  { method: "GET", pattern: "/companies", scope: "read", handler: listCompanies },
  { method: "POST", pattern: "/companies", scope: "write", handler: createCompany },
  { method: "GET", pattern: "/companies/:id", scope: "read", handler: getCompanyH },
  { method: "PATCH", pattern: "/companies/:id", scope: "write", handler: patchCompany },
  { method: "DELETE", pattern: "/companies/:id", scope: "write", handler: archiveCompany },
  { method: "GET", pattern: "/deals", scope: "read", handler: listDeals },
  { method: "POST", pattern: "/deals", scope: "write", handler: createDeal },
  { method: "GET", pattern: "/deals/:id", scope: "read", handler: getDealH },
  { method: "PATCH", pattern: "/deals/:id", scope: "write", handler: patchDeal },
  { method: "DELETE", pattern: "/deals/:id", scope: "write", handler: archiveDeal },
  { method: "GET", pattern: "/activities", scope: "read", handler: listActivities },
  { method: "POST", pattern: "/activities", scope: "write", handler: createActivity },
  { method: "PATCH", pattern: "/activities/:id", scope: "write", handler: patchActivity },
  { method: "DELETE", pattern: "/activities/:id", scope: "write", handler: deleteActivity },
  { method: "GET", pattern: "/invoices", scope: "read", handler: listInvoices },
  { method: "GET", pattern: "/invoices/:id", scope: "read", handler: getInvoiceH },
  { method: "POST", pattern: "/invoices/:id/payments", scope: "write", handler: addPaymentH },
  { method: "POST", pattern: "/invoices/:id/reminder", scope: "write", handler: reminderH },
  { method: "POST", pattern: "/messages", scope: "write", handler: messageH },
  { method: "GET", pattern: "/agent/profile", scope: "read", handler: agentProfileH },
  { method: "GET", pattern: "/conversations", scope: "read", handler: listConversations },
  { method: "GET", pattern: "/conversations/:id", scope: "read", handler: getConversationH },
  { method: "POST", pattern: "/conversations/:id/messages", scope: "write", handler: replyH },
]

function match(method: string, path: string) {
  const segs = path.split("/").filter(Boolean)
  let pathExists = false
  for (const r of ROUTES) {
    const pat = r.pattern.split("/").filter(Boolean)
    if (pat.length !== segs.length) continue
    const params: Params = {}
    let okm = true
    for (let i = 0; i < pat.length; i++) {
      if (pat[i]!.startsWith(":")) params[pat[i]!.slice(1)] = decodeURIComponent(segs[i]!)
      else if (pat[i] !== segs[i]) {
        okm = false
        break
      }
    }
    if (!okm) continue
    pathExists = true
    if (r.method === method) return { route: r, params, pathExists }
  }
  return { route: null, params: {}, pathExists }
}

/** Point d'entrée de l'API : authentifie la clé, applique les droits et la limite de débit, journalise l'appel. */
export async function handleApi(request: Request, path: string): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  let key: { id: string; name: string; orgId: string; scopes: string[] } | null = null
  let status = 500
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")
    if (!m) throw fail(401, "unauthorized", "Clé d'API manquante : ajoutez l'en-tête « Authorization: Bearer fp_… ».")
    const [row] = await db.select().from(integrationApiKey).where(eq(integrationApiKey.keyHash, sha256(m[1]!))).limit(1)
    if (!row) throw fail(401, "unauthorized", "Clé d'API invalide ou supprimée.")
    key = { id: row.id, name: row.name, orgId: row.organizationId, scopes: row.scopes.split(",").filter(Boolean) }
    const retry = rateLimit(row.id)
    if (retry) throw Object.assign(fail(429, "rate_limited", `Trop de requêtes : réessayez dans ${retry} s.`), { retry })
    const { route, params, pathExists } = match(method, path)
    if (!route) throw pathExists ? fail(405, "method_not_allowed", "Méthode non autorisée pour cette adresse.") : fail(404, "not_found", "Adresse inconnue : consultez /api/v1/openapi.json.")
    if (!key.scopes.includes(route.scope) && !(route.scope === "read" && key.scopes.includes("write"))) throw fail(403, "forbidden", "Cette clé est en lecture seule : créez une clé « lecture et écriture » pour modifier des données.")
    void db.update(integrationApiKey).set({ lastUsedAt: new Date() }).where(eq(integrationApiKey.id, row.id)).catch(() => {})
    const [org] = await db
      .select({ currency: organization.currency, paidUntil: organization.paidUntil, suspendedAt: organization.suspendedAt, graceDays: organization.graceDays })
      .from(organization)
      .where(eq(organization.id, row.organizationId))
      .limit(1)
    if (org && subscriptionOf(org).state === "suspended") throw fail(403, "subscription_suspended", "Abonnement suspendu : contactez Flowproodz pour réactiver l'accès.")
    const res = await route.handler({ orgId: row.organizationId, keyId: row.id, keyName: row.name, scopes: key.scopes, url, request, currency: org?.currency ?? "TND" }, params)
    status = res.status
    return res
  } catch (e) {
    if (e instanceof ApiError) {
      status = e.status
      const retry = (e as ApiError & { retry?: number }).retry
      return json({ error: { code: e.code, message: e.message, ...(e.details !== undefined ? { details: e.details } : {}) } }, e.status, retry ? { "Retry-After": String(retry) } : {})
    }
    status = 500
    return json({ error: { code: "server_error", message: "Erreur interne. Réessayez ; si le problème continue, contactez le support." } }, 500)
  } finally {
    if (key) {
      void db
        .insert(apiRequestLog)
        .values({ id: newId(), organizationId: key.orgId, keyId: key.id, keyName: key.name, method, path: `/${path.replace(/^\//, "")}`.slice(0, 200), status })
        .then(() => (Math.random() < 0.02 ? db.delete(apiRequestLog).where(and(eq(apiRequestLog.organizationId, key!.orgId), lt(apiRequestLog.createdAt, new Date(Date.now() - 30 * 86_400_000)))) : undefined))
        .catch(() => {})
    }
  }
}

