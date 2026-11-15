import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, ilike, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, company, contact, deal } from "@/db/schema"
import { CONTACT_SECTORS } from "@/lib/contact-sectors"
import { authed } from "./session"
import { idInput, likePattern, newId, optText } from "./util"

const COMPANY_ID = sql.raw('"company"."id"')

export type CompanyRow = {
  id: string
  name: string
  website: string | null
  email: string | null
  phone: string | null
  address: string | null
  sector: string | null
  contactCount: number
  dealCount: number
}

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ q: z.string().max(100).optional(), sector: z.string().max(40).optional() }).optional())
  .handler(async ({ data, context }): Promise<CompanyRow[]> => {
    const orgId = context.session.organizationId
    const where = [eq(company.organizationId, orgId), eq(company.archived, false)]
    if (data?.q?.trim()) {
      const p = likePattern(data.q)
      where.push(or(ilike(company.name, p), ilike(company.website, p), ilike(company.address, p), ilike(company.email, p))!)
    }
    if (data?.sector) where.push(eq(company.sector, data.sector))
    return db
      .select({
        id: company.id,
        name: company.name,
        website: company.website,
        email: company.email,
        phone: company.phone,
        address: company.address,
        sector: company.sector,
        contactCount: sql<number>`(select count(*)::int from contact c where c.company_id = ${COMPANY_ID} and c.archived = false)`,
        dealCount: sql<number>`(select count(*)::int from deal d where d.company_id = ${COMPANY_ID} and d.archived = false)`,
      })
      .from(company)
      .where(and(...where))
      .orderBy(desc(company.createdAt))
  })

export const getCompany = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [row] = await db
      .select()
      .from(company)
      .where(and(eq(company.id, data.id), eq(company.organizationId, orgId), eq(company.archived, false)))
      .limit(1)
    if (!row) throw new Error("Entreprise introuvable")
    const contacts = await db
      .select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone })
      .from(contact)
      .where(and(eq(contact.companyId, row.id), eq(contact.organizationId, orgId), eq(contact.archived, false)))
      .orderBy(contact.firstName)
    const deals = await db
      .select({ id: deal.id, name: deal.name, amount: deal.amount, stage: deal.stage })
      .from(deal)
      .where(and(eq(deal.companyId, row.id), eq(deal.organizationId, orgId), eq(deal.archived, false)))
      .orderBy(desc(deal.createdAt))
    const activities = await db
      .select({ id: activity.id, type: activity.type, title: activity.title, dueDate: activity.dueDate, done: activity.done })
      .from(activity)
      .where(and(eq(activity.companyId, row.id), eq(activity.organizationId, orgId)))
      .orderBy(desc(activity.createdAt))
    return {
      company: {
        id: row.id,
        name: row.name,
        website: row.website,
        email: row.email,
        phone: row.phone,
        address: row.address,
        sector: row.sector,
      },
      contacts,
      deals,
      activities,
    }
  })

const saveInput = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, "Le nom est requis").max(150),
  website: optText(200),
  email: z.string().trim().toLowerCase().email("E-mail invalide").nullish().or(z.literal("")).transform((v) => v || null),
  phone: optText(40),
  address: optText(300),
  sector: z
    .string()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || (CONTACT_SECTORS as readonly string[]).includes(v), "Secteur invalide"),
})

export const saveCompany = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const values = { name: data.name, website: data.website, email: data.email, phone: data.phone, address: data.address, sector: data.sector }
    if (data.id) {
      const updated = await db
        .update(company)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(company.id, data.id), eq(company.organizationId, orgId)))
        .returning({ id: company.id })
      if (updated.length === 0) throw new Error("Entreprise introuvable")
      return { id: data.id }
    }
    const id = newId()
    await db.insert(company).values({ id, organizationId: orgId, ...values })
    return { id }
  })

export const archiveCompany = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const updated = await db
      .update(company)
      .set({ archived: true, updatedAt: new Date() })
      .where(and(eq(company.id, data.id), eq(company.organizationId, orgId)))
      .returning({ id: company.id })
    if (updated.length === 0) throw new Error("Entreprise introuvable")
    await db
      .update(contact)
      .set({ companyId: null, updatedAt: new Date() })
      .where(and(eq(contact.companyId, data.id), eq(contact.organizationId, orgId)))
    return { ok: true }
  })

/** Rattache un contact à une entreprise, ou le détache si companyId est null. */
export const linkContact = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ contactId: z.string().min(1), companyId: z.string().min(1).nullable() }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    if (data.companyId) {
      const [c] = await db
        .select({ id: company.id })
        .from(company)
        .where(and(eq(company.id, data.companyId), eq(company.organizationId, orgId), eq(company.archived, false)))
        .limit(1)
      if (!c) throw new Error("Entreprise introuvable")
    }
    const updated = await db
      .update(contact)
      .set({ companyId: data.companyId, updatedAt: new Date() })
      .where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId)))
      .returning({ id: contact.id })
    if (updated.length === 0) throw new Error("Contact introuvable")
    return { ok: true }
  })
