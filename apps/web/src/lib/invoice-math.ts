// Calculs de facturation partagés (navigateur et serveur) : arrondis à la précision de la monnaie.

export const INVOICE_TEMPLATES = ["classique", "moderne", "minimal"] as const
export type InvoiceTemplate = (typeof INVOICE_TEMPLATES)[number]

export const PAYMENT_METHODS = ["virement", "especes", "cheque", "carte", "autre"] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/** Statut enregistré en base. Les statuts « payée », « partielle » et « en retard » sont déduits. */
export type StoredStatus = "draft" | "sent" | "void"
export type InvoiceStatus = StoredStatus | "partial" | "paid" | "overdue"

/** Nombre de décimales d'une monnaie : 3 pour le dinar tunisien, 2 pour l'euro, 0 pour le franc CFA. */
export function currencyDecimals(code: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

export function roundTo(value: number, decimals: number) {
  const f = 10 ** decimals
  return Math.round((value + Number.EPSILON) * f) / f
}

export type LineInput = { quantity: number; unitPrice: number; taxRate: number }

export function lineNet(line: LineInput, decimals: number) {
  return roundTo(line.quantity * line.unitPrice, decimals)
}

export function computeTotals(lines: LineInput[], stamp: number, decimals: number) {
  let subtotal = 0
  let taxTotal = 0
  for (const l of lines) {
    const net = lineNet(l, decimals)
    subtotal += net
    taxTotal += roundTo((net * l.taxRate) / 100, decimals)
  }
  subtotal = roundTo(subtotal, decimals)
  taxTotal = roundTo(taxTotal, decimals)
  const stampRounded = roundTo(stamp, decimals)
  return { subtotal, taxTotal, stamp: stampRounded, total: roundTo(subtotal + taxTotal + stampRounded, decimals) }
}

/** Taux de retenue à la source proposés (le taux reste modifiable : à confirmer avec le comptable). */
export const WITHHOLDING_PRESETS = [1, 1.5, 3, 10, 15] as const

/** Retenue à la source : pourcentage du TTC hors timbre fiscal. */
export function withholdingAmount(subtotal: number, taxTotal: number, rate: number, decimals: number) {
  if (!(rate > 0)) return 0
  return roundTo(((subtotal + taxTotal) * rate) / 100, decimals)
}

/** Ce que le client doit réellement verser : total TTC moins la retenue à la source. */
export function netToPay(total: number, withholding: number, decimals: number) {
  return roundTo(total - (withholding || 0), decimals)
}

/** Détail de la TVA par taux (pour le pied de facture). */
export function taxBreakdown(lines: LineInput[], decimals: number) {
  const map = new Map<number, { base: number; tax: number }>()
  for (const l of lines) {
    const net = lineNet(l, decimals)
    const entry = map.get(l.taxRate) ?? { base: 0, tax: 0 }
    entry.base = roundTo(entry.base + net, decimals)
    entry.tax = roundTo(entry.tax + (net * l.taxRate) / 100, decimals)
    map.set(l.taxRate, entry)
  }
  return [...map.entries()].filter(([rate]) => rate > 0).sort((a, b) => a[0] - b[0]).map(([rate, v]) => ({ rate, ...v }))
}

export function deriveStatus(
  inv: { status: string; total: number; paid: number; dueDate: string },
  today: string,
  decimals = 3,
): InvoiceStatus {
  if (inv.status === "draft") return "draft"
  if (inv.status === "void") return "void"
  const balance = roundTo(inv.total - inv.paid, decimals)
  if (inv.total > 0 && balance <= 0) return "paid"
  if (balance > 0 && inv.dueDate < today) return "overdue"
  if (inv.paid > 0) return "partial"
  return "sent"
}

/** Date locale du jour au format AAAA-MM-JJ. */
export function localToday(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function addDays(isoDate: string, days: number) {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number]
  return localToday(new Date(y, m - 1, d + days))
}
