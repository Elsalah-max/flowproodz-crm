import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import type { SQL } from "drizzle-orm"
import { db } from "@/db"
import { contact, contactAlias } from "@/db/schema"
import { allSenderKeys } from "@/lib/sender-key"
import type { AliasChannel, AliasKeyType } from "@/lib/sender-key"
import { decideMatch, matchingCandidates, normalizeKeys, resolveOrCreate } from "./contact-match-core"
import type { AliasHit, AliasTarget, Candidate, MatchKeys, MatchResult, Resolution } from "./contact-match-core"

// Rapprochement avec une fiche contact : accès base. La règle de décision est dans contact-match-core.ts.
// Seul endroit du code qui sait comment retrouver un contact par numéro, e-mail ou identifiant social.

type Exec = Pick<typeof db, "select">

/** Fiches non archivées qui pourraient correspondre (préfiltre SQL) ; la décision finale est prise par decideMatch. */
export async function findCandidates(exec: Exec, orgId: string, keys: MatchKeys): Promise<Candidate[]> {
  const n = normalizeKeys(keys)
  const conds: SQL[] = []
  if (n.social) conds.push(n.social.kind === "messenger" ? eq(contact.messengerId, n.social.id) : eq(contact.instagramId, n.social.id))
  else {
    // Même règle que l'ancien code : 8 derniers chiffres du numéro (sans espaces ni signes), e-mail sans tenir compte des majuscules.
    if (n.phone8) conds.push(sql`right(regexp_replace(coalesce(${contact.phone}, ''), '\\D', '', 'g'), 8) = ${n.phone8}`)
    if (n.email) conds.push(sql`lower(${contact.email}) = ${n.email}`)
  }
  if (!conds.length) return []
  return exec
    .select({ id: contact.id, phone: contact.phone, email: contact.email, messengerId: contact.messengerId, instagramId: contact.instagramId, createdAt: contact.createdAt })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), or(...conds)))
    .orderBy(asc(contact.createdAt))
    .limit(20)
}

/** Rapprochement sans création : pour les chemins qui ne font que retrouver une fiche (prospects de formulaires, doublons API). */
export async function matchContact(orgId: string, keys: MatchKeys): Promise<MatchResult & { candidates: Candidate[] }> {
  const candidates = await findCandidates(db, orgId, keys)
  return { ...decideMatch(keys, candidates), candidates: matchingCandidates(keys, candidates) }
}

/** Identifiants des fiches qui correspondent à ces clés (détection de doublon : au moins une fiche = doublon). */
export async function duplicateIds(orgId: string, keys: MatchKeys, excludeId?: string): Promise<string[]> {
  const found = matchingCandidates(keys, await findCandidates(db, orgId, keys))
  return found.filter((c) => c.id !== excludeId).map((c) => c.id)
}

/** Associations durables actives pour les clés exactes du message, et les fiches qu'elles désignent (toujours dans l'espace donné). */
export async function findAliasesFor(exec: Exec, orgId: string, keys: MatchKeys): Promise<{ aliases: AliasHit[]; targets: AliasTarget[] }> {
  const sks = allSenderKeys({ phone: keys.phone, email: keys.email, social: keys.social })
  if (!sks.length) return { aliases: [], targets: [] }
  const rows = await exec
    .select({ id: contactAlias.id, contactId: contactAlias.contactId, channel: contactAlias.channel, keyType: contactAlias.keyType, keyValue: contactAlias.keyValue })
    .from(contactAlias)
    .where(and(eq(contactAlias.organizationId, orgId), isNull(contactAlias.revokedAt), or(...sks.map((k) => and(eq(contactAlias.channel, k.channel), eq(contactAlias.keyType, k.type), eq(contactAlias.keyValue, k.value))))))
  if (!rows.length) return { aliases: [], targets: [] }
  const targets = await exec
    .select({ id: contact.id, phone: contact.phone, email: contact.email, archived: contact.archived })
    .from(contact)
    .where(and(eq(contact.organizationId, orgId), inArray(contact.id, [...new Set(rows.map((r) => r.contactId))])))
  return { aliases: rows.map((r) => ({ aliasId: r.id, contactId: r.contactId, key: { channel: r.channel as AliasChannel, type: r.keyType as AliasKeyType, value: r.keyValue } })), targets }
}

/**
 * Retrouve la fiche ou la crée, avec un verrou de la base : deux messages simultanés d'un nouveau numéro ne créent qu'une fiche.
 * `create` reçoit la transaction et renvoie l'identifiant de la fiche créée. Cas ambigu : rien n'est créé ni choisi.
 * Avec `channel`, une association durable (choix humain explicite) peut lever l'ambiguïté, dans les limites de decideWithAliases.
 */
export function resolveContact(orgId: string, keys: MatchKeys, create: (tx: Exec & Pick<typeof db, "insert">) => Promise<string>, channel?: string): Promise<Resolution> {
  return resolveOrCreate<Exec & Pick<typeof db, "insert">>(
    orgId,
    keys,
    {
      withLocks: (lockKeys, run) =>
        db.transaction(async (tx) => {
          for (const k of lockKeys) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${k}))`)
          return run(tx)
        }),
      find: (tx) => findCandidates(tx, orgId, keys),
      create,
      aliases: (tx) => findAliasesFor(tx, orgId, keys),
    },
    channel,
  )
}
