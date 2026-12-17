// CATALOGUE DES CHAMPS DE CONFIGURATION DE L'AGENT : une seule description des champs, partagée par le formulaire
// (écran « Former »), l'assistant conversationnel et le récapitulatif. Aucun code serveur ici : utilisable des deux côtés.
//
// Ajouter un champ = l'ajouter ici (plus, si besoin, une question de secteur dans agent-profile.ts). Rien d'existant n'est retiré :
// les questions déjà posées dans GENERAL_QUESTIONS et SECTOR_QUESTIONS sont reprises telles quelles.

import { GENERAL_QUESTIONS, SECTOR_QUESTIONS, LANGUAGES, LANGUAGE_LABELS, SECTORS, SECTOR_LABELS, TONES, TONE_LABELS } from "./agent-profile.ts"
import type { Question, Sector } from "./agent-profile.ts"

type L = { fr: string; en: string }

/** Regroupement des champs, dans l'ordre où l'Agent les aborde (progression de l'entretien et du récapitulatif). */
export const CONFIG_GROUPS = ["identite", "services", "horaires", "prix", "ton", "regles"] as const
export type ConfigGroup = (typeof CONFIG_GROUPS)[number]

export const GROUP_LABELS: Record<ConfigGroup, L> = {
  identite: { fr: "Identité", en: "Identity" },
  services: { fr: "Services et produits", en: "Services and products" },
  horaires: { fr: "Horaires et disponibilité", en: "Hours and availability" },
  prix: { fr: "Prix, devis et remises", en: "Prices, quotes and discounts" },
  ton: { fr: "Ton et langues", en: "Tone and languages" },
  regles: { fr: "Règles et transfert à un humain", en: "Rules and human hand-off" },
}

/** Où la valeur est réellement rangée : le formulaire et la conversation écrivent donc exactement au même endroit. */
export type ConfigStore = "answers" | "tone" | "languages" | "sector"

export type ConfigChoice = { value: string; label: L }

export type ConfigField = {
  key: string
  group: ConfigGroup
  /** Libellé du champ dans le formulaire et le récapitulatif. */
  label: L
  hint?: L
  /** La question que l'Agent pose au client pour obtenir ce champ. */
  question: L
  kind: "text" | "long" | "enum" | "multi"
  store: ConfigStore
  choices?: ConfigChoice[]
  /** Champ dont l'absence empêche une activation sereine (jamais deviné par l'Agent). */
  required?: boolean
  /** Information commerciale importante : l'Agent ne l'écrit JAMAIS sans que le client l'ait dite explicitement. */
  commercial?: boolean
  /** Information interdite ou privée : l'Agent la connaît mais ne la communique jamais à un client. */
  private?: boolean
  /** Question posée seulement pour ces secteurs (sinon, à toutes les entreprises). */
  sectors?: Sector[]
  /** Rang d'abord dans son groupe (petit = d'abord). */
  rank?: number
}

const l = (fr: string, en: string): L => ({ fr, en })

const field = (f: ConfigField): ConfigField => f

// ---------------------------------------------------------------------------
// Champs ajoutés (aucun champ existant n'est supprimé : ils s'ajoutent aux questions déjà posées)
// ---------------------------------------------------------------------------

/**
 * Questions nouvelles demandées par le parcours de configuration conversationnelle et qui n'existaient pas.
 * Toutes sont facultatives : la note de complétude déjà affichée aux clients ne baisse donc jamais.
 */
