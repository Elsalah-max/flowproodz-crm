import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, ilike, inArray, ne, or } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { company, contact, contactCampaign, contactDocument, invoice, invoicePayment, user } from "@/db/schema"
import { DOCUMENT_TYPES } from "@/lib/agent-profile"
import { authed } from "./session"
import { detectMime } from "./media-library-core"
import { idInput, likePattern, newId, optText } from "./util"
import { withCountry } from "./contacts"

// Module « Clients » : ce que l'espace sait de chaque client actif (coordonnées, chiffres, campagnes,
// documents), pour l'équipe et pour l'Agent. Les campagnes servent surtout à une agence (publicité),
// mais marchent pour tout projet ou service suivi auprès d'un client.

export const CLIENT_CAMPAIGN_STATUSES = ["planifiee", "en_cours", "terminee"] as const
export const MAX_CLIENT_DOCUMENTS = 30
export const MAX_CLIENT_DOCUMENT_BYTES = 5 * 1024 * 1024

export type ClientRow = {
  id: string
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
  country: string | null
  companyId: string | null
  companyName: string | null
  ownerId: string | null
  ownerName: string | null
  clientSince: string | null
  createdAt: Date
  billed: number
  paid: number
  campaigns: number
}

const listInput = z.object({ q: z.string().max(100).optional() }).optional()

export const listClients = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(listInput)
  .handler(async ({ data, context }): Promise<ClientRow[]> => {
    const orgId = context.session.organizationId
    const where = [eq(contact.organizationId, orgId), eq(contact.archived, false), eq(contact.status, "actif")]
    if (data?.q?.trim()) {
      const p = likePattern(data.q)
      where.push(or(ilike(contact.firstName, p), ilike(contact.lastName, p), ilike(contact.email, p), ilike(contact.phone, p), ilike(company.name, p))!)
    }
    const rows = await db
      .select({
        id: contact.id,
        firstName: contact.firstName,
        lastName: contact.lastName,
        email: contact.email,
        phone: contact.phone,
        country: contact.country,
        companyId: contact.companyId,
        companyName: company.name,
        ownerId: contact.ownerId,
        ownerName: user.name,
        clientSince: contact.clientSince,
        createdAt: contact.createdAt,
      })
      .from(contact)
      .leftJoin(company, eq(company.id, contact.companyId))
      .leftJoin(user, eq(user.id, contact.ownerId))
      .where(and(...where))
      .orderBy(desc(contact.updatedAt))
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const invoices = await db
      .select({ id: invoice.id, contactId: invoice.contactId, total: invoice.total })
      .from(invoice)
      .where(and(inArray(invoice.contactId, ids), ne(invoice.status, "draft"), ne(invoice.status, "void")))
    const payments = invoices.length
      ? await db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount }).from(invoicePayment).where(inArray(invoicePayment.invoiceId, invoices.map((i) => i.id)))
      : []
    const campaigns = await db.select({ contactId: contactCampaign.contactId }).from(contactCampaign).where(inArray(contactCampaign.contactId, ids))
    const contactOfInvoice = new Map(invoices.map((i) => [i.id, i.contactId]))
    const billedOf = (id: string) => invoices.filter((i) => i.contactId === id).reduce((n, i) => n + Number(i.total), 0)
    const paidOf = (id: string) => payments.filter((p) => contactOfInvoice.get(p.invoiceId) === id).reduce((n, p) => n + Number(p.amount), 0)
    const campaignsOf = (id: string) => campaigns.filter((c) => c.contactId === id).length
    return rows.map((r) => ({ ...withCountry(r), billed: billedOf(r.id), paid: paidOf(r.id), campaigns: campaignsOf(r.id) }))
  })

// ---------- campagnes / projets ----------

export const listContactCampaigns = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ contactId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    return db
      .select()
      .from(contactCampaign)
      .where(and(eq(contactCampaign.contactId, data.contactId), eq(contactCampaign.organizationId, context.session.organizationId)))
      .orderBy(desc(contactCampaign.startDate), desc(contactCampaign.createdAt))
  })

const campaignInput = z.object({
  id: z.string().min(1).optional(),
  contactId: z.string().min(1),
  name: z.string().trim().min(1, "Le nom est requis").max(150),
  platform: optText(60),
  budget: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v) => (v === null || v === undefined || v === "" ? null : String(v))),
  startDate: z.string().trim().max(10).nullish().transform((v) => v || null),
  endDate: z.string().trim().max(10).nullish().transform((v) => v || null),
  status: z.enum(CLIENT_CAMPAIGN_STATUSES).default("en_cours"),
  results: optText(2000),
  link: optText(300),
})

