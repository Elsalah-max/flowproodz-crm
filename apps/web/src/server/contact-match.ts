import { and, asc, eq, or, sql } from "drizzle-orm"
import type { SQL } from "drizzle-orm"
import { db } from "@/db"
import { contact } from "@/db/schema"
import { decideMatch, matchingCandidates, normalizeKeys, resolveOrCreate } from "./contact-match-core"
import type { Candidate, MatchKeys, MatchResult, Resolution } from "./contact-match-core"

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

/**
 * Retrouve la fiche ou la crée, avec un verrou de la base : deux messages simultanés d'un nouveau numéro ne créent qu'une fiche.
 * `create` reçoit la transaction et renvoie l'identifiant de la fiche créée. Cas ambigu : rien n'est créé ni choisi.
 */
export function resolveContact(orgId: string, keys: MatchKeys, create: (tx: Exec & Pick<typeof db, "insert">) => Promise<string>): Promise<Resolution> {
  return resolveOrCreate<Exec & Pick<typeof db, "insert">>(orgId, keys, {
    withLocks: (lockKeys, run) =>
      db.transaction(async (tx) => {
        for (const k of lockKeys) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${k}))`)
        return run(tx)
      }),
    find: (tx) => findCandidates(tx, orgId, keys),
    create,
  })
}
