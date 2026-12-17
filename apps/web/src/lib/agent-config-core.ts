// CŒUR DE LA CONFIGURATION CONVERSATIONNELLE : règles pures (aucune base, aucun réseau) qui décident ce qui peut être écrit,
// avec quel statut, ce qui reste à demander, ce qui est contradictoire ou invérifié, et ce qui autorise une activation.
// Le formulaire et la conversation passent par ces mêmes fonctions : ils modifient donc exactement la même configuration structurée.

import { LANGUAGES, SECTORS, TONES } from "./agent-profile.ts"
import type { Sector } from "./agent-profile.ts"
import { CONFIG_GROUPS, configFields, isCommercialKey, isPrivateKey } from "./agent-config-fields.ts"
import type { ConfigField, ConfigGroup } from "./agent-config-fields.ts"

type L = { fr: string; en: string }

// ---------------------------------------------------------------------------
// Statuts et états
// ---------------------------------------------------------------------------

/** Statut d'un champ, affiché tel quel dans le formulaire et le récapitulatif. */
export const FIELD_STATUSES = ["confirme", "propose", "incomplet", "a_verifier", "interdit"] as const
export type FieldStatus = (typeof FIELD_STATUSES)[number]

export const FIELD_STATUS_LABELS: Record<FieldStatus, L> = {
  confirme: { fr: "Confirmé par le client", en: "Confirmed by the client" },
  propose: { fr: "Proposé par l'Agent", en: "Proposed by the Agent" },
  incomplet: { fr: "Incomplet", en: "Incomplete" },
  a_verifier: { fr: "À vérifier", en: "To check" },
  interdit: { fr: "Interdit ou privé", en: "Forbidden or private" },
}

/** D'où vient la valeur : sert à l'historique et au statut. */
export const CONFIG_SOURCES = ["conversation", "formulaire", "agent", "import", "revue"] as const
export type ConfigSource = (typeof CONFIG_SOURCES)[number]

export const SOURCE_LABELS: Record<ConfigSource, L> = {
  conversation: { fr: "Conversation", en: "Conversation" },
  formulaire: { fr: "Formulaire", en: "Form" },
  agent: { fr: "Agent", en: "Agent" },
  import: { fr: "Scan du site", en: "Website scan" },
  revue: { fr: "Vérification périodique", en: "Periodic review" },
}

/** Cycle de vie de la configuration. Aucune activation automatique : il faut un passage explicite par « valide ». */
export const CONFIG_STATES = ["brouillon", "a_verifier", "valide", "actif", "archive"] as const
export type ConfigState = (typeof CONFIG_STATES)[number]

export const CONFIG_STATE_LABELS: Record<ConfigState, L> = {
  brouillon: { fr: "Brouillon", en: "Draft" },
  a_verifier: { fr: "À vérifier", en: "To check" },
  valide: { fr: "Validé", en: "Validated" },
  actif: { fr: "Actif", en: "Active" },
  archive: { fr: "Archivé", en: "Archived" },
}

/** Transitions permises. `actif` ne s'atteint QUE depuis `valide`, et jamais par une écriture de champ. */
const TRANSITIONS: Record<ConfigState, ConfigState[]> = {
  brouillon: ["a_verifier", "valide", "archive"],
  a_verifier: ["valide", "brouillon", "archive"],
  valide: ["actif", "a_verifier", "archive"],
  actif: ["a_verifier", "archive"],
  archive: ["brouillon"],
}

export const canTransition = (from: ConfigState, to: ConfigState) => TRANSITIONS[from].includes(to)

/**
 * État après une modification de champ. Une configuration VALIDÉE retombe « à vérifier » (elle n'est plus valable telle quelle) ;
 * une configuration ACTIVE n'est jamais coupée par une simple modification (on ne casse pas un Agent en production) :
 * le changement est signalé, le client décide de réactiver ou non.
 */
export const stateAfterChange = (state: ConfigState): ConfigState => (state === "valide" ? "a_verifier" : state)

// ---------------------------------------------------------------------------
// Configuration structurée (le formulaire et la conversation écrivent ici)
// ---------------------------------------------------------------------------

