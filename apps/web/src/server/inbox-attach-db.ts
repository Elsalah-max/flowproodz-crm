import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, contact, contactAlias, conversation, message } from "@/db/schema"
import { storedSenderKey } from "@/lib/sender-key"
import type { SenderKey } from "@/lib/sender-key"
import { FOLLOWUP_TASK_TITLE, followUpHeader } from "@/lib/unmatched"
import { findCandidates } from "./contact-match"
import { matchingCandidates } from "./contact-match-core"
import type { AttachDeps } from "./inbox-attach-core"
import { newId } from "./util"

// Accès base du rattachement d'une conversation « À rapprocher » : lectures limitées à l'espace et écriture atomique.
// Séparé de inbox-attach.ts (fonctions serveur) pour pouvoir être testé sur une vraie base. Aucun envoi, aucun appel à l'Agent, aucun événement ici.

export type ContactChoice = {
  id: string
  name: string
  email: string | null
  phone: string | null
  status: string
  source: string | null
  createdAt: Date
  openDeals: number
  notes: number
  conversations: number
}

/** Informations qui permettent de distinguer deux fiches voisines (identité, origine, ancienneté, activité). Toujours limité à l'espace. */
export async function choicesOf(orgId: string, ids: string[]): Promise<ContactChoice[]> {
  if (!ids.length) return []
  const rows = await db
    .select({
      id: contact.id,
      firstName: contact.firstName,
      lastName: contact.lastName,
      email: contact.email,
      phone: contact.phone,
      status: contact.status,
      source: contact.source,
      createdAt: contact.createdAt,
      openDeals: sql<number>`(select count(*)::int from deal d where d.contact_id = ${contact.id} and d.archived = false and d.stage not in ('Gagnée', 'Perdue'))`,
      notes: sql<number>`(select count(*)::int from contact_note n where n.contact_id = ${contact.id})`,
      conversations: sql<number>`(select count(*)::int from conversation v where v.contact_id = ${contact.id})`,
    })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), inArray(contact.id, ids)))
    .orderBy(asc(contact.createdAt))
  return rows.map((r) => ({ id: r.id, name: `${r.firstName} ${r.lastName}`.trim(), email: r.email, phone: r.phone, status: r.status, source: r.source, createdAt: r.createdAt, openDeals: r.openDeals, notes: r.notes, conversations: r.conversations }))
}

/** Nombre de fiches ACTIVES de l'espace qui portent exactement cette adresse e-mail (sans tenir compte des majuscules). */
export async function countActiveWithEmail(orgId: string, email: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), sql`lower(${contact.email}) = ${email}`))
  return r?.n ?? 0
}

/** Association durable ACTIVE pour cette clé exacte, dans cet espace. */
export async function findActiveAlias(orgId: string, key: SenderKey) {
  const [row] = await db
    .select({ contactId: contactAlias.contactId })
    .from(contactAlias)
    .where(and(eq(contactAlias.organizationId, orgId), eq(contactAlias.channel, key.channel), eq(contactAlias.keyType, key.type), eq(contactAlias.keyValue, key.value), isNull(contactAlias.revokedAt)))
    .limit(1)
  return row ?? null
}

/** Dépendances du rattachement, pour le membre qui agit (trace interne et auteur des tâches terminées). */
export function attachDeps(actor: { userId: string; name: string }): AttachDeps {
  const { userId, name } = actor
  return {
loadConversation: async (o, id) => {
  const [c] = await db
    .select({ id: conversation.id, contactId: conversation.contactId, subject: conversation.subject, channel: conversation.channel, type: conversation.senderKeyType, value: conversation.senderKeyValue })
    .from(conversation)
    .where(and(eq(conversation.id, id), eq(conversation.organizationId, o)))
    .limit(1)
  return c ? { id: c.id, contactId: c.contactId, subject: c.subject, channel: c.channel, senderKey: storedSenderKey(c.channel, c.type, c.value) } : null
},
loadContact: async (o, id) => {
  const [c] = await db
    .select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName, archived: contact.archived })
    .from(contact)
    .where(and(eq(contact.id, id), eq(contact.organizationId, o)))
    .limit(1)
  return c ?? null
},
findVerificationTasks: (o, title) =>
  db
    .select({ id: activity.id })
    .from(activity)
    .where(and(eq(activity.organizationId, o), isNull(activity.contactId), eq(activity.done, false), eq(activity.type, "Tâche"), eq(activity.title, title))),
