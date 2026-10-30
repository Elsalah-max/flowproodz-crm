import { createServerFn } from '@tanstack/react-start'
import { db } from '@/db'
import { deal, contact, company } from '@/db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { ensureOrg } from '@/lib/org'
import { z } from 'zod'

function generateId() {
  return 'd_' + Math.random().toString(36).substring(2, 11)
}

const STAGES = ['Prospect', 'Qualification', 'Proposition', 'Négociation', 'Gagnée', 'Perdue'] as const

const getDealsSchema = z.object({ search: z.string().optional(), stage: z.string().optional() }).optional()

const idSchema = z.object({ id: z.string().min(1) })

const createDealSchema = z.object({
  name: z.string().min(1, 'Le titre est requis'),
  amount: z.number().optional(),
  stage: z.enum(STAGES).optional(),
  probability: z.number().min(0).max(100).optional(),
  expectedCloseAt: z.string().optional(),
  contactId: z.string().nullable().optional(),
  companyId: z.string().nullable().optional(),
})

const updateDealSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  amount: z.number().optional(),
  stage: z.enum(STAGES).optional(),
  probability: z.number().min(0).max(100).optional(),
  expectedCloseAt: z.string().nullable().optional(),
  contactId: z.string().nullable().optional(),
  companyId: z.string().nullable().optional(),
})

const changeStageSchema = z.object({ id: z.string().min(1), stage: z.enum(STAGES) })

export type DealRow = {
  id: string
  name: string
  amount: string
  stage: string
  probability: number
  expectedCloseAt: Date | null
  contactId: string | null
  contactName: string
  companyId: string | null
  companyName: string
  archived: boolean
  createdAt: Date
  updatedAt: Date
}

export const getDeals = createServerFn({ method: 'GET' })
  .validator((d: unknown) => getDealsSchema.parse(d))
  .handler(async ({ data }): Promise<DealRow[]> => {
    try {
      const org = await ensureOrg()
      const { search, stage } = data || {}
      const conditions = [eq(deal.organizationId, org.id), eq(deal.archived, false)]
      if (stage && stage !== 'Tous') conditions.push(eq(deal.stage, stage))
      const rows = await db.select().from(deal).where(and(...conditions)).orderBy(desc(deal.createdAt))
      const contactIds = Array.from(new Set(rows.map((r) => r.contactId).filter(Boolean) as string[]))
      const companyIds = Array.from(new Set(rows.map((r) => r.companyId).filter(Boolean) as string[]))
      const contactMap = new Map<string, string>()
      const companyMap = new Map<string, string>()
      if (contactIds.length > 0) {
        const cs = await db.select().from(contact).where(eq(contact.organizationId, org.id))
        for (const c of cs) if (contactIds.includes(c.id)) contactMap.set(c.id, `${c.firstName} ${c.lastName}`.trim())
      }
      if (companyIds.length > 0) {
        const comps = await db.select().from(company).where(eq(company.organizationId, org.id))
        for (const c of comps) if (companyIds.includes(c.id)) companyMap.set(c.id, c.name)
      }
      let result = rows
      if (search && search.trim()) {
        const s = search.toLowerCase()
        result = rows.filter((r) => {
          const cn = r.contactId ? contactMap.get(r.contactId) || '' : ''
          const co = r.companyId ? companyMap.get(r.companyId) || '' : ''
          return r.name.toLowerCase().includes(s) || cn.toLowerCase().includes(s) || co.toLowerCase().includes(s)
        })
      }
      return result.map((r) => ({
        id: r.id,
        name: r.name,
        amount: r.amount,
        stage: r.stage,
        probability: r.probability,
        expectedCloseAt: r.expectedCloseAt,
        contactId: r.contactId,
        contactName: r.contactId ? contactMap.get(r.contactId) || '' : '',
        companyId: r.companyId,
        companyName: r.companyId ? companyMap.get(r.companyId) || '' : '',
        archived: r.archived,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }))
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur lors du chargement des opportunités'
      throw new Error(msg)
    }
  })