export type ConfigOffer = { name: string; price: string; description: string }
export type ConfigFaq = { q: string; a: string }

export type ConfigSnapshot = {
  sector: Sector | null
  answers: Record<string, string>
  tone: string
  languages: string[]
  offers: ConfigOffer[]
  faq: ConfigFaq[]
  summary: string | null
  summaryValidated: boolean
}

export type FieldMeta = { status: FieldStatus; source: ConfigSource; updatedAt: string; confirmedAt: string | null }
export type StatusMap = Record<string, FieldMeta>

export const emptyConfig = (): ConfigSnapshot => ({ sector: null, answers: {}, tone: "vous_chaleureux", languages: ["fr"], offers: [], faq: [], summary: null, summaryValidated: false })

/** Texte nettoyé : caractère nul retiré (PostgreSQL le refuse), espaces compactés, longueur bornée. */
export function normalizeText(raw: string, max = 3000): string {
  return String(raw ?? "")
    .split("\u0000")
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
}

/** Comparaison « même information ? » : insensible à la casse, aux accents, aux espaces et à la ponctuation. */
export function sameValue(a: string, b: string): boolean {
  const fold = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      // « 9 h » et « 9h » sont la même heure : un chiffre collé à son unité s'écrit sans espace.
      .replace(/(\d)\s+([a-z])/g, "$1$2")
      .trim()
  return fold(a) === fold(b)
}

/** Valeur d'un champ telle qu'affichée (les langues sont stockées en liste, le reste en texte). */
export function readFieldValue(config: ConfigSnapshot, field: ConfigField): string {
  if (field.store === "sector") return config.sector ?? ""
  if (field.store === "tone") return config.tone
  if (field.store === "languages") return config.languages.join(", ")
  return config.answers[field.key] ?? ""
}

const CHOICE_VALUES: Record<string, readonly string[]> = { sector: SECTORS, tone: TONES, languages: LANGUAGES }

/** Normalise et valide une valeur reçue pour un champ. `null` = valeur inutilisable (jamais écrite). */
export function coerceValue(field: ConfigField, raw: string): string | null {
  const text = normalizeText(raw, field.kind === "long" ? 3000 : 500)
  if (!text) return null
  if (field.store === "languages") {
    const wanted = text
      .split(/[,\s;|/]+/)
      .map((x) => x.toLowerCase().trim())
      .filter(Boolean)
    const kept = LANGUAGES.filter((x) => wanted.includes(x) || wanted.some((w) => w.startsWith(x)))
    return kept.length ? kept.join(", ") : null
  }
  const allowed = CHOICE_VALUES[field.key]
  if (allowed) return allowed.includes(text) ? text : null
  return text
}

// ---------------------------------------------------------------------------
// Application des mises à jour proposées par l'Agent
// ---------------------------------------------------------------------------

export type RawUpdate = { key: string; value: string; explicit?: boolean; confidence?: string }

export type AppliedUpdate = { key: string; field: ConfigField; oldValue: string; newValue: string; status: FieldStatus; source: ConfigSource; contradiction: boolean }

export type RejectReason = "inconnu" | "vide" | "invalide" | "commercial_non_confirme"
export type RejectedUpdate = { key: string; reason: RejectReason }

export type ApplyResult = {
  config: ConfigSnapshot
  statuses: StatusMap
  applied: AppliedUpdate[]
  rejected: RejectedUpdate[]
}

const isExplicit = (u: RawUpdate) => u.explicit === true || u.confidence === "explicit"

/**
 * Écrit les mises à jour dans la configuration structurée.
 *
 * Règle de sécurité commerciale : une information commerciale importante (prix, devis, remise, délais, autonomie, actions autorisées,
 * conditions) n'est écrite QUE si le client l'a dite explicitement. Sinon elle est refusée et l'Agent devra poser la question :
 * on ne devine jamais une information commerciale.
 */
