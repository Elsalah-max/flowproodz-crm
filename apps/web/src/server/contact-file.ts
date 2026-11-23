import { and, desc, eq, inArray, ne, notInArray, or, sql } from "drizzle-orm"
import type { SQL } from "drizzle-orm"
import { db } from "@/db"
import { activity, contact, contactNote, conversation, deal, message, quote } from "@/db/schema"
import { FILE_LIMITS, checkIdentity, formatDossier } from "./contact-file-format"
import { findCandidates } from "./contact-match"
import { matchingCandidates, phone8Of } from "./contact-match-core"
import type { MatchKeys } from "./contact-match-core"
import type { ContactFile, IdentityCheck } from "./contact-file-format"

// Lecture seule du dossier CRM d'un contact : utilisée par l'outil get_contact (Agent interne) et par l'Agent Inbox.

export type ContactFileOptions = {
  notes: number
  deals: number
  tasks: number
  quotes: number
  messages: number
  /** Opportunités : seulement celles qui ne sont ni gagnées ni perdues. */
  openDealsOnly?: boolean
  /** Tâches : seulement celles qui ne sont pas faites (et jamais les simples notes d'activité). */
  openTasksOnly?: boolean
  /** Messages : ignorer cette conversation (celle en cours). */
  excludeConversationId?: string
  /** Messages : ne pas montrer les notes internes (seulement échanges réellement envoyés ou reçus). */
  skipInternalNotes?: boolean
}

export async function contactFile(orgId: string, contactId: string, o: ContactFileOptions): Promise<ContactFile> {
  const dealWhere = [eq(deal.organizationId, orgId), eq(deal.contactId, contactId), eq(deal.archived, false)]
  if (o.openDealsOnly) dealWhere.push(notInArray(deal.stage, ["Gagnée", "Perdue"]))
  const taskWhere = [eq(activity.organizationId, orgId), eq(activity.contactId, contactId)]
  if (o.openTasksOnly) taskWhere.push(eq(activity.done, false), ne(activity.type, "Note"))

  const [notes, deals, tasks, quotes, convs] = await Promise.all([
    db.select({ content: contactNote.content, at: contactNote.createdAt, author: contactNote.authorName }).from(contactNote).where(and(eq(contactNote.organizationId, orgId), eq(contactNote.contactId, contactId))).orderBy(desc(contactNote.createdAt)).limit(o.notes),
    db.select({ id: deal.id, name: deal.name, amount: deal.amount, stage: deal.stage }).from(deal).where(and(...dealWhere)).limit(o.deals),
    db.select({ title: activity.title, type: activity.type, due: activity.dueDate, done: activity.done }).from(activity).where(and(...taskWhere)).orderBy(desc(activity.createdAt)).limit(o.tasks),
    db.select({ number: quote.number, status: quote.status, total: quote.total, currency: quote.currency, issueDate: quote.issueDate }).from(quote).where(and(eq(quote.organizationId, orgId), eq(quote.contactId, contactId))).orderBy(desc(quote.issueDate)).limit(o.quotes),
    db.select({ id: conversation.id, channel: conversation.channel }).from(conversation).where(and(eq(conversation.organizationId, orgId), eq(conversation.contactId, contactId))).limit(5),
  ])
  const convList = convs.filter((c) => c.id !== o.excludeConversationId)
  const channelOf = new Map(convList.map((c) => [c.id, c.channel]))
  const msgWhere: SQL[] = [inArray(message.conversationId, convList.map((c) => c.id))]
  if (o.skipInternalNotes) msgWhere.push(or(eq(message.fromCustomer, true), sql`${message.delivery} is not null`)!)
  const msgs = convList.length
    ? await db
        .select({ content: message.content, fromCustomer: message.fromCustomer, byAgent: message.byAgent, at: message.createdAt, conversationId: message.conversationId })
        .from(message)
        .where(and(...msgWhere))
        .orderBy(desc(message.createdAt))
        .limit(o.messages)
    : []
  return {
    notes: notes.map((n) => ({ at: n.at, content: n.content, author: n.author })),
    deals,
    tasks,
    quotes,
    messages: msgs.map((m) => ({ at: m.at, channel: channelOf.get(m.conversationId) ?? "", fromCustomer: m.fromCustomer, byAgent: m.byAgent, content: m.content })).reverse(),
  }
}

