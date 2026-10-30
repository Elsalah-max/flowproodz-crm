import { createServerFn } from '@tanstack/react-start'
import { db } from '@/db'
import { company, contact } from '@/db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { ensureOrg } from '@/lib/org'
import { z } from 'zod'

function generateId() {
  return 'co_' + Math.random().toString(36).substring(2, 11)
}

const getCompaniesSchema = z.object({ search: z.string().optional() }).optional()

const idSchema = z.object({ id: z.string().min(1) })

const createCompanySchema = z.object({
  name: z.string().min(1, 'Le nom est requis'),
  website: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
})

const updateCompanySchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  website: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
})

const linkSchema = z.object({ companyId: z.string().min(1), contactId: z.string().min(1) })

export type CompanyRow = {
  id: string
  name: string
  website: string
  email: string
  phone: string
  address: string
  archived: boolean
  createdAt: Date
  updatedAt: Date
}

export type CompanyDetail = {
  id: string
  name: string
  website: string
  email: string
  phone: string
  address: string
  archived: boolean
}

export const getCompanies = createServerFn({ method: 'GET' })
  .validator((d: unknown) => getCompaniesSchema.parse(d))
  .handler(async ({ data }): Promise<CompanyRow[]> => {
    try {
      const org = await ensureOrg()
      const { search } = data || {}
      const conditions = [eq(company.organizationId, org.id), eq(company.archived, false)]
      const rows = await db
        .select()
        .from(company)
        .where(and(...conditions))
        .orderBy(desc(company.createdAt))
      let result = rows
      if (search && search.trim()) {
        const s = search.toLowerCase()
        result = rows.filter((r) =>
          r.name.toLowerCase().includes(s) ||
          (r.website || '').toLowerCase().includes(s) ||
          (r.address || '').toLowerCase().includes(s) ||
          (r.email || '').toLowerCase().includes(s)
        )
      }
      return result.map((r) => ({
        id: r.id,
        name: r.name,
        website: r.website || '',
        email: r.email || '',
        phone: r.phone || '',
        address: r.address || '',
        archived: r.archived,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }))
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur lors du chargement des entreprises'
      throw new Error(msg)
    }
  })

export const getCompany = createServerFn({ method: 'GET' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }): Promise<CompanyDetail> => {
    try {
      const org = await ensureOrg()
      const [row] = await db
        .select()
        .from(company)
        .where(and(eq(company.id, data.id), eq(company.organizationId, org.id)))
        .limit(1)
      if (row.archived) throw new Error('Entreprise introuvable')
      return {
        id: row.id,
        name: row.name,
        website: row.website || '',
        email: row.email || '',
        phone: row.phone || '',
        address: row.address || '',
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Entreprise introuvable'
      throw new Error(msg)
    }
  })

export const createCompany = createServerFn({ method: 'POST' })
  .validator((d: unknown) => createCompanySchema.parse(d))
  .handler(async ({ data }): Promise<CompanyDetail> => {
    try {
      const org = await ensureOrg()
      const [row] = await db
        .insert(company)
        .values({
          id: generateId(),
          organizationId: org.id,
          name: data.name.trim(),
          website: data.website?.trim() || null,
          email: data.email?.trim() ? data.email.trim().toLowerCase() : null,
          phone: data.phone?.trim() || null,
          address: data.address?.trim() || null,
        })
        .returning()
      return {
        id: row.id,
        name: row.name,
        website: row.website || '',
        email: row.email || '',
        phone: row.phone || '',
        address: row.address || '',
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la création de l'entreprise"
      throw new Error(msg)
    }
  })

export const updateCompany = createServerFn({ method: 'POST' })
  .validator((d: unknown) => updateCompanySchema.parse(d))
  .handler(async ({ data }): Promise<CompanyDetail> => {
    try {
      const org = await ensureOrg()
      const updates: Record<string, unknown> = { updatedAt: new Date() }
      if (data.name !== undefined) updates.name = data.name.trim()
      if (data.website !== undefined) updates.website = data.website.trim() || null
      if (data.email !== undefined) updates.email = data.email.trim() ? data.email.trim().toLowerCase() : null
      if (data.phone !== undefined) updates.phone = data.phone.trim() || null
      if (data.address !== undefined) updates.address = data.address.trim() || null
      const updated = await db
        .update(company)
        .set(updates)
        .where(and(eq(company.id, data.id), eq(company.organizationId, org.id)))
        .returning()
      if (updated.length === 0) throw new Error('Entreprise introuvable')
      const row = updated[0]
      return {
        id: row.id,
        name: row.name,
        website: row.website || '',
        email: row.email || '',
        phone: row.phone || '',
        address: row.address || '',
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la mise à jour de l'entreprise"
      throw new Error(msg)
    }
  })

export const archiveCompany = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db
        .update(company)
        .set({ archived: true, updatedAt: new Date() })
        .where(and(eq(company.id, data.id), eq(company.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de l'archivage de l'entreprise"
      throw new Error(msg)
    }
  })

export const linkContactToCompany = createServerFn({ method: 'POST' })
  .validator((d: unknown) => linkSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const companies = await db.select().from(company).where(and(eq(company.id, data.companyId), eq(company.organizationId, org.id))).limit(1)
      if (companies.length === 0) throw new Error('Entreprise introuvable')
      const contacts = await db.select().from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, org.id))).limit(1)
      if (contacts.length === 0) throw new Error('Contact introuvable')
      await db.update(contact).set({ companyId: data.companyId, updatedAt: new Date() }).where(eq(contact.id, data.contactId))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors du rattachement"
      throw new Error(msg)
    }
  })

export const unlinkContactFromCompany = createServerFn({ method: 'POST' })
  .validator((d: unknown) => linkSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db.update(contact).set({ companyId: null, updatedAt: new Date() }).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors du détachement"
      throw new Error(msg)
    }
  })
