// Abonnement d'un espace client : date de fin, délai de paiement (réglable par client), puis accès coupé.
// Aucun code serveur ici : utilisé aussi par l'interface (Administration).

/** Valeurs par défaut ; chaque client a les siennes (graceDays, reminderDays), réglées dans Administration. */
export const GRACE_DAYS = 2
export const REMINDER_DAYS_BEFORE = 3
export const MONTH_CHOICES = [1, 3, 6, 12] as const

/** Date du jour à Tunis (AAAA-MM-JJ) : le jour change à minuit heure locale, pas UTC. */
export function todayTunis(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10)

export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * 86_400_000)
export const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / 86_400_000)

/** 31/01 + 1 mois = 28/02 (ou 29) : on reste dans le mois visé. */
export function addMonths(d: string, n: number): string {
  const y = Number(d.slice(0, 4))
  const m = Number(d.slice(5, 7)) - 1 + n
  const day = Number(d.slice(8, 10))
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return fromUtc(Date.UTC(y, m, Math.min(day, last)))
}

export type SubState = "unlimited" | "active" | "expiring" | "grace" | "suspended"

type OrgSub = { paidUntil: string | null; suspendedAt: Date | string | null; graceDays?: number | null; reminderDays?: number | null }

export type Subscription = {
  state: SubState
  paidUntil: string | null
  /** Jour où l'accès est (ou sera) coupé si rien n'est payé. */
  cutoff: string | null
  /** Jours restants avant la fin (négatif une fois dépassée). */
  daysLeft: number | null
  manual: boolean
  graceDays: number
  reminderDays: number
}

export function subscriptionOf(org: OrgSub, today = todayTunis()): Subscription {
  const graceDays = org.graceDays ?? GRACE_DAYS
  const reminderDays = org.reminderDays ?? REMINDER_DAYS_BEFORE
  const paidUntil = org.paidUntil
  const cutoff = paidUntil ? addDays(paidUntil, graceDays) : null
  const daysLeft = paidUntil ? daysBetween(today, paidUntil) : null
  const base = { paidUntil, cutoff, daysLeft, graceDays, reminderDays }
  if (org.suspendedAt) return { ...base, state: "suspended", manual: true }
  if (!paidUntil || !cutoff || daysLeft === null) return { ...base, state: "unlimited", paidUntil: null, cutoff: null, daysLeft: null, manual: false }
  if (today >= cutoff) return { ...base, state: "suspended", manual: false }
  if (today >= paidUntil) return { ...base, state: "grace", manual: false }
  if (daysLeft <= reminderDays) return { ...base, state: "expiring", manual: false }
  return { ...base, state: "active", manual: false }
}

export type ReminderStage = "pre" | "due" | "suspended"

/** E-mail à envoyer aujourd'hui (le plus avancé si des jours ont été manqués), ou null. */
export function reminderToSend(org: OrgSub & { lastReminder: string | null }, today = todayTunis()): ReminderStage | null {
  if (!org.paidUntil || org.suspendedAt) return null
  const sub = subscriptionOf(org, today)
  const stage: ReminderStage | null = sub.state === "suspended" ? "suspended" : sub.state === "grace" ? "due" : sub.state === "expiring" ? "pre" : null
  if (!stage) return null
  const order: ReminderStage[] = ["pre", "due", "suspended"]
  const [lastDate, lastStage] = (org.lastReminder ?? "").split(":")
  if (lastDate === org.paidUntil && lastStage && order.indexOf(lastStage as ReminderStage) >= order.indexOf(stage)) return null
  return stage
}

export const PLANS = ["essentiel", "ia"] as const
export type Plan = (typeof PLANS)[number]
