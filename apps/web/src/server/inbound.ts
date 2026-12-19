import { and, desc, eq, inArray, isNull, notInArray } from "drizzle-orm"
import { db } from "@/db"
import { activity, contact, conversation, deal, message } from "@/db/schema"
import { newId } from "./util"
import { emitEvent } from "./webhooks"
import { onMessageReceived } from "./automations-core"
import { agentOnCustomerMessage, notifyOwner, settingsOf } from "./agent-inbox-core"
import { hasKey, normalizeKeys } from "./contact-match-core"
import { resolveContact } from "./contact-match"
import { senderKeyOf } from "@/lib/sender-key"
import { unmatchedSubject, verificationTaskTitle } from "@/lib/unmatched"
import { AUTOMATED_NOTE, isAutomatedMessage } from "@/lib/understanding"

const CHANNELS = ["E-mail", "WhatsApp", "Messenger", "Instagram", "Téléphone", "Autre"]

export type InboundInput = { channel: string; name?: string; phone?: string; email?: string; text: string; subject?: string; externalId?: string; social?: { kind: "messenger" | "instagram"; id: string } }

// Un même webhook peut être livré plusieurs fois, parfois en parallèle. La vérification
// dans Meta/Kapso n'est pas suffisante : deux processus Flowproodz peuvent la franchir
// avant que le premier INSERT ne soit visible. On déduplique donc à trois niveaux :
// - verrou en mémoire (deux appels simultanés dans ce processus) ;
// - lecture rapide (rejoué après un redémarrage) ;
// - index unique PostgreSQL (deux instances du serveur).
type InboundResult = { duplicate?: boolean; contactId: string | null; conversationId: string | null; contactCreated: boolean; needsReview: boolean }
const inboundInFlight = new Map<string, Promise<InboundResult>>()

const inboundKey = (orgId: string, channel: string, externalId: string) => `${orgId}:${channel}:${externalId}`

async function alreadyReceived(orgId: string, externalId: string) {
  const [row] = await db
    .select({ conversationId: message.conversationId })
    .from(message)
    .innerJoin(conversation, eq(conversation.id, message.conversationId))
    .where(and(eq(conversation.organizationId, orgId), eq(message.externalId, externalId), eq(message.fromCustomer, true)))
    .limit(1)
  return row?.conversationId ?? null
}

const isInboundDuplicate = (error: unknown) => {
  const e = error as { code?: string; constraint?: string }
  return e?.code === "23505" && e?.constraint === "message_inbound_external_id_uniq"
}

/**
 * Reçoit un message client venu d'un canal externe (WhatsApp, e-mail, outil connecté par l'API) :
 * retrouve ou crée le contact et range le message dans sa conversation de l'Inbox.
 *
 * Le rapprochement est centralisé dans contact-match.ts : une correspondance exacte et unique reprend la fiche ; si plusieurs
 * fiches (ou des clés contradictoires) sont possibles, le message n'est rattaché à AUCUNE fiche : il est conservé dans une conversation
 * sans contact, à rapprocher par un humain.
 */