export const EXTRA_QUESTIONS: ConfigField[] = [
  field({
    key: "availability_mode",
    group: "horaires",
    label: l("Disponibilité", "Availability"),
    hint: l("24 h/24 ou seulement sur vos horaires d'ouverture ?", "Around the clock or only during your opening hours?"),
    question: l("Êtes-vous joignables 24 h/24 ou seulement sur vos horaires d'ouverture ?", "Are you reachable around the clock or only during your opening hours?"),
    kind: "enum",
    store: "answers",
    choices: [
      { value: "24h", label: l("24 h/24, 7 j/7", "Around the clock, 7 days a week") },
      { value: "horaires", label: l("Seulement sur mes horaires", "Only during my opening hours") },
    ],
    rank: 5,
  }),
  field({
    key: "greeting",
    group: "ton",
    label: l("Façon de saluer", "How to greet"),
    hint: l("Ex. : « Bonjour et bienvenue chez … ».", "E.g. “Hello and welcome to …”."),
    question: l("Comment voulez-vous que l'Agent salue vos clients ?", "How would you like the Agent to greet your clients?"),
    kind: "text",
    store: "answers",
    rank: 1,
  }),
  field({
    key: "reply_style",
    group: "ton",
    label: l("Manière de répondre", "Reply style"),
    hint: l("Ex. : réponses courtes, une question à la fois, jamais de longs paragraphes.", "E.g. short replies, one question at a time, never long paragraphs."),
    question: l("Comment doit-il répondre : court, détaillé, une question à la fois ?", "How should it reply: short, detailed, one question at a time?"),
    kind: "text",
    store: "answers",
    rank: 2,
  }),
  field({
    key: "services_list",
    group: "services",
    label: l("Services et produits proposés", "Services and products offered"),
    hint: l("En une liste simple : l'Agent s'en sert pour comprendre une demande.", "A simple list: the Agent uses it to understand a request."),
    question: l("Quels services ou produits proposez-vous ?", "Which services or products do you offer?"),
    kind: "long",
    store: "answers",
    rank: 90,
  }),
  field({
    key: "price_rules",
    group: "prix",
    label: l("Prix et règles de devis", "Prices and quote rules"),
    hint: l("Ex. : les prix sont sur devis ; un devis est envoyé sous 48 h ; les tarifs affichés sont HT.", "E.g. prices are quote-only; a quote is sent within 48 h; listed prices exclude tax."),
    question: l("Comment fixez-vous vos prix, et comment se passe un devis ?", "How do you set your prices, and how does a quote work?"),
    kind: "long",
    store: "answers",
    commercial: true,
    rank: 1,
  }),
  field({
    key: "discount_policy",
    group: "prix",
    label: l("Remises autorisées ou interdites", "Discounts allowed or forbidden"),
    hint: l("Ex. : aucune remise sans mon accord ; 5 % au-delà de 3 mois.", "E.g. no discount without my approval; 5% beyond 3 months."),
    question: l("Quelles remises l'Agent peut-il accorder, et lesquelles sont interdites ?", "Which discounts may the Agent grant, and which are forbidden?"),
    kind: "long",
    store: "answers",
    commercial: true,
    rank: 2,
  }),
  field({
    key: "lead_times",
    group: "prix",
    label: l("Délais", "Lead times"),
    hint: l("Ex. : livraison en 48 h, devis sous 24 h ouvrées.", "E.g. delivery within 48 h, quote within one working day."),
    question: l("Quels sont vos délais habituels (devis, livraison, exécution) ?", "What are your usual lead times (quote, delivery, completion)?"),
    kind: "text",
    store: "answers",
    commercial: true,
    rank: 3,
  }),
  field({
    key: "forbidden_info",
    group: "regles",
    label: l("Informations interdites ou privées", "Forbidden or private information"),
    hint: l("Ce que l'Agent ne doit jamais communiquer : marges, coordonnées internes, noms de clients…", "What the Agent must never disclose: margins, internal contacts, client names…"),
    question: l("Y a-t-il des informations que l'Agent ne doit jamais communiquer ?", "Is there information the Agent must never disclose?"),
    kind: "long",
    store: "answers",
    private: true,
    rank: 1,
  }),
  field({
    key: "autonomy_level",
    group: "regles",
    label: l("Niveau d'autonomie", "Autonomy level"),
    hint: l("Ce que l'Agent peut faire seul, et ce qu'il vous soumet d'abord.", "What the Agent may do alone, and what it submits to you first."),
    question: l("Quel niveau d'autonomie voulez-vous lui donner : répondre seul, préparer puis vous faire valider, ou ne rien envoyer ?", "What autonomy do you want: reply alone, prepare and wait for your approval, or never send?"),
    kind: "enum",
    store: "answers",
    commercial: true,
    choices: [
      { value: "auto", label: l("Répondre seul aux questions courantes", "Answer everyday questions alone") },
      { value: "validation", label: l("Préparer, puis me faire valider", "Prepare, then ask me to approve") },
      { value: "manual", label: l("Ne rien envoyer sans moi", "Never send without me") },
    ],
    rank: 2,
  }),
  field({
    key: "allowed_actions",
    group: "regles",
    label: l("Actions autorisées", "Allowed actions"),
    hint: l("Ex. : créer un rendez-vous, envoyer un devis, relancer un client.", "E.g. book an appointment, send a quote, follow up with a client."),
    question: l("Quelles actions l'Agent peut-il faire de lui-même ?", "Which actions may the Agent take on its own?"),
    kind: "long",
    store: "answers",
    commercial: true,
    rank: 3,
  }),
  field({
    key: "approval_actions",
    group: "regles",
    label: l("Actions qui demandent votre validation", "Actions needing your approval"),
    hint: l("Ex. : toute remise, tout devis au-delà de 5 000 TND, tout engagement de date.", "E.g. any discount, any quote above 5,000, any date commitment."),
    question: l("Quelles actions doit-il vous soumettre avant de les faire ?", "Which actions must it submit to you before doing them?"),
    kind: "long",
    store: "answers",
    commercial: true,
    rank: 4,
  }),
]