export function applyConfigUpdates(input: {
  config: ConfigSnapshot
  statuses: StatusMap
  updates: RawUpdate[]
  source: ConfigSource
  now?: Date
}): ApplyResult {
  const now = input.now ?? new Date()
  const stamp = now.toISOString()
  const config: ConfigSnapshot = { ...input.config, answers: { ...input.config.answers }, languages: [...input.config.languages] }
  const statuses: StatusMap = { ...input.statuses }
  const applied: AppliedUpdate[] = []
  const rejected: RejectedUpdate[] = []
  const catalog = configFields(config.sector)
  const byKey = new Map(catalog.map((f) => [f.key, f]))

  for (const update of input.updates) {
    const field = byKey.get(update.key)
    if (!field) {
      rejected.push({ key: update.key, reason: "inconnu" })
      continue
    }
    const value = coerceValue(field, update.value)
    if (value === null) {
      rejected.push({ key: update.key, reason: normalizeText(update.value) ? "invalide" : "vide" })
      continue
    }
    if (isCommercialKey(field.key) && !isExplicit(update)) {
      // Jamais deviné : on n'écrit rien et le champ reste « à vérifier » s'il contenait déjà quelque chose.
      if ((config.answers[field.key] ?? "").trim()) statuses[field.key] = { status: "a_verifier", source: input.source, updatedAt: stamp, confirmedAt: statuses[field.key]?.confirmedAt ?? null }
      rejected.push({ key: field.key, reason: "commercial_non_confirme" })
      continue
    }

    const oldValue = readFieldValue(config, field)
    const status: FieldStatus = isExplicit(update) ? "confirme" : "propose"
    const contradiction = !!oldValue.trim() && !sameValue(oldValue, value)

    if (field.store === "sector") config.sector = value as Sector
    else if (field.store === "tone") config.tone = value
    else if (field.store === "languages") config.languages = value.split(", ").filter(Boolean)
    else if (sameValue(oldValue, value) && (config.answers[field.key] ?? "") === value) {
      // Même valeur redite par le client : rien à changer, mais c'est maintenant confirmé.
    } else config.answers[field.key] = value

    statuses[field.key] = {
      status: contradiction && status === "propose" ? "a_verifier" : status,
      source: input.source,
      updatedAt: stamp,
      confirmedAt: status === "confirme" ? stamp : (statuses[field.key]?.confirmedAt ?? null),
    }
    applied.push({ key: field.key, field, oldValue, newValue: value, status: statuses[field.key]!.status, source: input.source, contradiction })
  }

  // Le secteur peut débloquer des champs de secteur : on ne touche pas aux valeurs déjà présentes.
  return { config, statuses, applied, rejected }
}

// ---------------------------------------------------------------------------
// Statuts manquants, progression, prochaines questions
// ---------------------------------------------------------------------------

/** Statut affiché pour chaque champ : déduit de la valeur quand aucun statut n'a encore été enregistré. */
export function deriveStatuses(config: ConfigSnapshot, statuses: StatusMap): StatusMap {
  const out: StatusMap = { ...statuses }
  for (const field of configFields(config.sector)) {
    const value = readFieldValue(config, field)
    if (!value.trim()) {
      if (field.required) out[field.key] = out[field.key] ?? { status: "incomplet", source: "agent", updatedAt: "", confirmedAt: null }
      continue
    }
    if (!out[field.key]) {
      // Une valeur présente sans statut n'a jamais été confirmée : elle s'affiche « proposé par l'Agent ».
      out[field.key] = { status: isPrivateKey(field.key) ? "interdit" : "propose", source: "import", updatedAt: "", confirmedAt: null }
    } else if (isPrivateKey(field.key)) out[field.key] = { ...out[field.key]!, status: "interdit" }
  }
  return out
}

export type Progress = { filled: number; total: number; pct: number; missing: string[] }

/** Avancement de l'entretien : champs requis remplis, et ce qu'il reste à demander. */
export function configProgress(config: ConfigSnapshot, statuses?: StatusMap): Progress {
  const fields = configFields(config.sector)
  const required = fields.filter((f) => f.required)
  const missing = required.filter((f) => !readFieldValue(config, f).trim() && statuses?.[f.key]?.status !== "interdit").map((f) => f.key)
  const total = required.length
  const filled = total - missing.length
  const optional = fields.filter((f) => !f.required)
  const optionalFilled = optional.filter((f) => readFieldValue(config, f).trim()).length
  // Les champs facultatifs comptent aussi (à poids moindre) : la barre progresse pendant tout l'entretien.
  const totalAll = total + optional.length
  const filledAll = filled + optionalFilled
  return { filled: filledAll, total: totalAll, pct: totalAll ? Math.round((filledAll / totalAll) * 100) : 0, missing }
}

