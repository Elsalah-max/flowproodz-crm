import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { agentAction, contact, conversation, integrationEmail, member, message, user } from "@/db/schema"
import { isUnmatched } from "@/lib/unmatched"
import { pendingReplyOf } from "./agent-inbox-core"
import { WhatsAppError, sendSocialText, sendWhatsAppText, socialConnection, whatsappConnection } from "./meta-messaging"
import { sendConversationEmail } from "./inbox-mail"
import { sendMediaReply } from "./media-send"
import { authed } from "./session"
import { newId } from "./util"

export const CONVERSATION_STATUSES = ["open", "resolved"] as const
export const CONVERSATION_PRIORITIES = ["low", "normal", "high"] as const
export const CONVERSATION_CHANNELS = ["Interne", "Téléphone", "E-mail", "WhatsApp", "Autre"] as const
/** Façons d'envoyer une réponse : par e-mail au contact, en ouvrant WhatsApp, ou en note interne. */
export const REPLY_MODES = ["email", "whatsapp", "social", "note"] as const

const CONVERSATION_ID = sql.raw('"conversation"."id"')

export type ConversationRow = {
  id: string
  subject: string
  channel: string
  status: string
  priority: string
  contactName: string | null
  /** Conversation sans fiche, à rapprocher par un humain (rapprochement ambigu). */
  unmatched: boolean
  assignedTo: string | null
  assigneeName: string | null
  updatedAt: Date
  lastMessage: string | null
}

export const listConversations = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ status: z.enum(CONVERSATION_STATUSES).optional() }).optional())
  .handler(async ({ data, context }): Promise<ConversationRow[]> => {
    const where = [eq(conversation.organizationId, context.session.organizationId)]
    if (data?.status) where.push(eq(conversation.status, data.status))
    const rows = await db
      .select({
        id: conversation.id,
        contactId: conversation.contactId,
        subject: conversation.subject,
        channel: conversation.channel,
        status: conversation.status,
        priority: conversation.priority,
        firstName: contact.firstName,
        lastName: contact.lastName,
        assignedTo: conversation.assignedTo,
        assigneeName: user.name,
        updatedAt: conversation.updatedAt,
        lastMessage: sql<string | null>`(select m.content from message m where m.conversation_id = ${CONVERSATION_ID} order by m.created_at desc limit 1)`,
      })
      .from(conversation)
      .leftJoin(contact, eq(contact.id, conversation.contactId))
      .leftJoin(user, eq(user.id, conversation.assignedTo))
      .where(and(...where))
      .orderBy(desc(conversation.updatedAt))
    return rows.map((r) => ({
      id: r.id,
      subject: r.subject,
      channel: r.channel,
      status: r.status,
      priority: r.priority,
      contactName: r.firstName ? `${r.firstName} ${r.lastName ?? ""}`.trim() : null,
      unmatched: isUnmatched({ contactId: r.contactId, subject: r.subject }),
      assignedTo: r.assignedTo,
      assigneeName: r.assigneeName,
      updatedAt: r.updatedAt,
      lastMessage: r.lastMessage,
    }))
  })

export const getConversation = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const [conv] = await db
      .select()
      .from(conversation)
      .where(and(eq(conversation.id, data.id), eq(conversation.organizationId, context.session.organizationId)))
      .limit(1)
    if (!conv) throw new Error("Conversation introuvable")
    const [messages, people, mail] = await Promise.all([
      db
        .select({
          id: message.id,
          content: message.content,
          authorName: message.authorName,
          fromCustomer: message.fromCustomer,
          delivery: message.delivery,
          sentTo: message.sentTo,
          byAgent: message.byAgent,
          deliveryStatus: message.deliveryStatus,
          createdAt: message.createdAt,
        })
        .from(message)
        .where(eq(message.conversationId, conv.id))
        .orderBy(asc(message.createdAt)),
      conv.contactId
        ? db.select({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone }).from(contact).where(eq(contact.id, conv.contactId)).limit(1)
        : Promise.resolve([]),
      db.select({ id: integrationEmail.organizationId }).from(integrationEmail).where(eq(integrationEmail.organizationId, context.session.organizationId)).limit(1),
    ])
    const person = people[0]
    return {
      conversation: conv,
      unmatched: isUnmatched(conv),
      messages,
      contact: person ? { name: `${person.firstName} ${person.lastName}`.trim(), email: person.email, phone: person.phone } : null,
      emailReady: mail.length > 0,
      // Numéro WhatsApp Business connecté : la réponse part depuis le CRM (sinon WhatsApp s'ouvre avec le message prêt).
      whatsappApi: !!(await whatsappConnection(context.session.organizationId)),
      // Messenger / Instagram : Page connectée et client reconnu (il a écrit en premier).
      socialReady:
        (conv.channel === "Messenger" || conv.channel === "Instagram") &&
        !!(await socialConnection(context.session.organizationId, conv.channel === "Messenger" ? "messenger" : "instagram")) &&
        !!(await socialRecipient(context.session.organizationId, conv.contactId, conv.channel === "Messenger" ? "messenger" : "instagram")),
      currency: context.session.currency,
      // Agent : disponible avec le pack Agent (et dans la démo), réponse proposée en attente.
      agent: {
        available: context.session.plan === "ia" || context.session.demo,
        paused: conv.agentPaused,
        pendingReply: context.session.plan === "ia" || context.session.demo ? await pendingReplyOf(context.session.organizationId, conv.id) : null,
      },
    }
  })