// ---------------------------------------------------------------------------
// Ordre de progression de l'entretien
// ---------------------------------------------------------------------------

/** Groupe et rang des questions déjà existantes, pour que la conversation les aborde dans un ordre logique. */
const EXISTING_PLACEMENT: Record<string, { group: ConfigGroup; rank: number; question?: L }> = {
  activity: { group: "identite", rank: 2, question: l("Décrivez-moi votre entreprise en quelques phrases.", "Describe your business in a few sentences.") },
  customers: { group: "identite", rank: 3, question: l("Qui sont vos clients ?", "Who are your clients?") },
  zones: { group: "identite", rank: 4, question: l("Dans quelles villes ou régions travaillez-vous ?", "Which cities or regions do you work in?") },
  contact: { group: "identite", rank: 5, question: l("Quelle adresse, quel téléphone et quel site web dois-je donner à vos clients ?", "Which address, phone and website should I give your clients?") },
  hours: { group: "horaires", rank: 1, question: l("Quels sont vos horaires d'ouverture ?", "What are your opening hours?") },
  appt_hours: { group: "horaires", rank: 6 },
  appt_duration: { group: "horaires", rank: 7 },
  appt_modes: { group: "horaires", rank: 8 },
  appt_link: { group: "horaires", rank: 9 },
  appt_address: { group: "horaires", rank: 10 },
  sales_process: { group: "prix", rank: 4, question: l("Comment se passe une vente, du premier contact au paiement ?", "How does a sale go, from first contact to payment?") },
  conditions: { group: "prix", rank: 5 },
  brand_style: { group: "ton", rank: 3 },
  brand_signature: { group: "ton", rank: 4 },
  brand_forbidden: { group: "regles", rank: 6 },
  never: { group: "regles", rank: 5, question: l("Que ne devez-vous jamais dire ou promettre à un client ?", "What must you never say or promise a client?") },
  handoff: { group: "regles", rank: 7, question: l("Dans quelles situations faut-il passer la main à un humain ?", "In which situations should a human take over?") },
}

const placementOf = (key: string) => EXISTING_PLACEMENT[key] ?? { group: "services" as ConfigGroup, rank: 50 }