/**
 * Prochaines questions à poser : jamais toutes d'un coup. Priorité aux champs requis manquants, puis aux champs vides
 * dans l'ordre de progression du secteur. Les clés déjà posées et laissées de côté ne sont pas répétées.
 */
export function nextQuestions(config: ConfigSnapshot, opts: { asked?: readonly string[]; max?: number; only?: readonly string[] } = {}): ConfigField[] {
  const max = opts.max ?? 2
  const skip = new Set(opts.asked ?? [])
  const fields = opts.only ? configFields(config.sector).filter((f) => opts.only!.includes(f.key)) : configFields(config.sector)
  const empty = fields.filter((f) => !readFieldValue(config, f).trim() && !skip.has(f.key))
  const required = empty.filter((f) => f.required)
  const optional = empty.filter((f) => !f.required)
  return [...required, ...optional].slice(0, max)
}

// ---------------------------------------------------------------------------
// Récapitulatif avant validation
// ---------------------------------------------------------------------------

export type RecapItem = { key: string; label: string; value: string; status: FieldStatus; private: boolean }
export type RecapSection = { group: ConfigGroup; title: string; items: RecapItem[] }

/**
 * Récapitulatif regroupé (identité, services, horaires, prix, ton, langues, règles, informations interdites,
 * actions autorisées, actions à valider, transfert à un humain), chaque ligne portant son statut.
 */
export function buildRecap(config: ConfigSnapshot, lang: "fr" | "en", stored: StatusMap = {}): RecapSection[] {
  const statuses = deriveStatuses(config, stored)
  const sections: RecapSection[] = []
  for (const group of CONFIG_GROUPS) {
    const items: RecapItem[] = []
    for (const field of configFields(config.sector).filter((f) => f.group === group)) {
      const value = readFieldValue(config, field)
      const meta = statuses[field.key]
      const status: FieldStatus = isPrivateKey(field.key) && value.trim() ? "interdit" : (meta?.status ?? "incomplet")
      items.push({ key: field.key, label: field.label[lang], value, status, private: isPrivateKey(field.key) })
    }
    if (group === "services" && config.offers.some((o) => o.name.trim())) {
      for (const [i, o] of config.offers.filter((x) => x.name.trim()).entries())
        items.push({ key: `offer_${i}`, label: o.name, value: [o.price, o.description].filter(Boolean).join(" — "), status: "confirme", private: false })
    }
    if (items.length) sections.push({ group, title: GROUP_TITLE[group][lang], items })
  }
  return sections
}

const GROUP_TITLE: Record<ConfigGroup, L> = {
  identite: { fr: "Identité", en: "Identity" },
  services: { fr: "Services et produits", en: "Services and products" },
  horaires: { fr: "Horaires", en: "Hours" },
  prix: { fr: "Prix et règles de devis", en: "Prices and quote rules" },
  ton: { fr: "Ton et langues", en: "Tone and languages" },
  regles: { fr: "Règles, actions et transfert à un humain", en: "Rules, actions and human hand-off" },
}

// ---------------------------------------------------------------------------
// Santé de la configuration
// ---------------------------------------------------------------------------

export const STALE_DAYS = 180
export const RECENT_DAYS = 7

export type ConfigChange = { fieldKey: string; oldValue: string; newValue: string; source: ConfigSource; authorName: string | null; confirmed: boolean; createdAt: string }

export type ConfigHealth = {
  incomplete: string[]
  stale: string[]
  contradictions: string[]
  neverConfirmed: string[]
  recentChanges: ConfigChange[]
}

const daysBetween = (from: string | Date, now: Date) => (now.getTime() - new Date(from).getTime()) / 86_400_000