async function receiveMessageOnce(orgId: string, input: InboundInput) {
  const channel = CHANNELS.find((c) => c.toLowerCase() === input.channel.trim().toLowerCase()) ?? "Autre"
  const email = input.email?.trim().toLowerCase() || null
  const phone = input.phone?.trim() || null
  const keys = { phone, email, social: input.social ?? null }
  // Code de sécurité, notification d'une plateforme : ce n'est pas un prospect (aucune fiche, aucune réponse de l'Agent), mais le message reste lisible dans l'Inbox.
  if (isAutomatedMessage(input.text)) return receiveAutomated(orgId, channel, input)
  if (!hasKey(normalizeKeys(keys))) throw new Error("Un numéro de téléphone (8 chiffres minimum) ou un e-mail est requis.")

  const resolution = await resolveContact(orgId, keys, async (tx) => {
    const parts = (input.name?.trim() || email?.split("@")[0] || phone || "Contact").split(/\s+/)
    const id = newId()
    await tx.insert(contact).values({
      id,
      organizationId: orgId,
      firstName: parts[0].slice(0, 100),
      lastName: parts.slice(1).join(" ").slice(0, 100),
      email,
      phone,
      status: "prospect",
      source: channel === "Autre" ? "API" : channel,
      origin: "message",
      messengerId: input.social?.kind === "messenger" ? input.social.id : null,
      instagramId: input.social?.kind === "instagram" ? input.social.id : null,
    })
    return id
  }, channel)

  if (resolution.kind === "ambiguous") return receiveUnassigned(orgId, channel, input, resolution)

  const [c] = await db.select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(eq(contact.id, resolution.id)).limit(1)
  if (!c) throw new Error("Contact introuvable")
  const created = resolution.kind === "created"
  if (created) emitEvent(orgId, "contact.created", { id: c.id, firstName: c.firstName, lastName: c.lastName, email })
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
  // Association durable choisie par un humain (et qu'aucune autre clé ne contredit) : le dossier CRM peut être chargé.
  await agentOnCustomerMessage(orgId, convId, { aliasConfirmed: resolution.kind === "unique" && resolution.via === "alias" })

  // Un agent (Oryxos…) abonné à cet événement peut répondre aussitôt dans la conversation.
  emitEvent(orgId, "message.received", { conversationId: convId, contactId: c.id, contactName: author, channel, text: input.text, email, phone, contactCreated: created })
  return { contactId: c.id as string | null, conversationId: convId, contactCreated: created, needsReview: false }
}

/**
 * Point d'entrée idempotent pour tous les webhooks entrants.
 * Un doublon est ignoré avant le rapprochement du contact et ne relance donc
 * ni l'Agent, ni les automatisations, ni une notification au propriétaire.
 */
export async function receiveMessage(orgId: string, input: InboundInput) {
  const externalId = input.externalId?.trim()
  if (!externalId) return receiveMessageOnce(orgId, input)

  const channel = CHANNELS.find((c) => c.toLowerCase() === input.channel.trim().toLowerCase()) ?? "Autre"
  const existingConversationId = await alreadyReceived(orgId, externalId)
  if (existingConversationId) return { duplicate: true, contactId: null, conversationId: existingConversationId, contactCreated: false, needsReview: false }

  const key = inboundKey(orgId, channel, externalId)
  const running = inboundInFlight.get(key)
  if (running) return running

  const task = (async () => {
    try {
      return await receiveMessageOnce(orgId, input)
    } catch (error) {
      // Une autre instance a gagné la course sur l'index unique : le message est
      // déjà rangé, il ne faut surtout pas relancer l'Agent.
      if (isInboundDuplicate(error)) {
        const conversationId = await alreadyReceived(orgId, externalId)
        return { duplicate: true, contactId: null, conversationId, contactCreated: false, needsReview: false }
      }
      throw error
    } finally {
      inboundInFlight.delete(key)
    }
  })()
  inboundInFlight.set(key, task)
  return task
}

/**
 * Message envoyé par une machine (code de vérification Facebook, Google, WhatsApp… ou notification « ne répondez pas »).
 * Il est rangé dans une conversation sans contact, pour que le propriétaire puisse le lire (un code peut lui être utile),
 * mais il ne crée AUCUNE fiche, ne déclenche ni automatisation, ni tâche, ni alerte, ni réponse de l'Agent.
 */
