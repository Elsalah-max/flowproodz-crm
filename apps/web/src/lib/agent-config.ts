// Agent : modèles, tarifs, modes d'autonomie, heures de bureau. Aucun code serveur ici (utilisé aussi par l'interface).

/**
 * Modèles demandés par les différents chemins de l'Agent.
 *
 * Ce sont des identifiants de tâche historiques (et les identifiants OpenAI
 * utilisés si aucun moteur local n'est configuré), pas la preuve du modèle
 * finalement exécuté. Le routage de production les convertit explicitement
 * vers PRODUCTION_LOCAL_MODEL.
 */
export const MODEL_FAST = "gpt-5-mini"
export const MODEL_SMART = "gpt-5"

/** Modèle unique autorisé pour les réponses de l'Agent en production Flowproodz. */
export const PRODUCTION_LOCAL_MODEL = "qwen3.5:9b-16k"

/** Tarifs OpenAI en dollars par million de jetons (estimation à vérifier sur platform.openai.com/docs/pricing). OpenAI ne facture pas l'écriture du cache : cacheWrite reste à 0. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  [MODEL_FAST]: { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0 },
  [MODEL_SMART]: { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 0 },
}

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number }

/** Coût estimé d'un appel, en dollars (0 pour les modèles locaux comme Qwen). */
export function costUsd(model: string, u: Usage) {
  const p = PRICES[model]
  if (!p) return 0
  return (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite) / 1_000_000
}

export const REPLY_MODES = ["manual", "validation", "auto"] as const
export type ReplyMode = (typeof REPLY_MODES)[number]

export type OfficeHours = { officeStart: string; officeEnd: string; officeDays: number[] }

/** Heure et jour à Tunis (1 = lundi … 7 = dimanche). */
export function tunisClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Tunis", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1
  return { day, time: `${get("hour").replace("24", "00")}:${get("minute")}` }
}

export function isOfficeHours(h: OfficeHours, now = new Date()) {
  const { day, time } = tunisClock(now)
  return h.officeDays.includes(day) && time >= h.officeStart && time < h.officeEnd
}

/**
 * Retire le caractère « nul » (U+0000), brut ou écrit « \u0000 » dans un JSON : le modèle en glisse parfois un, et PostgreSQL REFUSE tout texte qui en contient
 * (la réponse ne serait alors jamais enregistrée ni envoyée). À appliquer à tout texte produit par le modèle avant de le lire ou de le stocker.
 */
export function stripNul(s: string): string {
  return s.split("\\u0000").join("").split(String.fromCharCode(0)).join("")
}

/** Messages qui n'appellent pas de réponse (merci, ok, emoji seul) : traités sans IA. */
export function isTrivialMessage(text: string) {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[!.?,;:\s]+/g, " ")
    .trim()
  if (!t) return true
  if (!/[\p{L}\p{N}]/u.test(t)) return true // emoji ou ponctuation seulement
  return /^(merci( beaucoup| bien)?|ok|okay|d'accord|dac|super|parfait|top|bien reçu|reçu|thanks?( you)?|thx|shukran|chokran|y3aychek|ya3tik saha|aychek|mrc|mercii+)$/.test(t)
}

/**
 * Faut-il rester silencieux devant ce message ? Un message très court (« ok », « merci », un pouce) clôt l'échange… SAUF s'il répond à une question
 * ou à une proposition de l'Agent (« votre ville de départ ? » → « ok ») : c'est alors une vraie réponse, et se taire laisserait le client sans suite.
 * `previousOutgoing` : le dernier message envoyé au client (Agent ou équipe), s'il existe.
 */
export function shouldStaySilent(lastCustomerText: string, previousOutgoing?: string | null) {
  if (!isTrivialMessage(lastCustomerText)) return false
  return !(previousOutgoing && /\?/.test(previousOutgoing))
}

/**
 * Le message est-il en dialecte (tunisien écrit en lettres latines avec des chiffres, ou lettres arabes) ?
 * Dans ce cas l'Agent utilise le modèle le plus puissant : le dialecte est bien mieux écrit et compris (comparaison faite avec le banc d'essai).
 * Faux positifs sans gravité : un mot comme « b2b » ou « 3g » ne fait que choisir le modèle le plus puissant pour cette réponse.
 */
export function isDialectMessage(text: string) {
  if (/[؀-ۿ]/.test(text)) return true
  if (/\b(chnoua|chnowa|chnou|kifech|kifeh|barcha|barsha|behi|nheb|aslema|asslema|famma|mouch|tawa|yaatik|nchallah|inchallah|sahit|brabi)\b/i.test(text)) return true
  // Chiffres utilisés comme lettres (3 = ع, 7 = ح, 9 = ق, 5 = خ…) au milieu ou au début d'un mot : mta3, 3andi, 9addech, a5or, t7eb.
  return /\b[a-z]*[a-z][235789][a-z0-9]*\b|\b[235789][a-z]+[a-z0-9]*\b/i.test(text)
}

