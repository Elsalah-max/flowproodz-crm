// Rapprochement d'un message ou d'un prospect avec une fiche contact : LA règle unique, sans accès base (testable seule).
// Les lectures et le verrou sont dans contact-match.ts.
//
// Règle : une correspondance exacte et unique reprend la fiche. Dans tous les autres cas (plusieurs fiches, clés qui
// désignent des fiches différentes, clés contradictoires sur une même fiche), le résultat est « ambigu » : l'appelant ne
// doit rien rattacher à une fiche existante. On ne choisit JAMAIS la fiche créée en dernier.

import { sameKey, senderKeyOf } from "../lib/sender-key.ts"
import type { SenderKey } from "../lib/sender-key.ts"

export type SocialKey = { kind: "messenger" | "instagram"; id: string }
export type MatchKeys = { phone?: string | null; email?: string | null; social?: SocialKey | null }
export type NormalizedKeys = { phone8: string | null; email: string | null; social: SocialKey | null }

export type Candidate = { id: string; phone: string | null; email: string | null; messengerId: string | null; instagramId: string | null; createdAt: Date; archived?: boolean }

export type MatchResult =
  | { kind: "none" }
  | { kind: "unique"; id: string }
  | { kind: "ambiguous"; candidateIds: string[]; reason: string }

export const digitsOf = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "")

/** Les 8 derniers chiffres suffisent à reconnaître un numéro, avec ou sans indicatif (+216…). Moins de 8 chiffres : pas une clé. */
export const phone8Of = (v: string | null | undefined) => {
  const d = digitsOf(v)
  return d.length >= 8 ? d.slice(-8) : null
}

export function normalizeKeys(k: MatchKeys): NormalizedKeys {
  const social = k.social?.id ? { kind: k.social.kind, id: k.social.id } : null
  // Un identifiant Messenger/Instagram est exact : quand il est fourni, c'est la seule clé utilisée (comme avant).
  if (social) return { phone8: null, email: null, social }
  return { phone8: phone8Of(k.phone), email: k.email?.trim().toLowerCase() || null, social: null }
}

export const hasKey = (n: NormalizedKeys) => !!(n.phone8 || n.email || n.social)

type Hit = "phone" | "email" | "social"

function hitsOf(n: NormalizedKeys, c: Candidate): Hit[] {
  const hits: Hit[] = []
  if (n.phone8 && phone8Of(c.phone) === n.phone8) hits.push("phone")
  if (n.email && c.email?.trim().toLowerCase() === n.email) hits.push("email")
  if (n.social && (n.social.kind === "messenger" ? c.messengerId : c.instagramId) === n.social.id) hits.push("social")
  return hits
}

/** Candidats qui correspondent réellement à au moins une clé, du plus ancien au plus récent (ordre stable, sans préférence). */
export function matchingCandidates(keys: MatchKeys, candidates: Candidate[]): Candidate[] {
  const n = normalizeKeys(keys)
  return candidates
    .filter((c) => !c.archived && hitsOf(n, c).length > 0)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
}

const LABEL: Record<Hit, string> = { phone: "le numéro", email: "l'e-mail", social: "l'identifiant Messenger/Instagram" }

export function decideMatch(keys: MatchKeys, candidates: Candidate[]): MatchResult {
  const n = normalizeKeys(keys)
  if (!hasKey(n)) return { kind: "none" }
  const found = matchingCandidates(keys, candidates)
  if (found.length === 0) return { kind: "none" }

  if (found.length > 1) {
    const byKey = (["phone", "email", "social"] as Hit[]).map((h) => ({ h, ids: found.filter((c) => hitsOf(n, c).includes(h)).map((c) => c.id) })).filter((x) => x.ids.length > 0)
    const different = byKey.length > 1 && new Set(byKey.map((x) => x.ids.join(","))).size > 1
    const reason = different
      ? `les clés désignent des fiches différentes (${byKey.map((x) => `${LABEL[x.h]} → ${x.ids.length} fiche(s)`).join(" ; ")})`
      : `${found.length} fiches partagent ${LABEL[byKey[0]!.h]}`
    return { kind: "ambiguous", candidateIds: found.map((c) => c.id), reason }
  }

  // Une seule fiche : si une autre clé fournie contredit ce qu'elle contient, le rapprochement n'est pas certain.
  const c = found[0]!
  const hits = hitsOf(n, c)
  if (n.phone8 && !hits.includes("phone") && phone8Of(c.phone) && phone8Of(c.phone) !== n.phone8) {
    return { kind: "ambiguous", candidateIds: [c.id], reason: "l'e-mail correspond à une fiche dont le numéro est différent" }
  }
  if (n.email && !hits.includes("email") && c.email?.trim() && c.email.trim().toLowerCase() !== n.email) {
    return { kind: "ambiguous", candidateIds: [c.id], reason: "le numéro correspond à une fiche dont l'e-mail est différent" }
  }
  return { kind: "unique", id: c.id }
}