const toConfigField = (q: Question): ConfigField => {
  const p = placementOf(q.key)
  return {
    key: q.key,
    group: p.group,
    label: q.label,
    ...(q.hint ? { hint: q.hint } : {}),
    question: p.question ?? { fr: `${q.label.fr.replace(/\s*\?$/, "")} ?`, en: `${q.label.en.replace(/\s*\?$/, "")}?` },
    kind: q.long ? "long" : "text",
    store: "answers",
    ...(q.required ? { required: true } : {}),
    rank: p.rank,
  }
}

/** Champs « réglages » qui ne sont pas des questions de fiche mais font partie de la configuration. */
const META_FIELDS: ConfigField[] = [
  field({
    key: "sector",
    group: "identite",
    label: l("Secteur d'activité", "Business sector"),
    question: l("Quel est votre secteur d'activité ?", "What is your business sector?"),
    kind: "enum",
    store: "sector",
    choices: SECTORS.map((s) => ({ value: s, label: SECTOR_LABELS[s] })),
    required: true,
    rank: 1,
  }),
  field({
    key: "tone",
    group: "ton",
    label: l("Ton de communication", "Tone of voice"),
    question: l("Quel ton dois-je employer avec vos clients ?", "What tone should I use with your clients?"),
    kind: "enum",
    store: "tone",
    choices: TONES.map((x) => ({ value: x, label: TONE_LABELS[x] })),
    rank: 0,
  }),
  field({
    key: "languages",
    group: "ton",
    label: l("Langues", "Languages"),
    question: l("Dans quelles langues devez-vous répondre ?", "In which languages should you reply?"),
    kind: "multi",
    store: "languages",
    choices: LANGUAGES.map((x) => ({ value: x, label: LANGUAGE_LABELS[x] })),
    rank: 5,
  }),
]

const byOrder = (a: ConfigField, b: ConfigField) => CONFIG_GROUPS.indexOf(a.group) - CONFIG_GROUPS.indexOf(b.group) || (a.rank ?? 50) - (b.rank ?? 50) || a.key.localeCompare(b.key)

/** Tous les champs de configuration pour un secteur donné, dans l'ordre où l'Agent les aborde. */
export function configFields(sector: Sector | null): ConfigField[] {
  const existing = GENERAL_QUESTIONS.map(toConfigField)
  const sectorQs = (sector ? SECTOR_QUESTIONS[sector] : []).map(toConfigField).map((f) => ({ ...f, rank: (f.rank ?? 50) - 50 }))
  const all = [...META_FIELDS, ...existing, ...sectorQs, ...EXTRA_QUESTIONS]
  // Un même identifiant ne peut apparaître qu'une fois (une question de secteur peut reprendre une clé générale).
  const seen = new Set<string>()
  const unique = all.filter((f) => (seen.has(f.key) ? false : (seen.add(f.key), true)))
  return unique.sort(byOrder)
}

/** Un champ par clé (tous secteurs confondus) : sert à valider une mise à jour venue de la conversation. */
export function fieldByKey(key: string, sector: Sector | null): ConfigField | undefined {
  return configFields(sector).find((f) => f.key === key)
}

/** Clés des champs commerciaux importants : jamais écrits sans que le client les ait dits explicitement. */
export const COMMERCIAL_KEYS: readonly string[] = [...new Set([...EXTRA_QUESTIONS.filter((f) => f.commercial).map((f) => f.key), "conditions", "offers", "prices", "fees", "deposit", "categories", "pricing", "quote"])]

/** Clés des informations interdites ou privées : l'Agent les connaît mais ne les communique jamais. */
export const PRIVATE_KEYS: readonly string[] = [...new Set([...EXTRA_QUESTIONS.filter((f) => f.private).map((f) => f.key), "brand_forbidden", "never"])]

export const isCommercialKey = (key: string) => COMMERCIAL_KEYS.includes(key)
export const isPrivateKey = (key: string) => PRIVATE_KEYS.includes(key)

/** Champs qu'un client doit avoir renseignés (ou explicitement laissés de côté) avant d'activer sa configuration. */
export function requiredConfigKeys(sector: Sector | null): string[] {
  return configFields(sector)
    .filter((f) => f.required)
    .map((f) => f.key)
}
