import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, ilike, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, company, contact, contactNote, conversation, deal } from "@/db/schema"
import { authed } from "./session"
import { emitEvent } from "./webhooks"
import { onNewLead } from "./automations-core"
import { normalizeUrl } from "@/lib/marketing"
import { countryFromPhone, isCountryCode } from "@/lib/countries"
import { CONTACT_SECTORS } from "@/lib/contact-sectors"
import { auditS } from "./audit"
import { duplicateIds } from "./contact-match"
import { idInput, likePattern, newId, optText } from "./util"

export const CONTACT_STATUSES = ["prospect", "actif", "inactif"] as const

export type ContactRow = {
  id: string
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
  country: string | null
  source: string | null
  campaign: string | null
  status: string
  sector: string | null
  tags: string | null
  ownerName: string | null
  companyId: string | null
  companyName: string | null
  createdAt: Date
}

const listInput = z
  .object({ q: z.string().max(100).optional(), status: z.enum(CONTACT_STATUSES).optional(), sector: z.string().max(40).optional() })
  .optional()

export const listContacts = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(listInput)
  .handler(async ({ data, context }): Promise<ContactRow[]> => {
    const orgId = context.session.organizationId
    const where = [eq(contact.organizationId, orgId), eq(contact.archived, false)]
    if (data?.status) where.push(eq(contact.status, data.status))
    if (data?.sector) where.push(eq(contact.sector, data.sector))
    if (data?.q?.trim()) {
      const p = likePattern(data.q)
      where.push(
        or(
          ilike(contact.firstName, p),
          ilike(contact.lastName, p),
          ilike(contact.email, p),
          ilike(contact.phone, p),
          ilike(company.name, p),
        )!,
      )
    }
    const rows = await db
      .select({
        id: contact.id,
        firstName: contact.firstName,
        lastName: contact.lastName,
        email: contact.email,
        phone: contact.phone,
        country: contact.country,
        source: contact.source,
        campaign: contact.campaign,
        status: contact.status,
        sector: contact.sector,
        tags: contact.tags,
        ownerName: sql<string | null>`(select u.name from "user" u where u.id = ${contact.ownerId})`,
        companyId: contact.companyId,
        companyName: company.name,
        createdAt: contact.createdAt,
      })
      .from(contact)
      .leftJoin(company, eq(company.id, contact.companyId))
      .where(and(...where))
      .orderBy(desc(contact.createdAt))
    return rows.map(withCountry)
  })

/** Pays enregistré, sinon celui de l'indicatif du téléphone. */
export const withCountry = <T extends { country: string | null; phone: string | null }>(c: T): T => ({
  ...c,
  country: c.country ?? countryFromPhone(c.phone),
})

export const getContact = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [row] = await db
      .select({
        id: contact.id,
        firstName: contact.firstName,
        lastName: contact.lastName,
        email: contact.email,
        phone: contact.phone,
        country: contact.country,
        status: contact.status,
        sector: contact.sector,
        tags: contact.tags,
        source: contact.source,
        campaign: contact.campaign,
        website: contact.website,
        linkedin: contact.linkedin,
        facebook: contact.facebook,
        instagram: contact.instagram,
        twitter: contact.twitter,
        tiktok: contact.tiktok,
        customFields: contact.customFields,
        companyId: contact.companyId,
        companyName: company.name,
        ownerId: contact.ownerId,
        clientSince: contact.clientSince,
        agentDisabled: contact.agentDisabled,
        createdAt: contact.createdAt,
      })
      .from(contact)
      .leftJoin(company, eq(company.id, contact.companyId))
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, orgId), eq(contact.archived, false)))
      .limit(1)
    if (!row) throw new Error("Contact introuvable")
    const deals = await db
      .select({ id: deal.id, name: deal.name, amount: deal.amount, stage: deal.stage })
      .from(deal)
      .where(and(eq(deal.contactId, row.id), eq(deal.organizationId, orgId), eq(deal.archived, false)))
      .orderBy(desc(deal.createdAt))
    const activities = await db
      .select({ id: activity.id, type: activity.type, title: activity.title, dueDate: activity.dueDate, done: activity.done })
      .from(activity)
      .where(and(eq(activity.contactId, row.id), eq(activity.organizationId, orgId)))
      .orderBy(desc(activity.createdAt))
    const conversations = await db
      .select({ id: conversation.id, channel: conversation.channel, subject: conversation.subject, status: conversation.status, updatedAt: conversation.updatedAt })
      .from(conversation)
      .where(and(eq(conversation.contactId, row.id), eq(conversation.organizationId, orgId)))
      .orderBy(desc(conversation.updatedAt))
      .limit(20)
    const notes = await db
      .select({ id: contactNote.id, content: contactNote.content, authorName: contactNote.authorName, createdAt: contactNote.createdAt, updatedAt: contactNote.updatedAt })
      .from(contactNote)
      .where(and(eq(contactNote.contactId, row.id), eq(contactNote.organizationId, orgId)))
      .orderBy(desc(contactNote.createdAt))
    return { contact: withCountry(row), deals, activities, conversations, notes }
  })