const createInput = z.object({
  subject: z.string().trim().min(1, "L'objet est requis").max(200),
  channel: z.enum(CONVERSATION_CHANNELS).default("Interne"),
  contactId: z.string().nullish().transform((v) => v || null),
  content: z.string().trim().min(1, "Le message est requis").max(5000),
  /** Envoie aussi ce premier message au contact par e-mail. */
  sendEmail: z.boolean().optional(),
})

/** Identifiant Messenger ou Instagram du contact (il doit avoir écrit en premier). */
async function socialRecipient(orgId: string, contactId: string | null, kind: "messenger" | "instagram") {
  if (!contactId) return null
  const [c] = await db.select({ messengerId: contact.messengerId, instagramId: contact.instagramId }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  return (kind === "messenger" ? c?.messengerId : c?.instagramId) ?? null
}

/** Téléphone du contact d'une conversation (envoi WhatsApp), ou erreur claire s'il manque. */
async function contactPhone(orgId: string, contactId: string | null) {
  if (!contactId) throw new Error("Choisissez un contact pour lui écrire sur WhatsApp.")
  const [c] = await db.select({ phone: contact.phone }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  const phone = c?.phone?.trim()
  if (!phone) throw new Error("Ce contact n'a pas de numéro de téléphone : ajoutez-le sur sa fiche.")
  return phone
}

/** Adresse e-mail du contact d'une conversation, ou erreur claire si elle manque. */
async function contactEmail(orgId: string, contactId: string | null) {
  if (!contactId) throw new Error("Choisissez un contact pour lui envoyer un e-mail.")
  const [c] = await db
    .select({ email: contact.email })
    .from(contact)
    .where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId)))
    .limit(1)
  const email = c?.email?.trim()
  if (!email) throw new Error("Ce contact n'a pas d'adresse e-mail : ajoutez-la sur sa fiche.")
  return email
}

export const createConversation = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(createInput)
  .handler(async ({ data, context }) => {
    const { organizationId, userId, name } = context.session
    if (data.contactId) {
      const [c] = await db
        .select({ id: contact.id })
        .from(contact)
        .where(and(eq(contact.id, data.contactId), eq(contact.organizationId, organizationId)))
        .limit(1)
      if (!c) throw new Error("Contact invalide")
    }
    // L'e-mail part d'abord : s'il échoue, rien n'est enregistré et l'utilisateur peut corriger puis réessayer.
    let sentTo: string | null = null
    if (data.sendEmail) {
      sentTo = await contactEmail(organizationId, data.contactId)
      await sendConversationEmail(organizationId, { to: sentTo, subject: data.subject, content: data.content, senderName: name, orgName: context.session.organizationName })
    }
    const id = newId()
    await db.transaction(async (tx) => {
      await tx.insert(conversation).values({
        id,
        organizationId,
        contactId: data.contactId,
        channel: data.channel,
        subject: data.subject,
        assignedTo: userId,
      })
      await tx.insert(message).values({ id: newId(), conversationId: id, content: data.content, authorId: userId, authorName: name, delivery: sentTo ? "email" : null, sentTo })
    })
    return { id, sent: !!sentTo }
  })

