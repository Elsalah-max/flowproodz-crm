// Factures récurrentes : fréquences et calcul des dates (partagé navigateur / serveur).

export const RECURRENCE_INTERVALS = [1, 3, 6, 12] as const
export type RecurrenceInterval = (typeof RECURRENCE_INTERVALS)[number]
export const RECURRENCE_MODES = ["draft", "send"] as const
export type RecurrenceMode = (typeof RECURRENCE_MODES)[number]
export type RecurrenceStatus = "active" | "paused" | "ended"

const pad = (n: number) => String(n).padStart(2, "0")

/** Date + n mois, en gardant le jour d'origine (le 31 devient le dernier jour des mois plus courts). */
export function addMonthsAnchored(isoDate: string, months: number, anchorDay: number) {
  const [y, m] = isoDate.split("-").map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${pad(nm)}-${pad(Math.min(anchorDay, last))}`
}

/** Première échéance à partir d'aujourd'hui (utilisée à la reprise : les périodes manquées ne sont pas rattrapées). */
export function firstDateFrom(nextDate: string, intervalMonths: number, anchorDay: number, today: string) {
  let d = nextDate
  for (let i = 0; i < 600 && d < today; i++) d = addMonthsAnchored(d, intervalMonths, anchorDay)
  return d
}

/** Montant ramené au mois (revenu récurrent mensuel). */
export const monthlyShare = (amount: number, intervalMonths: number) => amount / Math.max(1, intervalMonths)