const saveInput = z.object({
  id: z.string().min(1).optional(),
  firstName: z.string().trim().min(1, "Le prénom est requis").max(100),
  lastName: z.string().trim().max(100).default(""),
  email: z.string().trim().toLowerCase().email("E-mail invalide").nullish().or(z.literal("")).transform((v) => v || null),
  phone: optText(40),
  // Absent : inchangé en modification ; vide : deviné depuis le téléphone.
  country: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === "" || isCountryCode(v), "Pays invalide")
    .optional(),
  companyId: z.string().nullish().transform((v) => v || null),
  status: z.enum(CONTACT_STATUSES).default("prospect"),
  sector: z
    .string()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || (CONTACT_SECTORS as readonly string[]).includes(v), "Secteur invalide"),
  tags: optText(200),
})

export const saveContact = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    if (data.companyId) {
      const [c] = await db
        .select({ id: company.id })
        .from(company)
        .where(and(eq(company.id, data.companyId), eq(company.organizationId, orgId), eq(company.archived, false)))
        .limit(1)
      if (!c) throw new Error("Entreprise invalide")
    }
    // Même règle que l'API : un 2e contact avec le même e-mail ou le même numéro (8 derniers chiffres) est refusé,
    // sinon les messages WhatsApp de ce numéro ne sont plus rattachés à personne (« À rapprocher »).
    // En modification, on ne contrôle que si l'e-mail ou le téléphone change (les doublons anciens restent modifiables).
    const [cur] = data.id ? await db.select({ email: contact.email, phone: contact.phone }).from(contact).where(and(eq(contact.id, data.id), eq(contact.organizationId, orgId))).limit(1) : []
    const keysChanged = !data.id || (data.email ?? null) !== (cur?.email ?? null) || (data.phone ?? null) !== (cur?.phone ?? null)
    if (keysChanged && (data.email || data.phone)) {
      const [dupId] = await duplicateIds(orgId, { email: data.email ?? null, phone: data.phone ?? null }, data.id)
      if (dupId) {
        const [d] = await db.select({ firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(eq(contact.id, dupId)).limit(1)
        throw new Error(`Un contact avec cet e-mail ou ce téléphone existe déjà : « ${`${d?.firstName ?? ""} ${d?.lastName ?? ""}`.trim()} ». Ouvrez sa fiche plutôt que d'en créer une deuxième.`)
      }
    }
    const values = {
      firstName: data.firstName,
      lastName: data.lastName,
      email: data.email,
      phone: data.phone,
      country: data.country === undefined && data.id ? undefined : data.country || countryFromPhone(data.phone),
      companyId: data.companyId,
      status: data.status,
      sector: data.sector,
      tags: data.tags,
    }
    if (data.id) {
      const updated = await db
        .update(contact)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(contact.id, data.id), eq(contact.organizationId, orgId)))
        .returning({ id: contact.id })
      if (updated.length === 0) throw new Error("Contact introuvable")
      return { id: data.id }
    }
    const id = newId()
    await db.insert(contact).values({ id, organizationId: orgId, ...values, origin: "manual" })
    emitEvent(orgId, "contact.created", { id, firstName: data.firstName, lastName: data.lastName, email: data.email })
    if (values.status === "prospect") await onNewLead(orgId, id, "manual")
    return { id }
  })

