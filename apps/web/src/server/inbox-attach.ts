import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { contact, contactAlias, conversation, user } from "@/db/schema"
import { maskKey, storedSenderKey } from "@/lib/sender-key"
import { isUnmatched, parseUnmatchedSubject, UNMATCHED_PREFIX } from "@/lib/unmatched"
import { audit } from "./audit"
import { findCandidates } from "./contact-match"
import { matchingCandidates } from "./contact-match-core"
import { attachConversation } from "./inbox-attach-core"
import { attachDeps, choicesOf, countActiveWithEmail } from "./inbox-attach-db"
import type { ContactChoice } from "./inbox-attach-db"
import { authed } from "./session"

export type { ContactChoice }

// Traitement humain des conversations « À rapprocher » (créées par server/inbound.ts quand plusieurs fiches pouvaient correspondre).
// Ce fichier ne contient volontairement aucun envoi de message, aucun appel à l'Agent, aucun événement ni automatisation :
// rattacher une conversation ne renvoie ni ne retraite aucun ancien message.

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
      attachDeps({ userId, name }),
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
