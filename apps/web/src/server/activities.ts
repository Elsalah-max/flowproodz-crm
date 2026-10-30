import { createServerFn } from '@tanstack/react-start'
import { db } from '@/db'
import { activity, contact, company } from '@/db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { ensureOrg } from '@/lib/org'
import { z } from 'zod'

function generateId() {
  return 'a_' + Math.random().toString(36).substring(2, 11)
}

const getActivitiesSchema = z.object({ filter: z.string().optional() }).optional()

const idSchema = z.object({ id: z.string().min(1) })

const createActivitySchema = z.object({
  type: z.enum(['Tâche', 'Appel', 'Rendez-vous', 'Note']),
  title: z.string().min(1, 'Le titre est requis'),
  description: z.string().optional(),
  dueDate: z.string().optional(),
  contactId: z.string().nullable().optional(),
  companyId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
})

const updateActivitySchema = z.object({
  id: z.string().min(1),
  type: z.enum(['Tâche', 'Appel', 'Rendez-vous', 'Note']).optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  dueDate: z.string().nullable().optional(),
  done: z.boolean().optional(),
  contactId: z.string().nullable().optional(),
  companyId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
})

export type ActivityRow = {
  id: string
  type: string
  title: string
  description: string
  dueDate: Date | null
  done: boolean
  contactId: string | null
  contactName: string
  companyId: string | null
  companyName: string
  dealId: string | null
  createdAt: Date
  updatedAt: Date
}

export const getActivities = createServerFn({ method: 'GET' })
  .validator((d: unknown) => getActivitiesSchema.parse(d))
  .handler(async (): Promise<ActivityRow[]> => {
    try {
      const org = await ensureOrg()
      const rows = await db.select().from(activity).where(eq(activity.organizationId, org.id)).orderBy(desc(activity.createdAt))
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
      return rows.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        description: r.description || '',
        dueDate: r.dueDate,
        done: r.done,
        contactId: r.contactId,
        contactName: r.contactId ? contactMap.get(r.contactId) || '' : '',
        companyId: r.companyId,
        companyName: r.companyId ? companyMap.get(r.companyId) || '' : '',
        dealId: r.dealId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }))
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur lors du chargement des activités'
      throw new Error(msg)
    }
  })

export const createActivity = createServerFn({ method: 'POST' })
  .validator((d: unknown) => createActivitySchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const [row] = await db.insert(activity).values({
        id: generateId(),
        organizationId: org.id,
        type: data.type,
        title: data.title.trim(),
        description: data.description?.trim() || null,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        contactId: data.contactId || null,
        companyId: data.companyId || null,
        dealId: data.dealId || null,
      }).returning()
      return { id: row.id, title: row.title }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la création de l'activité"
      throw new Error(msg)
    }
  })

export const updateActivity = createServerFn({ method: 'POST' })
  .validator((d: unknown) => updateActivitySchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updates: Record<string, unknown> = { updatedAt: new Date() }
      if (data.type !== undefined) updates.type = data.type
      if (data.title !== undefined) updates.title = data.title.trim()
      if (data.description !== undefined) updates.description = data.description.trim() || null
      if (data.dueDate !== undefined) updates.dueDate = data.dueDate ? new Date(data.dueDate) : null
      if (data.done !== undefined) updates.done = data.done
      if (data.contactId !== undefined) updates.contactId = data.contactId || null
      if (data.companyId !== undefined) updates.companyId = data.companyId || null
      if (data.dealId !== undefined) updates.dealId = data.dealId || null
      const updated = await db.update(activity).set(updates).where(and(eq(activity.id, data.id), eq(activity.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Activité introuvable')
      return { id: updated[0].id, title: updated[0].title }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la mise à jour de l'activité"
      throw new Error(msg)
    }
  })

export const completeActivity = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updated = await db.update(activity).set({ done: true, updatedAt: new Date() }).where(and(eq(activity.id, data.id), eq(activity.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Activité introuvable')
      return { id: updated[0].id, done: updated[0].done }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la complétion de l'activité"
      throw new Error(msg)
    }
  })

export const reopenActivity = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updated = await db.update(activity).set({ done: false, updatedAt: new Date() }).where(and(eq(activity.id, data.id), eq(activity.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Activité introuvable')
      return { id: updated[0].id, done: updated[0].done }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la réouverture de l'activité"
      throw new Error(msg)
    }
  })

export const deleteActivity = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db.delete(activity).where(and(eq(activity.id, data.id), eq(activity.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la suppression de l'activité"
      throw new Error(msg)
    }
  })