export const getDeal = createServerFn({ method: 'GET' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const [row] = await db.select().from(deal).where(and(eq(deal.id, data.id), eq(deal.organizationId, org.id))).limit(1)
      if (row.archived) throw new Error('Opportunité introuvable')
      let contactName = ''
      let companyName = ''
      if (row.contactId) {
        const [c] = await db.select().from(contact).where(eq(contact.id, row.contactId)).limit(1)
        contactName = `${c.firstName} ${c.lastName}`.trim()
      }
      if (row.companyId) {
        const [c] = await db.select().from(company).where(eq(company.id, row.companyId)).limit(1)
        companyName = c.name || ''
      }
      return {
        id: row.id,
        name: row.name,
        amount: row.amount,
        stage: row.stage,
        probability: row.probability,
        expectedCloseAt: row.expectedCloseAt,
        contactId: row.contactId,
        contactName,
        companyId: row.companyId,
        companyName,
        archived: row.archived,
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Opportunité introuvable'
      throw new Error(msg)
    }
  })

export const createDeal = createServerFn({ method: 'POST' })
  .validator((d: unknown) => createDealSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      if (data.contactId) {
        const contacts = await db.select().from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, org.id))).limit(1)
        if (contacts.length === 0) throw new Error('Contact invalide')
      }
      if (data.companyId) {
        const companies = await db.select().from(company).where(and(eq(company.id, data.companyId), eq(company.organizationId, org.id))).limit(1)
        if (companies.length === 0) throw new Error('Entreprise invalide')
      }
      const [row] = await db.insert(deal).values({
        id: generateId(),
        organizationId: org.id,
        name: data.name.trim(),
        amount: String(data.amount || 0),
        stage: data.stage || 'Prospect',
        probability: data.probability || 0,
        expectedCloseAt: data.expectedCloseAt ? new Date(data.expectedCloseAt) : null,
        contactId: data.contactId || null,
        companyId: data.companyId || null,
      }).returning()
      return { id: row.id, name: row.name, stage: row.stage }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la création de l'opportunité"
      throw new Error(msg)
    }
  })

export const updateDeal = createServerFn({ method: 'POST' })
  .validator((d: unknown) => updateDealSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updates: Record<string, unknown> = { updatedAt: new Date() }
      if (data.name !== undefined) updates.name = data.name.trim()
      if (data.amount !== undefined) updates.amount = String(data.amount)
      if (data.stage !== undefined) updates.stage = data.stage
      if (data.probability !== undefined) updates.probability = data.probability
      if (data.expectedCloseAt !== undefined) updates.expectedCloseAt = data.expectedCloseAt ? new Date(data.expectedCloseAt) : null
      if (data.contactId !== undefined) updates.contactId = data.contactId || null
      if (data.companyId !== undefined) updates.companyId = data.companyId || null
      const updated = await db.update(deal).set(updates).where(and(eq(deal.id, data.id), eq(deal.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Opportunité introuvable')
      return { id: updated[0].id, name: updated[0].name, stage: updated[0].stage }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la mise à jour de l'opportunité"
      throw new Error(msg)
    }
  })

export const changeDealStage = createServerFn({ method: 'POST' })
  .validator((d: unknown) => changeStageSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updated = await db.update(deal).set({ stage: data.stage, updatedAt: new Date() }).where(and(eq(deal.id, data.id), eq(deal.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Opportunité introuvable')
      return { id: updated[0].id, stage: updated[0].stage }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors du déplacement de l'opportunité"
      throw new Error(msg)
    }
  })

export const archiveDeal = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db.update(deal).set({ archived: true, updatedAt: new Date() }).where(and(eq(deal.id, data.id), eq(deal.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de l'archivage de l'opportunité"
      throw new Error(msg)
    }
  })