/** Clés de verrou (triées pour éviter les interblocages) : deux arrivées simultanées de la même personne se suivent au lieu de créer deux fiches. */
export function lockKeysFor(orgId: string, keys: MatchKeys): string[] {
  const n = normalizeKeys(keys)
  const out: string[] = []
  if (n.phone8) out.push(`${orgId}|phone|${n.phone8}`)
  if (n.email) out.push(`${orgId}|email|${n.email}`)
  if (n.social) out.push(`${orgId}|${n.social.kind}|${n.social.id}`)
  return out.sort()
}

/** Association durable active : un humain a choisi cette fiche pour cet expéditeur exact (clé structurée, propre à l'espace et au canal). */
export type AliasHit = { aliasId: string; contactId: string; key: SenderKey }
export type AliasTarget = { id: string; phone: string | null; email: string | null; archived: boolean }

const ambiguousOf = (ids: string[], reason: string): MatchResult => ({ kind: "ambiguous", candidateIds: [...new Set(ids)], reason })

/**
 * Rapprochement avec associations durables. Une association ne reprend la fiche que si TOUT est vrai :
 * elle vient d'un choix humain (elle existe, active), sa clé est exactement celle de l'expéditeur du canal, la fiche est active,
 * aucune autre association du même message ne désigne une autre fiche, aucune autre clé du message ne désigne une autre fiche,
 * et aucune autre clé du message ne contredit le contenu de la fiche. Sinon, le résultat est celui du rapprochement normal
 * (donc « ambigu » dès qu'il y a plusieurs fiches). Une association ne crée jamais de fiche et ne choisit jamais « au hasard ».
 */
export function decideWithAliases(keys: MatchKeys, channel: string, candidates: Candidate[], aliases: AliasHit[], targets: AliasTarget[]): MatchResult & { via?: "alias" } {
  const normal = decideMatch(keys, candidates)
  const primary = senderKeyOf(channel, keys)
  if (!primary) return normal
  const hit = aliases.find((x) => sameKey(x.key, primary))
  if (!hit) return normal
  const target = targets.find((t) => t.id === hit.contactId)
  if (!target || target.archived) return normal // fiche archivée : l'association est ignorée, le cas reste à vérifier

  // Une autre association (autre clé du même message) désigne une autre fiche active.
  for (const x of aliases) {
    if (x === hit || x.contactId === target.id) continue
    const t = targets.find((y) => y.id === x.contactId)
    if (t && !t.archived) return ambiguousOf([target.id, t.id], "deux associations mémorisées désignent des fiches différentes")
  }

  // Une autre clé du message (autre que celle de l'association) désigne une autre fiche.
  const n = normalizeKeys(keys)
  const primaryHit: Hit = channel === "WhatsApp" ? "phone" : channel === "E-mail" ? "email" : "social"
  const others = candidates.filter((c) => !c.archived && c.id !== target.id && hitsOf(n, c).some((h) => h !== primaryHit))
  if (others.length > 0) return ambiguousOf([target.id, ...others.map((c) => c.id)], "une autre clé du message désigne une autre fiche")

  // Une autre clé du message contredit le contenu de la fiche choisie.
  if (n.phone8 && primaryHit !== "phone" && phone8Of(target.phone) && phone8Of(target.phone) !== n.phone8) return ambiguousOf([target.id], "le numéro du message diffère de celui de la fiche choisie")
  if (n.email && primaryHit !== "email" && target.email?.trim() && target.email.trim().toLowerCase() !== n.email) return ambiguousOf([target.id], "l'e-mail du message diffère de celui de la fiche choisie")

  return { kind: "unique", id: target.id, via: "alias" }
}

export type Resolution = { kind: "unique"; id: string; via?: "alias" } | { kind: "created"; id: string } | { kind: "ambiguous"; candidateIds: string[]; reason: string }

export type ResolveDeps<TContext> = {
  /** Exécute `run` en tenant les verrous donnés (dans la base : une transaction avec des verrous consultatifs). */
  withLocks: <TResult>(lockKeys: string[], run: (ctx: TContext) => Promise<TResult>) => Promise<TResult>
  find: (ctx: TContext) => Promise<Candidate[]>
  create: (ctx: TContext) => Promise<string>
  /** Associations durables actives pour les clés du message, et les fiches qu'elles désignent (même espace). Facultatif. */
  aliases?: (ctx: TContext) => Promise<{ aliases: AliasHit[]; targets: AliasTarget[] }>
}

/** Retrouve la fiche, ou la crée si aucune ne correspond, ou signale l'ambiguïté. Recherche et création sont sous le même verrou. */
export async function resolveOrCreate<TContext>(orgId: string, keys: MatchKeys, deps: ResolveDeps<TContext>, channel?: string): Promise<Resolution> {
  return deps.withLocks(lockKeysFor(orgId, keys), async (ctx) => {
    const candidates = await deps.find(ctx)
    const al = channel && deps.aliases ? await deps.aliases(ctx) : null
    const r: MatchResult & { via?: "alias" } = al && channel ? decideWithAliases(keys, channel, candidates, al.aliases, al.targets) : decideMatch(keys, candidates)
    if (r.kind === "unique") return r.via ? { kind: "unique", id: r.id, via: r.via } : { kind: "unique", id: r.id }
    if (r.kind === "ambiguous") return r
    return { kind: "created", id: await deps.create(ctx) }
  })
}