export const saveContactCampaign = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(campaignInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId))).limit(1)
    if (!c) throw new Error("Contact introuvable")
    const values = { name: data.name, platform: data.platform, budget: data.budget, startDate: data.startDate, endDate: data.endDate, status: data.status, results: data.results, link: data.link }
    if (data.id) {
      const updated = await db
        .update(contactCampaign)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(contactCampaign.id, data.id), eq(contactCampaign.organizationId, orgId)))
        .returning({ id: contactCampaign.id })
      if (updated.length === 0) throw new Error("Campagne introuvable")
      return { id: data.id }
    }
    const id = newId()
    await db.insert(contactCampaign).values({ id, organizationId: orgId, contactId: data.contactId, ...values })
    return { id }
  })

export const deleteContactCampaign = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const r = await db
      .delete(contactCampaign)
      .where(and(eq(contactCampaign.id, data.id), eq(contactCampaign.organizationId, context.session.organizationId)))
      .returning({ id: contactCampaign.id })
    if (r.length === 0) throw new Error("Campagne introuvable")
    return { ok: true }
  })

// ---------- documents ----------

const B64 = /^[A-Za-z0-9+/]*={0,2}$/

export const listContactDocuments = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ contactId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    return db
      .select({ id: contactDocument.id, name: contactDocument.name, mime: contactDocument.mime, size: contactDocument.size, createdAt: contactDocument.createdAt })
      .from(contactDocument)
      .where(and(eq(contactDocument.contactId, data.contactId), eq(contactDocument.organizationId, context.session.organizationId)))
      .orderBy(desc(contactDocument.createdAt))
  })

/** Document du client (contrat, cahier des charges, logo, rapport…) : PDF, image ou texte, 5 Mo au plus. */
export const uploadContactDocument = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ contactId: z.string().min(1), name: z.string().trim().min(1).max(200), mime: z.string().max(100), base64: z.string().max(Math.ceil((MAX_CLIENT_DOCUMENT_BYTES * 4) / 3) + 8) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId))).limit(1)
    if (!c) throw new Error("Contact introuvable")
    const mime = data.mime === "application/csv" ? "text/csv" : data.mime
    if (!DOCUMENT_TYPES[mime]) throw new Error("Format non pris en charge : envoyez un PDF, une image (PNG, JPG) ou un fichier texte. Pour Word ou Excel, enregistrez d'abord en PDF.")
    if (!B64.test(data.base64)) throw new Error("Fichier illisible")
    const buf = Buffer.from(data.base64, "base64")
    if (buf.length === 0) throw new Error("Le fichier est vide")
    if (buf.length > MAX_CLIENT_DOCUMENT_BYTES) throw new Error(`Fichier trop lourd : ${Math.round(MAX_CLIENT_DOCUMENT_BYTES / (1024 * 1024))} Mo au plus.`)
    if (mime.startsWith("text/")) {
      if (buf.includes(0)) throw new Error("Fichier texte invalide.")
    } else {
      const detected = detectMime(buf)
      if (!detected || detected !== mime) throw new Error("Le contenu du fichier ne correspond pas au format annoncé (PDF, PNG, JPEG ou WebP requis).")
    }
    const existing = await db.select({ id: contactDocument.id }).from(contactDocument).where(eq(contactDocument.contactId, data.contactId))
    if (existing.length >= MAX_CLIENT_DOCUMENTS) throw new Error(`${MAX_CLIENT_DOCUMENTS} documents au plus pour ce client : supprimez-en un d'abord.`)
    const textContent = mime.startsWith("text/") ? buf.toString("utf8").slice(0, 200_000) : null
    const id = newId()
    await db.insert(contactDocument).values({ id, organizationId: orgId, contactId: data.contactId, name: data.name, mime, size: buf.length, data: buf, textContent, createdBy: context.session.userId })
    return { id }
  })

export const deleteContactDocument = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const r = await db
      .delete(contactDocument)
      .where(and(eq(contactDocument.id, data.id), eq(contactDocument.organizationId, context.session.organizationId)))
      .returning({ id: contactDocument.id })
    if (r.length === 0) throw new Error("Document introuvable")
    return { ok: true }
  })

// ---------- responsable et date de début ----------

export const saveContactOwnership = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), ownerId: z.string().nullish().transform((v) => v || null), clientSince: z.string().trim().max(10).nullish().transform((v) => v || null) }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(contact)
      .set({ ownerId: data.ownerId, clientSince: data.clientSince, updatedAt: new Date() })
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, context.session.organizationId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true }
  })
