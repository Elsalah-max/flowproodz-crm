import { createServerFn } from '@tanstack/react-start'
import { db } from '@/db'
import { conversation, message, contact } from '@/db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { ensureOrg } from '@/lib/org'
import { z } from 'zod'

function generateId(prefix: string) {
  return prefix + '_' + Math.random().toString(36).substring(2, 11)
}

const getConversationsSchema = z.object({}).optional()

const idSchema = z.object({ id: z.string().min(1) })

const createConversationSchema = z.object({
  subject: z.string().min(1, 'Le sujet est requis'),
  channel: z.string().optional(),
  priority: z.string().optional(),
  contactId: z.string().nullable().optional(),
})

const sendMessageSchema = z.object({
  conversationId: z.string().min(1),
  content: z.string().min(1, 'Le message est requis'),
  sender: z.string().optional(),
})

const updateConversationSchema = z.object({
  id: z.string().min(1),
  status: z.string().optional(),
  priority: z.string().optional(),
  assignedTo: z.string().nullable().optional(),
})

export type MessageRow = {
  id: string
  conversationId: string
  content: string
  sender: string
  createdAt: Date
}

export type ConversationRow = {
  id: string
  subject: string
  channel: string
  status: string
  priority: string
  assignedTo: string | null
  contactId: string | null
  contactName: string
  createdAt: Date
  updatedAt: Date
  messages: MessageRow[]
}

export const getConversations = createServerFn({ method: 'GET' })
  .validator((d: unknown) => getConversationsSchema.parse(d))
  .handler(async (): Promise<ConversationRow[]> => {
    try {
      const org = await ensureOrg()
      const convs = await db.select().from(conversation).where(and(eq(conversation.organizationId, org.id), eq(conversation.archived, false))).orderBy(desc(conversation.updatedAt))
      const contactIds = Array.from(new Set(convs.map((c) => c.contactId).filter(Boolean) as string[]))
      const contactMap = new Map<string, string>()
      if (contactIds.length > 0) {
        const cs = await db.select().from(contact).where(eq(contact.organizationId, org.id))
        for (const c of cs) if (contactIds.includes(c.id)) contactMap.set(c.id, `${c.firstName} ${c.lastName}`.trim())
      }
      const result: ConversationRow[] = []
      for (const conv of convs) {
        const msgs = await db.select().from(message).where(eq(message.conversationId, conv.id)).orderBy(message.createdAt)
        result.push({
          id: conv.id,
          subject: conv.subject,
          channel: conv.channel,
          status: conv.status,
          priority: conv.priority,
          assignedTo: conv.assignedTo,
          contactId: conv.contactId,
          contactName: conv.contactId ? contactMap.get(conv.contactId) || '' : '',
          createdAt: conv.createdAt,
          updatedAt: conv.updatedAt,
          messages: msgs.map((m) => ({
            id: m.id,
            conversationId: m.conversationId,
            content: m.content,
            sender: m.sender,
            createdAt: m.createdAt,
          })),
        })
      }
      return result
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur lors du chargement des conversations'
      throw new Error(msg)
    }
  })

export const createConversation = createServerFn({ method: 'POST' })
  .validator((d: unknown) => createConversationSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const [row] = await db.insert(conversation).values({
        id: generateId('conv'),
        organizationId: org.id,
        subject: data.subject.trim(),
        channel: data.channel || 'WhatsApp',
        priority: data.priority || 'normal',
        contactId: data.contactId || null,
      }).returning()
      return { id: row.id, subject: row.subject }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la création de la conversation"
      throw new Error(msg)
    }
  })

export const sendMessage = createServerFn({ method: 'POST' })
  .validator((d: unknown) => sendMessageSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const [row] = await db.insert(message).values({
        id: generateId('msg'),
        conversationId: data.conversationId,
        content: data.content.trim(),
        sender: data.sender || 'agent',
      }).returning()
      await db.update(conversation).set({ updatedAt: new Date() }).where(eq(conversation.id, data.conversationId))
      return { id: row.id, content: row.content }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de l'envoi du message"
      throw new Error(msg)
    }
  })

export const updateConversation = createServerFn({ method: 'POST' })
  .validator((d: unknown) => updateConversationSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updates: Record<string, unknown> = { updatedAt: new Date() }
      if (data.status !== undefined) updates.status = data.status
      if (data.priority !== undefined) updates.priority = data.priority
      if (data.assignedTo !== undefined) updates.assignedTo = data.assignedTo
      const updated = await db.update(conversation).set(updates).where(and(eq(conversation.id, data.id), eq(conversation.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Conversation introuvable')
      return { id: updated[0].id, status: updated[0].status }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la mise à jour de la conversation"
      throw new Error(msg)
    }
  })

export const resolveConversation = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updated = await db.update(conversation).set({ status: 'resolved', updatedAt: new Date() }).where(and(eq(conversation.id, data.id), eq(conversation.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Conversation introuvable')
      return { id: updated[0].id, status: updated[0].status }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la résolution"
      throw new Error(msg)
    }
  })

export const reopenConversation = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      const updated = await db.update(conversation).set({ status: 'open', updatedAt: new Date() }).where(and(eq(conversation.id, data.id), eq(conversation.organizationId, org.id))).returning()
      if (updated.length === 0) throw new Error('Conversation introuvable')
      return { id: updated[0].id, status: updated[0].status }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de la réouverture"
      throw new Error(msg)
    }
  })

export const archiveConversation = createServerFn({ method: 'POST' })
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const org = await ensureOrg()
      await db.update(conversation).set({ archived: true, updatedAt: new Date() }).where(and(eq(conversation.id, data.id), eq(conversation.organizationId, org.id)))
      return { success: true }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur lors de l'archivage"
      throw new Error(msg)
    }
  })