export const archiveContact = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(contact)
      .set({ archived: true, updatedAt: new Date() })
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, context.session.organizationId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "contacts.archived", "Contact archivé")
    return { ok: true }
  })

export const setContactStatus = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), status: z.enum(CONTACT_STATUSES) }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(contact)
      .set({ status: data.status, updatedAt: new Date() })
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, context.session.organizationId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true }
  })

export const setContactSector = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), sector: z.string().nullable().refine((v) => v === null || (CONTACT_SECTORS as readonly string[]).includes(v), "Secteur invalide") }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(contact)
      .set({ sector: data.sector, updatedAt: new Date() })
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, context.session.organizationId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true }
  })

const linkField = z
  .string()
  .trim()
  .max(300)
  .transform((v, ctx) => {
    if (!v) return null
    try {
      return normalizeUrl(v)
    } catch {
      ctx.addIssue({ code: "custom", message: "Adresse invalide (exemple : https://linkedin.com/in/nom)" })
      return z.NEVER
    }
  })

const marketingInput = z.object({
  id: z.string().min(1),
  source: optText(60),
  campaign: optText(100),
  website: linkField,
  linkedin: linkField,
  facebook: linkField,
  instagram: linkField,
  twitter: linkField,
  tiktok: linkField,
})

export const saveContactMarketing = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(marketingInput)
  .handler(async ({ data, context }) => {
    const { id, ...values } = data
    const updated = await db
      .update(contact)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(contact.id, id), eq(contact.organizationId, context.session.organizationId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true }
  })

// ---------- informations libres ----------
/** Clés et valeurs nettoyées : 30 champs maximum, vides retirés. */
export const customFieldsSchema = z
  .record(z.string().trim().min(1).max(60), z.string().trim().max(1000))
  .transform((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== "")))
  .refine((r) => Object.keys(r).length <= 30, "30 informations maximum")

export const saveContactFields = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), fields: customFieldsSchema }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(contact)
      .set({ customFields: Object.keys(data.fields).length ? data.fields : null, updatedAt: new Date() })
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, context.session.organizationId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true }
  })

// ---------- notes et comptes rendus ----------
const noteText = z.string().trim().min(1, "La note est vide").max(10_000)

export const addContactNote = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ contactId: z.string().min(1), content: noteText }))
  .handler(async ({ data, context }) => {
    const { organizationId, userId, name } = context.session
    const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, organizationId))).limit(1)
    if (!c) throw new Error("Contact introuvable")
    const id = newId()
    await db.insert(contactNote).values({ id, organizationId, contactId: c.id, content: data.content, authorId: userId, authorName: name })
    await db.update(contact).set({ updatedAt: new Date() }).where(eq(contact.id, c.id))
    return { id }
  })

export const updateContactNote = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), content: noteText }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(contactNote)
      .set({ content: data.content, updatedAt: new Date() })
      .where(and(eq(contactNote.id, data.id), eq(contactNote.organizationId, context.session.organizationId)))
      .returning({ id: contactNote.id })
    if (updated.length === 0) throw new Error("Note introuvable")
    return { ok: true }
  })

export const deleteContactNote = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const r = await db
      .delete(contactNote)
      .where(and(eq(contactNote.id, data.id), eq(contactNote.organizationId, context.session.organizationId)))
      .returning({ id: contactNote.id })
    if (r.length === 0) throw new Error("Note introuvable")
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "contacts.note_deleted", "Note d'un contact supprimée")
    return { ok: true }
  })

/** Active ou désactive les réponses automatiques de l'Agent pour un contact précis (le résumé CRM reste actif). */
export const setContactAgentDisabled = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), disabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const updated = await db
      .update(contact)
      .set({ agentDisabled: data.disabled, updatedAt: new Date() })
      .where(and(eq(contact.id, data.id), eq(contact.organizationId, orgId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true, agentDisabled: data.disabled }
  })