/** Options du dossier montré à l'Agent Inbox. */
export const inboxFileOptions = (currentConversationId: string): ContactFileOptions => ({
  notes: FILE_LIMITS.notes,
  deals: FILE_LIMITS.deals,
  tasks: FILE_LIMITS.tasks,
  quotes: FILE_LIMITS.quotes,
  messages: FILE_LIMITS.messages,
  openDealsOnly: true,
  openTasksOnly: true,
  excludeConversationId: currentConversationId,
  skipInternalNotes: true,
})

/**
 * Le contact de la conversation est-il identifié avec certitude ? Reprend les mêmes clés que le rapprochement de inbound.ts
 * (8 derniers chiffres du numéro, e-mail, identifiants Messenger/Instagram) et cherche d'autres contacts non archivés qui les partagent.
 * Ne change rien à la règle de rapprochement : lecture seule.
 */
export async function identityOf(orgId: string, contactId: string): Promise<IdentityCheck> {
  const [c] = await db
    .select({ phone: contact.phone, email: contact.email, messengerId: contact.messengerId, instagramId: contact.instagramId })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.id, contactId)))
    .limit(1)
  if (!c) return { certain: false, reason: "fiche introuvable" }
  const email = c.email?.trim().toLowerCase() || null
  const keys = { phone: phone8Of(c.phone) !== null, email: !!email, messenger: !!c.messengerId, instagram: !!c.instagramId }
  // Même rapprochement que pour un message entrant (contact-match.ts), appliqué à chaque clé de la fiche.
  const sets: MatchKeys[] = []
  if (keys.phone || keys.email) sets.push({ phone: c.phone, email })
  if (c.messengerId) sets.push({ social: { kind: "messenger", id: c.messengerId } })
  if (c.instagramId) sets.push({ social: { kind: "instagram", id: c.instagramId } })
  const others = new Map<string, { id: string }>()
  for (const k of sets) for (const o of matchingCandidates(k, await findCandidates(db, orgId, k))) if (o.id !== contactId) others.set(o.id, { id: o.id })
  return checkIdentity(keys, [...others.values()])
}

/** La fiche existe encore, appartient à l'espace et est active (le reste a été vérifié au moment du rapprochement par association). */
async function confirmedByAlias(orgId: string, contactId: string): Promise<IdentityCheck> {
  const [c] = await db.select({ archived: contact.archived }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.id, contactId))).limit(1)
  return c && !c.archived ? { certain: true } : { certain: false, reason: "fiche introuvable ou archivée" }
}

export type InboxDossier = { block: string; uncertain: string | null }

/** Bloc <dossier_crm> pour l'Agent Inbox. Jamais d'erreur : en cas de doute ou de panne, le bloc est vide. */
export async function dossierForInbox(orgId: string, convId: string, contactId: string | null, opts: { aliasConfirmed?: boolean } = {}): Promise<InboxDossier> {
  const empty = formatDossier(null)
  if (!contactId) return { block: empty, uncertain: null }
  try {
    // Association durable issue d'un choix humain explicite (fiche active, aucune autre clé ne la contredit : vérifié au rapprochement) : l'identité est confirmée.
    // Sinon (doublons, pas de choix humain), le dossier n'est chargé que si le rapprochement est certain.
    const id = opts.aliasConfirmed ? await confirmedByAlias(orgId, contactId) : await identityOf(orgId, contactId)
    if (!id.certain) return { block: empty, uncertain: id.reason }
    return { block: formatDossier(await contactFile(orgId, contactId, inboxFileOptions(convId))), uncertain: null }
  } catch (e) {
    console.error("[agent] dossier CRM", e)
    return { block: empty, uncertain: null }
  }
}