async function receiveAutomated(orgId: string, channel: string, input: InboundInput) {
  const who = input.name?.trim() || input.phone?.trim() || input.email?.trim().toLowerCase() || "expéditeur inconnu"
  const subject = `Message automatique (${channel}) — ${who}`.slice(0, 200)
  const [existing] = await db
    .select({ id: conversation.id })
    .from(conversation)
    .where(and(eq(conversation.organizationId, orgId), isNull(conversation.contactId), eq(conversation.channel, channel), eq(conversation.subject, subject)))
    .orderBy(desc(conversation.updatedAt))
    .limit(1)
  const convId = existing?.id ?? newId()
  await db.transaction(async (tx) => {
    if (existing) await tx.update(conversation).set({ status: "open", updatedAt: new Date() }).where(eq(conversation.id, convId))
    else await tx.insert(conversation).values({ id: convId, organizationId: orgId, contactId: null, channel, subject })
    await tx.insert(message).values({ id: newId(), conversationId: convId, content: input.text, authorId: null, authorName: who, fromCustomer: true, externalId: input.externalId ?? null })
    if (!existing) await tx.insert(message).values({ id: newId(), conversationId: convId, content: AUTOMATED_NOTE, authorName: "Agent", byAgent: true, delivery: null })
  })
  return { contactId: null as string | null, conversationId: convId, contactCreated: false, needsReview: false }
}

/**
 * Rapprochement incertain : le message est conservé mais rattaché à aucune fiche. Rien d'autre n'est déclenché
 * (pas de note, de tâche liée à un contact, de mise à jour d'opportunité, d'automatisation, d'événement ni de réponse de l'Agent).
 */
async function receiveUnassigned(orgId: string, channel: string, input: InboundInput, r: { candidateIds: string[]; reason: string }) {
  const who = input.phone?.trim() || input.email?.trim().toLowerCase() || (input.social ? `${input.social.kind} ${input.social.id}` : "expéditeur inconnu")
  const subject = unmatchedSubject(channel, who)
  const [existing] = await db
    .select({ id: conversation.id })
    .from(conversation)
    .where(and(eq(conversation.organizationId, orgId), isNull(conversation.contactId), eq(conversation.channel, channel), eq(conversation.subject, subject)))
    .orderBy(desc(conversation.updatedAt))
    .limit(1)
  const convId = existing?.id ?? newId()
  // Expéditeur structuré (numéro complet, e-mail exact, identifiant social) : permet ensuite une association durable exacte, jamais déduite du titre.
  const sk = senderKeyOf(channel, { phone: input.phone, email: input.email, social: input.social })
  await db.transaction(async (tx) => {
    if (existing) await tx.update(conversation).set({ status: "open", priority: "high", updatedAt: new Date() }).where(eq(conversation.id, convId))
    else await tx.insert(conversation).values({ id: convId, organizationId: orgId, contactId: null, channel, subject, priority: "high", senderKeyType: sk?.type ?? null, senderKeyValue: sk?.value ?? null })
    await tx.insert(message).values({ id: newId(), conversationId: convId, content: input.text, authorId: null, authorName: input.name?.trim() || who, fromCustomer: true, externalId: input.externalId ?? null })
  })

  // Une seule alerte (tâche + WhatsApp) par conversation à rapprocher.
  if (!existing) {
    const names = r.candidateIds.length
      ? await db.select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(and(eq(contact.organizationId, orgId), inArray(contact.id, r.candidateIds)))
      : []
    const list = names.map((n) => `${`${n.firstName} ${n.lastName}`.trim()} (${n.id})`).join(" ; ")
    await db.insert(activity).values({
      id: newId(),
      organizationId: orgId,
      type: "Tâche",
      title: verificationTaskTitle(who, channel),
      description: `Plusieurs fiches ou des clés contradictoires : ${r.reason}. Fiches possibles : ${list || "aucune lisible"}. Le message est dans l'Inbox, sans contact. Rien n'a été rattaché ni répondu.`,
      dueDate: new Date(),
    })
    const st = await settingsOf(orgId)
    await notifyOwner(orgId, st.ownerWhatsapp, `⚠️ Message de ${who} (${channel}) : plusieurs fiches possibles (${r.reason}). Rien n'a été rattaché ni répondu. À rapprocher dans l'Inbox.`)
  }
  return { contactId: null as string | null, conversationId: convId, contactCreated: false, needsReview: true }
}
