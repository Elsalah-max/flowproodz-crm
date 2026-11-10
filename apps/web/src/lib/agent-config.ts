// Agent : modèles, tarifs, modes d'autonomie, heures de bureau. Aucun code serveur ici (utilisé aussi par l'interface).

/** Modèle rapide et peu coûteux pour l'essentiel ; modèle plus puissant pour le travail difficile (devis, analyses). */
export const MODEL_FAST = "claude-haiku-5-5"
export const MODEL_SMART = "claude-sonnet-5-5"

/** Tarifs Anthropic en dollars par million de jetons (documentation officielle, novembre 2026). */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  // Haiku 5.5 : 0,10 $ / 0,50 $ (prompt ≤ 100K jetons) ; cache estimé à 0,1× (lecture) et 1,25× (écriture) du prix d'entrée.
  [MODEL_FAST]: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  [MODEL_SMART]: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
}

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number }

/** Coût estimé d'un appel, en dollars. */
export function costUsd(model: string, u: Usage) {
  const p = PRICES[model] ?? PRICES[MODEL_SMART]!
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
