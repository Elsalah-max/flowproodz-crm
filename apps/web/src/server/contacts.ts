import { createServerFn } from '@tanstack/react-start'
import { db } from '@/db'
import { contact, company } from '@/db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { ensureOrg } from '@/lib/org'
import { z } from 'zod'

function generateId() {
  return 'c_' + Math.random().toString(36).substring(2, 11)
}

const getContactsSchema = z
  .object({
    search: z.string().optional(),
    status: z.string().optional(),
    includeArchived: z.boolean().optional(),
  })
  .optional()

const idSchema = z.object({ id: z.string().min(1) })

const createContactSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  name: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  companyId: z.string().nullable().optional(),
  status: z.enum(['prospect', 'actif', 'inactif']).optional(),
  tags: z.string().nullable().optional(),
})

const updateContactSchema = z.object({
  id: z.string().min(1),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  name: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  companyId: z.string().nullable().optional(),
  status: z.enum(['prospect', 'actif', 'inactif']).optional(),
  tags: z.string().nullable().optional(),
})

export type ContactRow = {
  id: string
  firstName: string
  lastName: string
  name: string
  companyId: string | null
  company: string
  email: string
  phone: string
  status: string
  tags: string | null
  archived: boolean
  createdAt: Date
  updatedAt: Date
}

export type ContactDetail = {
  id: string
  firstName: string
  lastName: string
  name: string
  companyId: string | null
  company: string
  email: string
  phone: string
  status: string
  tags: string | null
  archived: boolean
}

export const getContacts = createServerFn({ method: 'GET' })
  .validator((d: unknown) => getContactsSchema.parse(d))
  .handler(async ({ data }): Promise<ContactRow[]> => {
    try {
      const org = await ensureOrg()
      const { search, status, includeArchived } = data || {}
      const conditions = [eq(contact.organizationId, org.id)]
      if (!includeArchived) {
        conditions.push(eq(contact.archived, false))
      }
      if (status && status !== 'Tous' && status !== 'all') {
        const map: Record<string, 'prospect' | 'actif' | 'inactif' | undefined> = {
          Prospects: 'prospect',
          Actifs: 'actif',
          Inactifs: 'inactif',
        }
        const mapped = map[status]
        if (mapped) {
          conditions.push(eq(contact.status, mapped))
        }
      }
      const rows = await db
        .select()
        .from(contact)
        .where(and(...conditions))
        .orderBy(desc(contact.createdAt))

      const companyIds = Array.from(new Set(rows.map((r) => r.companyId).filter(Boolean) as string[]))
      const companyMap = new Map<string, string>()
      if (companyIds.length > 0) {
        const comps = await db.select().from(company).where(and(eq(company.organizationId, org.id)))
        for (const c of comps) {
          if (companyIds.includes(c.id)) {
            companyMap.set(c.id, c.name)
          }
        }
      }

      let result = rows
      if (search && search.trim()) {
        const s = search.toLowerCase()
        result = rows.filter((r) => {
          const full = `${r.firstName} ${r.lastName}`.toLowerCase()
          const comp = r.companyId ? (companyMap.get(r.companyId) || '').toLowerCase() : ''
          return (
            full.includes(s) ||
            (r.email || '').toLowerCase().includes(s) ||
            (r.phone || '').toLowerCase().includes(s) ||
            comp.includes(s)
          )
        })
      }

      return result.map((r) => ({
        id: r.id,
        firstName: r.firstName,
        lastName: r.lastName,
        name: (r.firstName + ' ' + r.lastName).trim(),
        companyId: r.companyId,
        company: r.companyId ? companyMap.get(r.companyId) || '' : '',
        email: r.email || '',
        phone: r.phone || '',
        status: r.status || 'prospect',
        tags: r.tags,
        archived: r.archived,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }))
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur lors du chargement des contacts'
      throw new Error(msg)
    }
  })

export const getContact = createServerFn({ method: 'GET' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }): Promise<ContactDetail> => {
    try {
      const org = await ensureOrg()
      const [row] = await db
        .select()
        .from(contact)
        .where(and(eq(contact.id, data.id), eq(contact.organizationId, org.id)))
        .limit(1)
      if (row.archived) throw new Error('Contact introuvable')
      let companyName = ''
      if (row.companyId) {
        const [c] = await db.select().from(company).where(and(eq(company.id, row.companyId), eq(company.organizationId, org.id))).limit(1)
        companyName = c.name || ''
      }
      return {
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        name: (row.firstName + ' ' + row.lastName).trim(),
        companyId: row.companyId,
        company: companyName,
        email: row.email || '',
        phone: row.phone || '',
        status: row.status || 'prospect',
        tags: row.tags,
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Contact introuvable'
      throw new Error(msg)
    }
  })

