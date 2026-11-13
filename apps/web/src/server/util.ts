import { z } from "zod"

export const newId = () => crypto.randomUUID()

export function slugify(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "espace"
  )
}

/** Échappe % et _ pour un ILIKE littéral. */
export function likePattern(term: string) {
  return `%${term.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** Chaîne facultative : vide => null. */
export const optText = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v.replace(/�/g, "").trim() || null : null))

export const idInput = z.object({ id: z.string().min(1) })

export const DEAL_STAGES = ["Prospect", "Qualification", "Proposition", "Négociation", "Gagnée", "Perdue"] as const
export type DealStage = (typeof DEAL_STAGES)[number]

export const STAGE_PROBABILITY: Record<DealStage, number> = {
  Prospect: 10,
  Qualification: 25,
  Proposition: 50,
  Négociation: 75,
  Gagnée: 100,
  Perdue: 0,
}

export const DEAL_SOURCES = ["Sortant", "Recommandation", "Entrant", "Partenaire", "Autre"] as const
export type DealSource = (typeof DEAL_SOURCES)[number]

/** Monnaies proposées (code ISO 4217). Le dinar tunisien est la monnaie par défaut. */
export const CURRENCIES = ["TND", "EUR", "USD", "GBP", "MAD", "DZD", "LYD", "EGP", "CAD", "CHF", "AED", "SAR", "XOF", "XAF"] as const
export type Currency = (typeof CURRENCIES)[number]
export const DEFAULT_CURRENCY: Currency = "TND"

export const WEBHOOK_EVENTS = ["contact.created", "message.received", "deal.won", "invoice.sent", "payment.received", "invoice.paid"] as const


export const META_KINDS = ["facebook", "instagram", "whatsapp", "ads"] as const
export type MetaKind = (typeof META_KINDS)[number]

/** Catégories de dépenses (fixes, pour pouvoir comparer d'un mois et d'une année à l'autre). */
export const EXPENSE_CATEGORIES = [
  "Salaires",
  "Charges sociales",
  "Loyer",
  "Électricité, eau, internet",
  "Fournitures et matériel",
  "Marketing et publicité",
  "Logiciels et abonnements",
  "Transport et déplacements",
  "Honoraires (comptable, avocat…)",
  "Impôts et taxes",
  "Banque et frais",
  "Autre",
] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]
