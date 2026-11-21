import { and, desc, eq, notInArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { contact, conversation, deal, message } from "@/db/schema"
import { newId } from "./util"
import { emitEvent } from "./webhooks"
import { onMessageReceived } from "./automations-core"
import { agentOnCustomerMessage } from "./agent-inbox-core"

const CHANNELS = ["E-mail", "WhatsApp", "Messenger", "Instagram", "Téléphone", "Autre"]

export type InboundInput = { channel: string; name?: string; phone?: string; email?: string; text: string; subject?: string; externalId?: string; social?: { kind: "messenger" | "instagram"; id: string } }

const digits = (v: string) => v.replace(/\D/g, "")

/**
 * Reçoit un message client venu d'un canal externe (WhatsApp, e-mail, outil connecté par l'API) :
 * retrouve ou crée le contact et range le message dans sa conversation de l'Inbox.
 */
export async function receiveMessage(orgId: string, input: InboundInput) {
  const channel = CHANNELS.find((c) => c.toLowerCase() === input.channel.trim().toLowerCase()) ?? "Autre"
  const email = input.email?.trim().toLowerCase() || null
  const phone = input.phone?.trim() || null
  const d = phone ? digits(phone) : ""

  // Les 8 derniers chiffres suffisent à reconnaître un numéro, avec ou sans indicatif (+216…).
  const phoneMatch = d.length >= 8 ? sql`right(regexp_replace(coalesce(${contact.phone}, ''), '\\D', '', 'g'), 8) = ${d.slice(-8)}` : undefined
  const byEmail = email ? sql`lower(${contact.email}) = ${email}` : undefined
  const bySocial = input.social ? (input.social.kind === "messenger" ? eq(contact.messengerId, input.social.id) : eq(contact.instagramId, input.social.id)) : undefined
  const cond = bySocial ?? (phoneMatch && byEmail ? sql`(${phoneMatch} or ${byEmail})` : (phoneMatch ?? byEmail))
  if (!cond) throw new Error("Un numéro de téléphone (8 chiffres minimum) ou un e-mail est requis.")

  let [c] = await db
    .select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), cond))
    .orderBy(desc(contact.createdAt))
    .limit(1)

  let created = false
  if (!c) {
    const parts = (input.name?.trim() || email?.split("@")[0] || phone || "Contact").split(/\s+/)
    const firstName = parts[0].slice(0, 100)
    const lastName = parts.slice(1).join(" ").slice(0, 100)
    const id = newId()
    await db.insert(contact).values({
      id,
      organizationId: orgId,
      firstName,
      lastName,
      email,
      phone,
      status: "prospect",
      source: channel === "Autre" ? "API" : channel,
      origin: "message",
      messengerId: input.social?.kind === "messenger" ? input.social.id : null,
      instagramId: input.social?.kind === "instagram" ? input.social.id : null,
    })
    emitEvent(orgId, "contact.created", { id, firstName, lastName, email })
    c = { id, firstName, lastName }
    created = true
  }
  const author = `${c.firstName} ${c.lastName}`.trim()

  const [conv] = await db
    .select({ id: conversation.id })
    .from(conversation)
    .where(and(eq(conversation.organizationId, orgId), eq(conversation.contactId, c.id), eq(conversation.channel, channel)))
    .orderBy(desc(conversation.updatedAt))
    .limit(1)
  const convId = conv?.id ?? newId()
  await db.transaction(async (tx) => {
    if (conv) await tx.update(conversation).set({ status: "open", updatedAt: new Date() }).where(eq(conversation.id, convId))
    else await tx.insert(conversation).values({ id: convId, organizationId: orgId, contactId: c.id, channel, subject: (input.subject?.trim() || `${channel} — ${author}`).slice(0, 200) })
    await tx.insert(message).values({ id: newId(), conversationId: convId, content: input.text, authorId: null, authorName: author, fromCustomer: true, externalId: input.externalId ?? null })
  })

  // Le prospect a répondu (sur n'importe quel canal) : ses opportunités ouvertes ne sont plus « en silence ».
  await db.update(deal).set({ updatedAt: new Date() }).where(and(eq(deal.contactId, c.id), eq(deal.archived, false), notInArray(deal.stage, ["Gagnée", "Perdue"])))

  await onMessageReceived(orgId, convId, c.id, channel)
  // L'Agent (pack Agent) prépare ou envoie sa réponse selon les réglages ; ne bloque jamais la réception.
  await agentOnCustomerMessage(orgId, convId)

  // Un agent (Oryxos…) abonné à cet événement peut répondre aussitôt dans la conversation.
  emitEvent(orgId, "message.received", { conversationId: convId, contactId: c.id, contactName: author, channel, text: input.text, email, phone, contactCreated: created })
  return { contactId: c.id, conversationId: convId, contactCreated: created }
}
