import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, contact, conversation, message } from "@/db/schema"
import { FOLLOWUP_TASK_TITLE, followUpHeader, isUnmatched, parseUnmatchedSubject, UNMATCHED_PREFIX } from "@/lib/unmatched"
import { audit } from "./audit"
import { findCandidates } from "./contact-match"
import { matchingCandidates } from "./contact-match-core"
import { attachConversation } from "./inbox-attach-core"
import { authed } from "./session"
import { newId } from "./util"

// Traitement humain des conversations « À rapprocher » (créées par server/inbound.ts quand plusieurs fiches pouvaient correspondre).
// Ce fichier ne contient volontairement aucun envoi de message, aucun appel à l'Agent, aucun événement ni automatisation :
// rattacher une conversation ne renvoie ni ne retraite aucun ancien message.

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
async function choicesOf(orgId: string, ids: string[]): Promise<ContactChoice[]> {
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

/** Nombre de conversations à rapprocher encore ouvertes (pastille de l'onglet). */
export const countUnmatchedConversations = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(conversation)
      .where(and(eq(conversation.organizationId, context.session.organizationId), isNull(conversation.contactId), eq(conversation.status, "open"), sql`${conversation.subject} like ${`${UNMATCHED_PREFIX}%`}`))
    return r?.n ?? 0
  })

/** Fiches possibles pour une conversation à rapprocher : celles qui correspondent à l'expéditeur (numéro, e-mail, identifiant), avec de quoi les distinguer. */
export const getUnmatchedHelp = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ conversationId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [conv] = await db
      .select({ contactId: conversation.contactId, subject: conversation.subject })
      .from(conversation)
      .where(and(eq(conversation.id, data.conversationId), eq(conversation.organizationId, orgId)))
      .limit(1)
    if (!conv || !isUnmatched(conv)) return null
    const info = parseUnmatchedSubject(conv.subject)
    if (!info) return { who: conv.subject, channel: "", suggested: [] as ContactChoice[] }
    const found = matchingCandidates(info.keys, await findCandidates(db, orgId, info.keys))
    return { who: info.who, channel: info.channel, suggested: await choicesOf(orgId, found.map((c) => c.id)) }
  })

/** Recherche d'une fiche du même espace (nom, e-mail, téléphone) pour un rattachement. */
export const searchContactsToAttach = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ query: z.string().trim().min(2).max(100) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const like = `%${data.query.replace(/[%_\\]/g, (m) => `\\${m}`)}%`
    const digits = data.query.replace(/\D/g, "")
    const conds = [ilike(contact.firstName, like), ilike(contact.lastName, like), ilike(contact.email, like), sql`(${contact.firstName} || ' ' || ${contact.lastName}) ilike ${like}`]
    if (digits.length >= 4) conds.push(sql`regexp_replace(coalesce(${contact.phone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`)
    const ids = await db
      .select({ id: contact.id })
      .from(contact)
      .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), or(...conds)))
      .orderBy(asc(contact.firstName), desc(contact.createdAt))
      .limit(10)
    return choicesOf(orgId, ids.map((r) => r.id))
  })

/** Rattache explicitement une conversation à rapprocher à la fiche choisie par un membre. Aucune fusion, aucun envoi, aucun retraitement. */
export const attachConversationToContact = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ conversationId: z.string().min(1), contactId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { organizationId: orgId, userId, name } = context.session
    const result = await attachConversation(
      {
        loadConversation: async (o, id) => {
          const [c] = await db
            .select({ id: conversation.id, contactId: conversation.contactId, subject: conversation.subject, channel: conversation.channel })
            .from(conversation)
            .where(and(eq(conversation.id, id), eq(conversation.organizationId, o)))
            .limit(1)
          return c ?? null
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
            if (updated.length === 0) return false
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
            // Trace interne (jamais envoyée : delivery null, ni au client ni à l'Agent).
            await tx.insert(message).values({ id: newId(), conversationId: ch.convId, content: ch.auditNote, authorId: userId, authorName: name, fromCustomer: false, byAgent: false, delivery: null })
            return true
          }),
      },
      { orgId, convId: data.conversationId, contactId: data.contactId, actorId: userId, actorName: name },
    )
    await audit(orgId, { userId, name }, "inbox.attach", `Conversation à rapprocher rattachée à « ${result.contactName} »`, { type: "conversation", id: data.conversationId })
    return result
  })
