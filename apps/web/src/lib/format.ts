import { translateError } from "@/i18n/errors"

let locale = "fr-FR"
let currency = "TND"

/** Monnaie de l'espace de travail (définie à la connexion et lors d'un changement dans Paramètres). */
export function setFormatCurrency(next: string) {
  currency = next
}
export const getFormatCurrency = () => currency

/** Appelé par le fournisseur de langue : dates et montants suivent la langue choisie. */
export function setFormatLocale(next: string) {
  locale = next
}
export const getFormatLocale = () => locale

export const formatMoney = (value: number) =>
  new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(value)

/** Montant exact, avec les décimales de la monnaie (3 pour le dinar tunisien, 2 pour l'euro). */
export function formatMoneyExact(value: number, cur: string = currency) {
  return new Intl.NumberFormat(locale, { style: "currency", currency: cur }).format(value)
}

/** Montant abrégé pour les cartes (12,5 k) à partir de 10 000. */
export function formatMoneyCompact(value: number) {
  const big = Math.abs(value) >= 10000
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: big ? "compact" : "standard",
    maximumFractionDigits: big ? 1 : 0,
  }).format(value)
}

export const formatDate = (value: Date | string | null | undefined) =>
  value ? new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value)) : "—"

export const formatDateTime = (value: Date | string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value))
    : "—"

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

/** Message lisible d'une erreur, dans la langue de l'interface. */
export function errorMessage(e: unknown) {
  let message = e instanceof Error && e.message ? e.message : "Une erreur est survenue. Réessayez."
  // Une erreur de validation (zod) peut remonter comme un tableau JSON brut ([{ message, path, ... }]) : on n'en garde que les messages.
  if (message.trimStart().startsWith("[")) {
    try {
      const issues = JSON.parse(message) as unknown
      if (Array.isArray(issues) && issues.length && issues.every((i) => typeof (i as { message?: unknown })?.message === "string")) {
        message = [...new Set(issues.map((i) => (i as { message: string }).message))].join(" ")
      }
    } catch {
      /* pas un tableau JSON : message inchangé */
    }
  }
  // Une page d'erreur brute (ex. 504 du serveur web) peut remonter telle quelle depuis le réseau : jamais affichée telle quelle.
  if (/<html|<!doctype/i.test(message) || message.length > 500) {
    message = locale.startsWith("en") ? "The server took too long to respond. Please try again." : "Le serveur a mis trop de temps à répondre. Réessayez."
  }
  return translateError(message, locale.startsWith("en") ? "en" : "fr")
}
