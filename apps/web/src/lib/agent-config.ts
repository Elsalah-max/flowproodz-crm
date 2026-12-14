// Agent : modèles, tarifs, modes d'autonomie, heures de bureau. Aucun code serveur ici (utilisé aussi par l'interface).

/** Modèle rapide et peu coûteux pour l'essentiel ; modèle plus puissant pour le travail difficile (devis, analyses). */
export const MODEL_FAST = "gpt-5-mini"
export const MODEL_SMART = "gpt-5"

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