export const postMessage = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(
    z.object({
      conversationId: z.string().min(1),
      content: z.string().trim().min(1, "Le message est vide").max(5000),
      mode: z.enum(REPLY_MODES).default("note"),
      /** Numéro ouvert dans WhatsApp (mode whatsapp). */
      sentTo: z.string().trim().max(40).optional(),
      /** Fiches de la bibliothèque à envoyer avec la réponse (brouillon de l'Agent validé) : WhatsApp connecté seulement. */
      mediaCodes: z.array(z.string().max(20)).max(5).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { organizationId, userId, name } = context.session
    const [conv] = await db
      .select({ id: conversation.id, contactId: conversation.contactId, subject: conversation.subject, channel: conversation.channel })
      .from(conversation)
      .where(and(eq(conversation.id, data.conversationId), eq(conversation.organizationId, organizationId)))
      .limit(1)
    if (!conv) throw new Error("Conversation introuvable")
    let sentTo: string | null = null
    let externalId: string | null = null
    let mediaSent = false
    if (data.mode === "email") {
      sentTo = await contactEmail(organizationId, conv.contactId)
      await sendConversationEmail(organizationId, { to: sentTo, subject: conv.subject, content: data.content, senderName: name, orgName: context.session.organizationName })
    } else if (data.mode === "social") {
      if (conv.channel !== "Messenger" && conv.channel !== "Instagram") throw new Error("Cette conversation n'est pas une conversation Messenger ou Instagram.")
      const kind = conv.channel === "Messenger" ? "messenger" : "instagram"
      const recipient = await socialRecipient(organizationId, conv.contactId, kind)
      if (!recipient) throw new Error("Ce contact ne vous a jamais écrit sur ce canal : impossible de lui répondre ici.")
      try {
        externalId = await sendSocialText(organizationId, kind, recipient, data.content)
      } catch (e) {
        throw new Error(e instanceof WhatsAppError ? e.message : "Envoi impossible")
      }
      sentTo = conv.channel
    } else if (data.mode === "whatsapp") {
      sentTo = data.sentTo || null
      if (await whatsappConnection(organizationId)) {
        const phone = await contactPhone(organizationId, conv.contactId)
        if (data.mediaCodes?.length) {
          // Réponse validée avec photos/documents : le texte part avec le premier fichier ; le message est enregistré par l'envoi lui-même.
          const r = await sendMediaReply(organizationId, conv.id, phone, data.content, data.mediaCodes)
          if (r.sent > 0) {
            mediaSent = true
            externalId = "media"
          } else if (r.error) throw new Error(`Envoi des photos ou documents impossible : ${r.error}`)
        }
        if (!mediaSent) {
          try {
            externalId = await sendWhatsAppText(organizationId, phone, data.content)
          } catch (e) {
            throw new Error(e instanceof WhatsAppError ? e.message : "Envoi WhatsApp impossible")
          }
        }
        sentTo = phone
      }
    }
    const delivery = data.mode === "note" ? null : data.mode === "social" ? (conv.channel === "Messenger" ? "messenger" : "instagram") : data.mode
    await db.transaction(async (tx) => {
      if (!mediaSent) await tx.insert(message).values({ id: newId(), conversationId: conv.id, content: data.content, authorId: userId, authorName: name, delivery, sentTo, externalId, deliveryStatus: externalId ? "sent" : null })
      // Un humain a répondu : le compteur de réponses automatiques repart de zéro, les propositions en attente sont retirées.
      await tx.update(conversation).set({ updatedAt: new Date(), status: "open", ...(delivery ? { agentStreak: 0 } : {}) }).where(eq(conversation.id, conv.id))
      if (delivery)
        await tx
          .update(agentAction)
          .set({ status: "cancelled", decidedAt: new Date() })
          .where(and(eq(agentAction.conversationId, conv.id), eq(agentAction.status, "pending"), eq(agentAction.kind, "reply")))
    })
    // Même quand le propriétaire ou l'équipe répond à la main, l'Agent résume automatiquement l'échange dans la fiche CRM (en arrière-plan, sans jamais rien envoyer au client).
    if (delivery && conv.contactId) {
      const cid = conv.contactId
      void import("./agent-inbox-core")
        .then((m) => m.silentSummarizeConversation(organizationId, conv.id, cid))
        .catch((e) => console.error("[inbox] résumé silencieux réponse manuelle", e))
    }
    return { ok: true, delivery, viaApi: !!externalId }
  })

const updateInput = z.object({
  id: z.string().min(1),
  status: z.enum(CONVERSATION_STATUSES).optional(),
  priority: z.enum(CONVERSATION_PRIORITIES).optional(),
  assignedTo: z.string().nullable().optional(),
})

export const updateConversation = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(updateInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    if (data.assignedTo) {
      const [m] = await db
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.userId, data.assignedTo), eq(member.organizationId, orgId)))
        .limit(1)
      if (!m) throw new Error("Membre invalide")
    }
    const set: Partial<typeof conversation.$inferInsert> = { updatedAt: new Date() }
    if (data.status) set.status = data.status
    if (data.priority) set.priority = data.priority
    if (data.assignedTo !== undefined) set.assignedTo = data.assignedTo
    const updated = await db
      .update(conversation)
      .set(set)
      .where(and(eq(conversation.id, data.id), eq(conversation.organizationId, orgId)))
      .returning({ id: conversation.id })
    if (updated.length === 0) throw new Error("Conversation introuvable")
    return { ok: true }
  })