/** Ce que l'Agent doit signaler clairement au client (champs incomplets, informations anciennes, contradictions, valeurs jamais confirmées, changements récents). */
export function configHealth(config: ConfigSnapshot, statuses: StatusMap, changes: ConfigChange[], now = new Date()): ConfigHealth {
  const derived = deriveStatuses(config, statuses)
  const fields = configFields(config.sector)
  const incomplete = fields.filter((f) => f.required && !readFieldValue(config, f).trim()).map((f) => f.key)
  const stale: string[] = []
  const contradictions: string[] = []
  const neverConfirmed: string[] = []
  for (const field of fields) {
    const meta = derived[field.key]
    if (!meta) continue
    const value = readFieldValue(config, field).trim()
    if (!value) continue
    if (meta.status === "a_verifier") contradictions.push(field.key)
    if (meta.status === "propose") neverConfirmed.push(field.key)
    if (meta.updatedAt && daysBetween(meta.updatedAt, now) > STALE_DAYS) stale.push(field.key)
  }
  const recentChanges = changes.filter((c) => daysBetween(c.createdAt, now) <= RECENT_DAYS)
  return { incomplete, stale, contradictions, neverConfirmed, recentChanges }
}

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

export type ActivationCheck = { ok: boolean; reasons: string[] }

/**
 * Peut-on activer ? Il faut : tous les champs requis remplis, aucune information commerciale encore non confirmée,
 * et un récapitulatif explicitement validé par le client. Une nouvelle configuration ne s'active jamais seule.
 */
export function canActivate(config: ConfigSnapshot, statuses: StatusMap): ActivationCheck {
  const derived = deriveStatuses(config, statuses)
  const reasons: string[] = []
  const missing = configFields(config.sector)
    .filter((f) => f.required && !readFieldValue(config, f).trim())
    .map((f) => f.key)
  if (missing.length) reasons.push("champs_requis")
  const unconfirmed = configFields(config.sector)
    .filter((f) => isCommercialKey(f.key) && readFieldValue(config, f).trim() && derived[f.key]?.status === "propose")
    .map((f) => f.key)
  if (unconfirmed.length) reasons.push("commercial_non_confirme")
  if (!config.summaryValidated) reasons.push("recapitulatif_non_valide")
  return { ok: reasons.length === 0, reasons }
}

// ---------------------------------------------------------------------------
// Qualité des réponses de l'assistant
// ---------------------------------------------------------------------------

const SELF_INTRO = /^(?:(?:bonjour|salut|bonsoir|hello|salam)[,!.\s]*)?(?:je suis|moi c'est|ici(?: c'est)?)\s+(?:l['’]agent|votre agent|assistant|[A-ZÀ-ÖØ-Þ][\wÀ-ÿ'’-]*)(?:[^.!?]*[.!?]\s*)/i

/** Compte les phrases (une question compte pour une phrase). */
export function countSentences(text: string): number {
  return text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0).length
}

/**
 * Réponse courte et sans répétition : au plus `maxSentences` phrases (une question simple se répond en 1 à 3 phrases),
 * présentation de l'Agent retirée quand elle a déjà été faite, pas de longs paragraphes inutiles.
 */
export function enforceReplyQuality(text: string, opts: { maxSentences?: number; maxChars?: number; alreadyIntroduced?: boolean } = {}): string {
  const maxSentences = opts.maxSentences ?? 3
  let out = String(text ?? "")
    .split("\u0000")
    .join("")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  if (opts.alreadyIntroduced) out = out.replace(SELF_INTRO, "")
  out = out.replace(/[ \t]{2,}/g, " ")
  const sentences = out.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0)
  if (sentences.length > maxSentences) out = sentences.slice(0, maxSentences).join(" ").trim()
  const maxChars = opts.maxChars ?? 700
  if (out.length > maxChars) out = `${out.slice(0, maxChars - 1).trimEnd()}…`
  return out.trim()
}

/** L'Agent a-t-il déjà dit bonjour dans cette conversation ? (évite de répéter sa présentation) */
export function alreadyGreeted(history: readonly { role: string; content: string }[]): boolean {
  return history.some((m) => m.role === "assistant" && /\b(bonjour|salut|bonsoir|hello|salam)\b/i.test(m.content))
}
