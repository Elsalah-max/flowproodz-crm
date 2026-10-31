const CURRENCY = (import.meta.env.VITE_CURRENCY as string | undefined) || "EUR"

const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 })
const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" })
const dateTimeFmt = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})

export const formatMoney = (value: number) => money.format(value)
export const formatDate = (value: Date | string | null | undefined) => (value ? dateFmt.format(new Date(value)) : "—")
export const formatDateTime = (value: Date | string | null | undefined) =>
  value ? dateTimeFmt.format(new Date(value)) : "—"

/** Valeur "yyyy-MM-ddTHH:mm" pour un input datetime-local, en heure locale. */
export function toLocalInput(value: Date | string | null | undefined) {
  if (!value) return ""
  const d = new Date(value)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Bornes de la journée locale de l'utilisateur, en ISO. */
export function dayBounds(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
  const month = new Date(now.getFullYear(), now.getMonth(), 1)
  return { dayStart: start.toISOString(), dayEnd: end.toISOString(), monthStart: month.toISOString() }
}

export const fullName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim()

export function errorMessage(e: unknown) {
  return e instanceof Error && e.message ? e.message : "Une erreur est survenue. Réessayez."
}