findOtherFiches: async (o, keys, excludeId) => {
  const found = matchingCandidates(keys, await findCandidates(db, o, keys)).filter((c) => c.id !== excludeId)
  return (await choicesOf(o, found.map((c) => c.id))).map((c) => ({ id: c.id, name: c.name }))
},
followUpExists: async (o, contactId, who) => {
  const header = followUpHeader(who)
  const [row] = await db
    .select({ id: activity.id })
    .from(activity)
    .where(and(eq(activity.organizationId, o), eq(activity.contactId, contactId), eq(activity.done, false), eq(activity.title, FOLLOWUP_TASK_TITLE), sql`left(${activity.description}, ${header.length}) = ${header}`))
    .limit(1)
  return !!row
},
countActiveWithEmail,
findActiveAlias,
commit: (ch) =>
  db.transaction(async (tx) => {
    const updated = await tx
      .update(conversation)
      .set({ contactId: ch.contactId, subject: ch.newSubject, updatedAt: new Date() })
      .where(
        and(
          eq(conversation.id, ch.convId),
          eq(conversation.organizationId, ch.orgId),
          isNull(conversation.contactId),
          // Garde-fou final en base : la fiche doit exister, être active et appartenir au même espace.
          sql`exists (select 1 from contact c where c.id = ${ch.contactId} and c.organization_id = ${ch.orgId} and c.archived = false)`,
        ),
      )
      .returning({ id: conversation.id })
    if (updated.length === 0) return { ok: false, aliasId: null }
    const now = new Date()
    // La tâche « Rapprocher un message » est rattachée à la fiche et terminée (son but est atteint).
    if (ch.taskId)
      await tx
        .update(activity)
        .set({ contactId: ch.contactId, done: true, completedAt: now, doneBy: ch.actorId, updatedAt: now })
        .where(and(eq(activity.id, ch.taskId), eq(activity.organizationId, ch.orgId), isNull(activity.contactId), eq(activity.done, false)))
    // Suivi des doublons restants : une seule tâche ouverte par fiche et par expéditeur (revérifié dans la transaction).
    if (ch.followUp) {
      const header = ch.followUp.description.slice(0, ch.followUp.description.indexOf("\n") + 1)
      const [exists] = await tx
        .select({ id: activity.id })
        .from(activity)
        .where(and(eq(activity.organizationId, ch.orgId), eq(activity.contactId, ch.contactId), eq(activity.done, false), eq(activity.title, ch.followUp.title), sql`left(${activity.description}, ${header.length}) = ${header}`))
        .limit(1)
      if (!exists) await tx.insert(activity).values({ id: newId(), organizationId: ch.orgId, type: "Tâche", title: ch.followUp.title, description: ch.followUp.description, dueDate: now, contactId: ch.contactId })
    }
    // Association durable demandée par l'humain : clé exacte, une seule active par expéditeur (index unique partiel).
    let aliasId: string | null = null
    if (ch.alias) {
      const inserted = await tx
        .insert(contactAlias)
        .values({ id: newId(), organizationId: ch.orgId, contactId: ch.contactId, channel: ch.alias.channel, keyType: ch.alias.type, keyValue: ch.alias.value, createdBy: ch.actorId })
        .onConflictDoNothing()
        .returning({ id: contactAlias.id })
      aliasId = inserted[0]?.id ?? null
    }
    // Trace interne (jamais envoyée : delivery null, ni au client ni à l'Agent).
    await tx.insert(message).values({ id: newId(), conversationId: ch.convId, content: ch.auditNote, authorId: userId, authorName: name, fromCustomer: false, byAgent: false, delivery: null })
    return { ok: true, aliasId }
  }),
  }
}
