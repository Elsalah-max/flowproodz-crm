import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, contact, contactAlias, conversation, message, user } from "@/db/schema"
import { maskKey, storedSenderKey } from "@/lib/sender-key"
import type { SenderKey } from "@/lib/sender-key"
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

/** Nombre de fiches ACTIVES de l'espace qui portent exactement cette adresse e-mail (sans tenir compte des majuscules). */
async function countActiveWithEmail(orgId: string, email: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), sql`lower(${contact.email}) = ${email}`))
  return r?.n ?? 0
}

/** Association durable ACTIVE pour cette clé exacte, dans cet espace. */
async function findActiveAlias(orgId: string, key: SenderKey) {
  const [row] = await db
    .select({ contactId: contactAlias.contactId })
    .from(contactAlias)
    .where(and(eq(contactAlias.organizationId, orgId), eq(contactAlias.channel, key.channel), eq(contactAlias.keyType, key.type), eq(contactAlias.keyValue, key.value), isNull(contactAlias.revokedAt)))
    .limit(1)
  return row ?? null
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
      .select({ contactId: conversation.contactId, subject: conversation.subject, channel: conversation.channel, senderKeyType: conversation.senderKeyType, senderKeyValue: conversation.senderKeyValue })
      .from(conversation)
      .where(and(eq(conversation.id, data.conversationId), eq(conversation.organizationId, orgId)))
      .limit(1)
    if (!conv || !isUnmatched(conv)) return null
    // Mémorisation possible ? Seulement avec une clé exacte et structurée enregistrée à la réception ; jamais pour une adresse partagée.
    const key = storedSenderKey(conv.channel, conv.senderKeyType, conv.senderKeyValue)
    const remember: { available: boolean; label: string | null; reason: "no_key" | "shared_email" | null } = !key
      ? { available: false, label: null, reason: "no_key" }
      : key.type === "email" && (await countActiveWithEmail(orgId, key.value)) > 1
        ? { available: false, label: maskKey(key), reason: "shared_email" }
        : { available: true, label: maskKey(key), reason: null }
    const info = parseUnmatchedSubject(conv.subject)
    if (!info) return { who: conv.subject, channel: "", suggested: [] as ContactChoice[], remember }
    const found = matchingCandidates(info.keys, await findCandidates(db, orgId, info.keys))
    return { who: info.who, channel: info.channel, suggested: await choicesOf(orgId, found.map((c) => c.id)), remember }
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
  // remember : case cochée par un humain pour mémoriser durablement l'expéditeur ; décochée par défaut, jamais déduite.
  .validator(z.object({ conversationId: z.string().min(1), contactId: z.string().min(1), remember: z.boolean().default(false) }))
  .handler(async ({ data, context }) => {
    const { organizationId: orgId, userId, name } = context.session
    const result = await attachConversation(
      {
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
      },
      { orgId, convId: data.conversationId, contactId: data.contactId, actorId: userId, actorName: name, remember: data.remember },
    )
    await audit(orgId, { userId, name }, "inbox.attach", `Conversation à rapprocher rattachée à « ${result.contactName} »`, { type: "conversation", id: data.conversationId })
    if (result.alias === "created" && result.aliasId && result.aliasKey) {
      await audit(orgId, { userId, name }, "alias.create", `Association durable créée : ${result.aliasKey.channel} ${maskKey(result.aliasKey)} → « ${result.contactName} »`, { type: "contact_alias", id: result.aliasId })
    }
    // La clé complète n'est pas renvoyée au navigateur : seulement sa version masquée.
    const { aliasKey, ...rest } = result
    return { ...rest, aliasLabel: aliasKey ? maskKey(aliasKey) : null }
  })

export type AliasRow = { id: string; channel: string; keyLabel: string; createdAt: Date; createdByName: string | null }

/** Associations durables ACTIVES d'une fiche (pour les voir et les révoquer). */
export const listContactAliases = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ contactId: z.string().min(1) }))
  .handler(async ({ data, context }): Promise<AliasRow[]> => {
    const rows = await db
      .select({ id: contactAlias.id, channel: contactAlias.channel, keyType: contactAlias.keyType, keyValue: contactAlias.keyValue, createdAt: contactAlias.createdAt, createdByName: user.name })
      .from(contactAlias)
      .leftJoin(user, eq(user.id, contactAlias.createdBy))
      .where(and(eq(contactAlias.organizationId, context.session.organizationId), eq(contactAlias.contactId, data.contactId), isNull(contactAlias.revokedAt)))
      .orderBy(desc(contactAlias.createdAt))
    return rows.map((r) => ({ id: r.id, channel: r.channel, keyLabel: maskKey({ type: r.keyType, value: r.keyValue }), createdAt: r.createdAt, createdByName: r.createdByName }))
  })

/** Révoque une association durable : dès le message suivant, le cas redevient « à rapprocher » s'il y a plusieurs fiches. */
export const revokeContactAlias = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { organizationId: orgId, userId, name } = context.session
    const [r] = await db
      .update(contactAlias)
      .set({ revokedAt: new Date(), revokedBy: userId })
      .where(and(eq(contactAlias.id, data.id), eq(contactAlias.organizationId, orgId), isNull(contactAlias.revokedAt)))
      .returning({ id: contactAlias.id, channel: contactAlias.channel, keyType: contactAlias.keyType, keyValue: contactAlias.keyValue, contactId: contactAlias.contactId })
    if (!r) throw new Error("Association introuvable ou déjà révoquée.")
    await audit(orgId, { userId, name }, "alias.revoke", `Association durable révoquée : ${r.channel} ${maskKey({ type: r.keyType, value: r.keyValue })}`, { type: "contact_alias", id: r.id })
    return { ok: true }
  })
