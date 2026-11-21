import { and, eq, gte } from "drizzle-orm"
import { db } from "@/db"
import { integrationKonnect, invoice, onlinePayment } from "@/db/schema"
import { currencyDecimals, roundTo } from "@/lib/invoice-math"
import { todayTunis } from "@/lib/subscription"
import { paidByInvoice, recordPayment } from "./billing-core"
import { decryptSecret } from "./crypto"
import { publicBaseUrl } from "./mailer"
import { newId } from "./util"

// Paiement en ligne Konnect (Tunisie : carte bancaire, e-DINAR, wallet). Logique serveur seulement.
// Documentation : POST /payments/init-payment (en-tête x-api-key, montant en millimes), puis GET /payments/{ref}.

export type KonnectConfig = { apiKey: string; walletId: string; sandbox: boolean }
export const KONNECT_CURRENCIES = ["TND", "EUR", "USD"] as const

const base = (sandbox: boolean) =>
  (process.env.KONNECT_API_BASE ?? (sandbox ? "https://api.sandbox.konnect.network/api/v2" : "https://api.konnect.network/api/v2")).replace(/\/$/, "")

/** Montant dans l'unité de Konnect : millimes pour le dinar, centimes pour l'euro et le dollar. */
export const toMinor = (amount: number, currency: string) => Math.round(amount * (currency === "TND" ? 1000 : 100))
export const fromMinor = (minor: number, currency: string) => minor / (currency === "TND" ? 1000 : 100)

/** Compte Konnect d'un espace (pour les factures de ses clients). */
export async function orgKonnect(orgId: string): Promise<KonnectConfig | null> {
  const [r] = await db.select().from(integrationKonnect).where(eq(integrationKonnect.organizationId, orgId)).limit(1)
  if (!r) return null
  try {
    return { apiKey: decryptSecret(r.apiKeyEnc), walletId: r.walletId, sandbox: r.sandbox }
  } catch {
    return null
  }
}

/** Compte Konnect de Flowproodz (abonnements payés par les clients). */
export function platformKonnect(): KonnectConfig | null {
  const apiKey = process.env.KONNECT_API_KEY
  const walletId = process.env.KONNECT_WALLET_ID
  return apiKey && walletId ? { apiKey, walletId, sandbox: process.env.KONNECT_SANDBOX === "true" } : null
}

export class KonnectError extends Error {}

type InitInput = { amount: number; currency: string; description: string; orderId: string; firstName?: string | null; lastName?: string | null; email?: string | null }