export const createContact = createServerFn({ method: 'POST' })
  .validator((d: unknown) => createContactSchema.parse(d))
  .handler(async ({ data }): Promise<ContactDetail> => {
    try {
      const org = await ensureOrg()
      const firstName = (data.firstName || data.name?.split(/\s+/)[0] || '').trim()
      const lastName = (data.lastName || (data.name?.split(/\s+/).slice(1).join(' ') || '')).trim()
      if (!firstName && !lastName) throw new Error('Le prénom ou le nom est requis')
      if (data.companyId) {
        const companies = await db
          .select()
          .from(company)
          .where(and(eq(company.id, data.companyId), eq(company.organizationId, org.id)))
          .limit(1)
        if (companies.length === 0) throw new Error("L'entreprise associée est invalide")
      }
      const email = data.email?.trim() ? data.email.trim().toLowerCase() : null
      const [row] = await db
        .insert(contact)
        .values({
          id: generateId(),
          organizationId: org.id,
          firstName,
          lastName,
          email,
          phone: data.phone?.trim() || null,
          companyId: data.companyId || null,
          status: data.status || 'prospect',
          tags: data.tags || null,
        })
        .returning()
      let companyName = ''
      if (row.companyId) {
        const [c] = await db.select().from(company).where(eq(company.id, row.companyId)).limit(1)
        companyName = c.name || ''
      }
      return {
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        name: (row.firstName + ' ' + row.lastName).trim(),
        companyId: row.companyId,
        company: companyName,
        email: row.email || '',
        phone: row.phone || '',
        status: row.status,
        tags: row.tags,
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la création du contact"
      throw new Error(msg)
    }
  })

export const addContact = createServerFn({ method: 'POST' })
  .validator((d: unknown) => d)
  .handler(async ({ data }: { data: unknown }) => {
    return createContact({ data })
  })

export const updateContact = createServerFn({ method: 'POST' })
  .validator((d: unknown) => updateContactSchema.parse(d))
  .handler(async ({ data }): Promise<ContactDetail> => {
    try {
      const org = await ensureOrg()
      const updates: Record<string, unknown> = { updatedAt: new Date() }
      if (data.firstName !== undefined || data.lastName !== undefined || data.name !== undefined) {
        const firstName = (data.firstName ?? (data.name?.split(/\s+/)[0] || '')).trim()
        const lastName = (data.lastName ?? (data.name?.split(/\s+/).slice(1).join(' ') || '')).trim()
        if (data.firstName !== undefined || data.name !== undefined) updates.firstName = firstName
        if (data.lastName !== undefined || data.name !== undefined) updates.lastName = lastName
      }
      if (data.email !== undefined) updates.email = data.email.trim() ? data.email.trim().toLowerCase() : null
      if (data.phone !== undefined) updates.phone = data.phone.trim() || null
      if (data.companyId !== undefined) {
        if (data.companyId) {
          const companies = await db
            .select()
            .from(company)
            .where(and(eq(company.id, data.companyId), eq(company.organizationId, org.id)))
            .limit(1)
          if (companies.length === 0) throw new Error("L'entreprise associée est invalide")
        }
        updates.companyId = data.companyId || null
      }
      if (data.status !== undefined) updates.status = data.status
      if (data.tags !== undefined) updates.tags = data.tags
      const updated = await db
        .update(contact)
        .set(updates)
        .where(and(eq(contact.id, data.id), eq(contact.organizationId, org.id)))
        .returning()
      if (updated.length === 0) throw new Error('Contact introuvable')
      const row = updated[0]
      let companyName = ''
      if (row.companyId) {
        const companies = await db.select().from(company).where(eq(company.id, row.companyId)).limit(1)
        if (companies.length > 0) companyName = companies[0].name || ''
      }
      return {
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        name: (row.firstName + ' ' + row.lastName).trim(),
        companyId: row.companyId,
        company: companyName,
        email: row.email || '',
        phone: row.phone || '',
        status: row.status,
        tags: row.tags,
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la mise à jour du contact"
      throw new Error(msg)
    }
  })

export const archiveContact = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db
        .update(contact)
        .set({ archived: true, updatedAt: new Date() })
        .where(and(eq(contact.id, data.id), eq(contact.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de l'archivage du contact"
      throw new Error(msg)
    }
  })

export const deleteContact = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db
        .update(contact)
        .set({ archived: true, updatedAt: new Date() })
        .where(and(eq(contact.id, data.id), eq(contact.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la suppression du contact"
      throw new Error(msg)
    }
  })

export const restoreContact = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db
        .update(contact)
        .set({ archived: false, updatedAt: new Date() })
        .where(and(eq(contact.id, data.id), eq(contact.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la restauration du contact"
      throw new Error(msg)
    }
  })