/* ------------------------------------------------------------------ *
 * Détection de la langue du client : français, anglais, arabe, ou
 * tunisien (en lettres latines « arabizi » ou en lettres arabes).
 *
 * Heuristique déterministe, sans dépendance : sur des messages WhatsApp
 * courts, une bibliothèque statistique seule se trompe souvent (ex.
 * « 9addech el prix mta3 site web ? »), alors que les mots-outils et les
 * chiffres-lettres de l'arabizi sont très fiables.
 *
 * Le résultat n'est « confiant » que si un signal clair ressort. Un
 * message ambigu (« ok », « merci », « prix ? », un nom propre, un
 * numéro) donne « und » : c'est alors à resolveConversationLanguage de
 * reprendre la langue des messages précédents du client, plutôt que de
 * deviner — et jamais de retomber sur le français par défaut.
 * ------------------------------------------------------------------ */

export type DetectedLanguage = "fr" | "en" | "ar" | "tn-latn" | "tn-arab" | "und"

export type LanguageDetection = {
  language: DetectedLanguage
  /** true seulement si un signal clair ressort dans le texte regardé. */
  confident: boolean
  /** « message » : ce texte-ci · « history » : un message précédent · « undetermined » : rien de concluant. */
  source: "message" | "history" | "undetermined"
  /** Scores bruts par langue (indicatif, pour les tests et le débogage). */
  scores: Partial<Record<DetectedLanguage, number>>
}

export const DETECTED_LANGUAGE_LABELS: Record<Exclude<DetectedLanguage, "und">, string> = {
  fr: "français",
  en: "anglais",
  ar: "arabe",
  "tn-latn": "tunisien en lettres latines (arabizi)",
  "tn-arab": "tunisien en lettres arabes",
}

// Mots-outils / formulations caractéristiques (sans les noms communs partagés
// entre les langues : « prix », « budget », « site », « facebook »… ne départagent rien).
const FR_WORDS = new Set([
  "bonjour", "salut", "merci", "oui", "svp", "combien", "quel", "quelle", "quels", "quelles", "comment", "quand", "pourquoi",
  "voudrais", "aimerais", "cherche", "cherchez", "recherche", "suis", "sommes", "etes", "est", "sont", "avez", "avons",
  "pouvez", "pourriez", "je", "tu", "vous", "nous", "moi", "toi", "mon", "ma", "mes", "ton", "ta", "tes", "votre", "vos",
  "notre", "nos", "leur", "leurs", "le", "la", "les", "de", "des", "du", "un", "une", "et", "ou", "mais", "donc", "alors",
  "aussi", "tres", "beaucoup", "pour", "avec", "sans", "sur", "dans", "par", "chez", "vers", "entre", "avant", "apres",
  "trop", "ce", "cet", "cette", "ces", "ca", "aux", "au", "se", "sa", "son", "ses",
])
const EN_WORDS = new Set([
  "hello", "hi", "hey", "thanks", "thank", "please", "yes", "what", "when", "where", "why", "how", "would", "could", "can",
  "do", "does", "did", "are", "is", "am", "was", "were", "have", "has", "had", "you", "your", "yours", "we", "our", "ours",
  "they", "their", "he", "she", "it", "its", "i", "me", "my", "mine", "the", "an", "and", "or", "but", "so", "for", "with",
  "without", "about", "looking", "want", "wants", "need", "needs", "much", "many",
])
// Tunisien en lettres latines : vocabulaire fort (guide commercial et formes courantes).
const TN_LATIN_STRONG = new Set([
  "aslema", "asslema", "marhbe", "marhba", "chnoua", "chnowa", "chnou", "shnoua", "kifech", "kifeh", "kifesh", "barcha",
  "barsha", "behi", "nheb", "t7eb", "theb", "famma", "mouch", "mech", "tawa", "tawwa", "yaatik", "ya3tik", "essa7a",
  "nchallah", "inchallah", "sahit", "brabi", "3aychek", "aychek", "mta3", "mte3", "met3", "9addech", "qadech", "9adech",
  "b9adech", "ch7al", "chhal", "5edma", "khedma", "hedhi", "hedha", "elli", "illi", "lel", "3andi", "3andek", "3andha",
  "ma3ak", "ma3aya", "m3aya", "ena", "najjem", "tnajjem", "najem", "n3awnek", "t3awenni", "t3awen", "t9oli", "tgoli",
  "chwaya", "chouia", "sghir", "sghira", "ghali", "a9al", "7aja", "haja", "mochkel", "mouchkel", "wa9tek", "narja3lek",
  "nraj3oullek", "nlakhaslek", "bedhabt", "akther", "aktar", "soum", "kra",
])
// Signaux faibles seuls (un seul ne suffit pas : « salam » seul reste ambigu), mais qui comptent en appoint.
const TN_LATIN_WEAK = new Set(["el", "ana", "salam", "w", "fi", "bi", "men", "bin", "ken", "wala", "walla", "ala", "nta", "enti"])
// Faux positifs techniques du motif « chiffre-lettre » (le b2b / 3g d'`isDialectMessage` reste volontairement séparé).
const ARABIZI_DIGIT_EXCEPTIONS = new Set(["b2b", "3g", "4g", "5g", "2fa"])
// Tunisien en lettres arabes : marqueurs qu'on ne confond pas avec l'arabe scolaire.
const TN_ARABIC_RE = /عسلامة|عسلامه|شنوة|شنو|كيفاش|قداش|برشة|برشه|باهي|شوية|متاع|توا|تويّة|يعيشك|يعطيك الصحة|نعاونك|نرجعلك|نحددو|وقتش|علاش|شكون|هذي|هذوما|وين|فما/g

const stripAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

/** « 3andi », « 9addech », « t7eb », « mta3 » : un chiffre (3=ع, 7=ح, 9=ق, 5=خ…) au cœur d'un mot. */
function isArabiziDigitWord(token: string) {
  if (token.length < 3 || ARABIZI_DIGIT_EXCEPTIONS.has(token)) return false
  return /^[a-z]*[a-z][235789][a-z0-9]*$/.test(token) || /^[235789][a-z]{2,}[a-z0-9]*$/.test(token)
}

/** Détecte la langue d'UN texte (le dernier message du client, ou une réponse de l'Agent). */
export function detectLanguage(text: string): LanguageDetection {
  const arabicCount = (text.match(/[؀-ۿ]/g) ?? []).length
  const latinCount = (text.match(/[A-Za-zÀ-ÿ]/g) ?? []).length

  // Écriture arabe dominante : tunisien si un marqueur tunisien ressort, arabe sinon.
  // Un client qui écrit « مرحبا، كم سعر إيجار شقة؟ » reçoit de l'arabe clair, pas
  // du tunisien forcé ; « شنو الخدمات اللي عندكم ؟ » reste tunisien.
  if (arabicCount >= 2 && latinCount === 0) {
    const markers = (text.match(TN_ARABIC_RE) ?? []).length
    const language: DetectedLanguage = markers > 0 ? "tn-arab" : "ar"
    return { language, confident: true, source: "message", scores: { [language]: arabicCount + markers } }
  }

  const tokens = stripAccents(text).match(/[a-z0-9]+/g) ?? []
  let fr = 0
  let en = 0
  let tn = 0
  for (const token of tokens) {
    if (TN_LATIN_STRONG.has(token) || isArabiziDigitWord(token)) tn += 2
    else if (TN_LATIN_WEAK.has(token)) tn += 1
    if (FR_WORDS.has(token)) fr += 1
    if (EN_WORDS.has(token)) en += 1
  }
  // Accents français (« très », « à », « café »…) : signal plafonné pour ne pas
  // faire basculer un message anglais qui cite un nom (« a café in Tunis ? »).
  const accented = new Set((text.toLowerCase().match(/[\p{L}]+/gu) ?? []).filter((w) => /[àâäéèêëîïôöùûüçÿ]/i.test(w)).map(stripAccents))
  fr += Math.min(accented.size, 2)

  const scores: Partial<Record<DetectedLanguage, number>> = { fr, en, "tn-latn": tn }
  const ranked = (Object.entries(scores) as [DetectedLanguage, number][]).sort((x, y) => y[1] - x[1])
  const [top, second] = [ranked[0]!, ranked[1]!]
  if (top[1] >= 2 && top[1] > second[1]) return { language: top[0], confident: true, source: "message", scores }

  // Texte latin sans signal concluant, mais avec de vraies lettres arabes en
  // appoint (« SUV قداش ») : l'arabe départage. À l'inverse, une salutation
  // arabe au milieu d'une phrase française (« سلام, je cherche… ») reste
  // gouvernée par la langue dominante du message.
  if (arabicCount >= 3) {
    const markers = (text.match(TN_ARABIC_RE) ?? []).length
    const language: DetectedLanguage = markers > 0 ? "tn-arab" : "ar"
    return { language, confident: true, source: "message", scores: { ...scores, [language]: arabicCount + markers } }
  }
  return { language: "und", confident: false, source: "undetermined", scores }
}

/**
 * Langue de la CONVERSATION : celle du dernier message si elle est claire
 * (le client a changé de langue, on le suit) ; sinon celle du message
 * précédent le plus récent (« ok » après une conversation en anglais reste
 * de l'anglais). Sans aucun signal : « und » — jamais de français par défaut.
 */
export function resolveConversationLanguage(lastCustomerText: string, previousCustomerTexts: string[] = []): LanguageDetection {
  const own = detectLanguage(lastCustomerText)
  if (own.confident) return own
  for (let i = previousCustomerTexts.length - 1; i >= 0; i--) {
    const d = detectLanguage(previousCustomerTexts[i]!)
    if (d.confident) return { ...d, source: "history" }
  }
  return { ...own, source: "undetermined" }
}