/** Crée le paiement chez Konnect : renvoie l'adresse de la page de paiement et la référence. */
export async function initPayment(cfg: KonnectConfig, p: InitInput) {
  const res = await fetch(`${base(cfg.sandbox)}/payments/init-payment`, {
    method: "POST",
    headers: { "x-api-key": cfg.apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      receiverWalletId: cfg.walletId,
      token: p.currency,
      amount: toMinor(p.amount, p.currency),
      type: "immediate",
      description: p.description.slice(0, 250),
      acceptedPaymentMethods: ["wallet", "bank_card", "e-DINAR"],
      lifespan: 60,
      checkoutForm: false,
      addPaymentFeesToAmount: false,
      ...(p.firstName ? { firstName: p.firstName } : {}),
      ...(p.lastName ? { lastName: p.lastName } : {}),
      ...(p.email ? { email: p.email } : {}),
      orderId: p.orderId,
      webhook: `${publicBaseUrl()}/api/konnect/webhook`,
      theme: "light",
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { payUrl?: string; paymentRef?: string; errors?: { message?: string }[]; message?: string }
  if (res.status === 401) throw new KonnectError("Clé Konnect refusée : vérifiez la clé dans Intégrations > Paiement en ligne.")
  if (!res.ok || !json.payUrl || !json.paymentRef) throw new KonnectError(`Konnect n'a pas pu créer le paiement${json.errors?.[0]?.message || json.message ? ` : ${json.errors?.[0]?.message ?? json.message}` : ""}.`)
  return { payUrl: json.payUrl, paymentRef: json.paymentRef }
}

/** État d'un paiement chez Konnect (seul « completed » vaut paiement réussi). */
export async function fetchPayment(cfg: KonnectConfig, ref: string) {
  const res = await fetch(`${base(cfg.sandbox)}/payments/${encodeURIComponent(ref)}`, { headers: { "x-api-key": cfg.apiKey }, signal: AbortSignal.timeout(15_000) })
  const json = (await res.json().catch(() => ({}))) as { payment?: { status?: string; reachedAmount?: number; amount?: number; token?: string } }
  if (!res.ok || !json.payment) throw new KonnectError(`Konnect ne répond pas (HTTP ${res.status}).`)
  return { status: json.payment.status ?? "", reachedAmount: Number(json.payment.reachedAmount ?? 0), amount: Number(json.payment.amount ?? 0) }
}

/**
 * Vérifie un paiement auprès de Konnect et, s'il est réussi, l'enregistre une seule fois :
 * paiement sur la facture (méthode carte) ou prolongation de l'abonnement.
 */
export async function settleOnlinePayment(ref: string) {
  const [row] = await db.select().from(onlinePayment).where(eq(onlinePayment.paymentRef, ref)).limit(1)
  if (!row) return { status: "unknown" as const }
  if (row.status === "completed") return { status: "completed" as const }
  const cfg = row.purpose === "subscription" ? platformKonnect() : await orgKonnect(row.organizationId)
  if (!cfg) return { status: "pending" as const }
  const p = await fetchPayment(cfg, ref)
  if (p.status !== "completed") return { status: "pending" as const }
  // Réservé avant l'enregistrement : une alerte en double n'enregistre jamais deux paiements.
  const claimed = await db
    .update(onlinePayment)
    .set({ status: "completed", completedAt: new Date() })
    .where(and(eq(onlinePayment.id, row.id), eq(onlinePayment.status, "pending")))
    .returning({ id: onlinePayment.id })
  if (!claimed.length) return { status: "completed" as const }
  const paid = p.reachedAmount > 0 ? fromMinor(p.reachedAmount, row.currency) : Number(row.amount)
  try {
    if (row.purpose === "invoice" && row.invoiceId) {
      const [inv] = await db.select({ total: invoice.total, withholding: invoice.withholding, currency: invoice.currency }).from(invoice).where(eq(invoice.id, row.invoiceId)).limit(1)
      if (inv) {
        const decimals = currencyDecimals(inv.currency)
        const already = (await paidByInvoice(row.organizationId, [row.invoiceId])).get(row.invoiceId) ?? 0
        const balance = roundTo(Number(inv.total) - Number(inv.withholding) - already, decimals)
        const amount = roundTo(Math.min(paid, balance), decimals)
        if (amount > 0) await recordPayment(row.organizationId, { invoiceId: row.invoiceId, amount, paidAt: todayTunis(), method: "carte", reference: `Konnect ${ref}` })
      }
    } else if (row.purpose === "subscription") {
      const { applySubscriptionPayment } = await import("./subscription-pay")
      await applySubscriptionPayment({ orgId: row.organizationId, amountTtc: paid, months: row.months ?? 1, method: "carte", reference: `Konnect ${ref}` })
    }
  } catch (e) {
    // L'argent est bien arrivé chez Konnect : on remet en attente pour que la prochaine vérification
    // réessaie d'enregistrer le paiement, plutôt que de le laisser "completed" sans aucune trace.
    await db.update(onlinePayment).set({ status: "pending", completedAt: null }).where(eq(onlinePayment.id, row.id))
    console.error("[konnect] paiement reçu mais non enregistré, remis en attente", ref, e)
    throw e
  }
  return { status: "completed" as const }
}

/** Paiement en ligne d'une facture par le client (lien public) : réutilise un paiement récent encore ouvert. */
export async function startInvoicePayment(inv: typeof invoice.$inferSelect, balance: number) {
  const cfg = await orgKonnect(inv.organizationId)
  if (!cfg) throw new KonnectError("Le paiement en ligne n'est pas activé pour cette facture.")
  if (!(KONNECT_CURRENCIES as readonly string[]).includes(inv.currency)) throw new KonnectError("Paiement en ligne possible en TND, EUR ou USD seulement.")
  if (balance <= 0) throw new KonnectError("Cette facture est déjà réglée.")
  const recent = new Date(Date.now() - 30 * 60_000)
  const [open] = await db
    .select()
    .from(onlinePayment)
    .where(and(eq(onlinePayment.invoiceId, inv.id), eq(onlinePayment.status, "pending"), gte(onlinePayment.createdAt, recent)))
    .limit(1)
  if (open && Number(open.amount) === balance) return { payUrl: open.payUrl }
  const id = newId()
  const { payUrl, paymentRef } = await initPayment(cfg, { amount: balance, currency: inv.currency, description: `Facture ${inv.number}`, orderId: inv.number, email: inv.clientEmail })
  await db.insert(onlinePayment).values({ id, organizationId: inv.organizationId, purpose: "invoice", invoiceId: inv.id, paymentRef, payUrl, amount: String(balance), currency: inv.currency })
  return { payUrl }
}

/** Paiements d'abonnement encore ouverts d'un espace (vérifiés quand le client revient dans le CRM). */
export async function settlePendingSubscription(orgId: string) {
  const rows = await db
    .select({ ref: onlinePayment.paymentRef })
    .from(onlinePayment)
    .where(and(eq(onlinePayment.organizationId, orgId), eq(onlinePayment.purpose, "subscription"), eq(onlinePayment.status, "pending"), gte(onlinePayment.createdAt, new Date(Date.now() - 2 * 86_400_000))))
  let done = 0
  for (const r of rows) {
    try {
      if ((await settleOnlinePayment(r.ref)).status === "completed") done++
    } catch {
      /* réessayé plus tard */
    }
  }
  return done
}

/** Paiements en ligne encore ouverts d'une facture (vérifiés quand le client revient sur la page). */
export async function settlePendingForInvoice(invoiceId: string) {
  const rows = await db
    .select({ ref: onlinePayment.paymentRef })
    .from(onlinePayment)
    .where(and(eq(onlinePayment.invoiceId, invoiceId), eq(onlinePayment.status, "pending"), gte(onlinePayment.createdAt, new Date(Date.now() - 2 * 86_400_000))))
  for (const r of rows) {
    try {
      await settleOnlinePayment(r.ref)
    } catch {
      /* Konnect injoignable : on réessaiera à la prochaine visite ou à l'alerte */
    }
  }
}
