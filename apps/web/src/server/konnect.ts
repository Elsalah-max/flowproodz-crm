import { createServerFn } from "@tanstack/react-start"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { integrationKonnect, integrationPayment, invoice, onlinePayment, organization } from "@/db/schema"
import { computeTotals, currencyDecimals, netToPay, roundTo } from "@/lib/invoice-math"
import { ensureSettings, paidByInvoice } from "./billing-core"
import { encryptSecret } from "./crypto"
import { KonnectError, PAY_PROVIDERS, initPayment, platformKonnect, settlePendingSubscription, startInvoicePayment } from "./konnect-core"
import { authed, authedEvenSuspended, ownerNotDemo } from "./session"
import { platformOrgId } from "./subscription-pay"
import { auditS } from "./audit"
import { newId } from "./util"

// Paiement en ligne Konnect : réglages de l'espace, paiement d'une facture par le client, paiement de l'abonnement.

const friendly = (e: unknown): never => {
  throw new Error(e instanceof KonnectError ? e.message : "Le paiement en ligne est momentanément indisponible. Réessayez.")
}

export const getKonnectSettings = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const [r] = await db.select({ walletId: integrationKonnect.walletId, sandbox: integrationKonnect.sandbox }).from(integrationKonnect).where(eq(integrationKonnect.organizationId, context.session.organizationId)).limit(1)
    return { connected: !!r, walletId: r?.walletId ?? "", sandbox: r?.sandbox ?? false, owner: context.session.role === "owner" && !context.session.demo }
  })

export const saveKonnect = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(
    z.object({
      apiKey: z.string().trim().min(10, "Clé d'API Konnect invalide").max(300),
      walletId: z.string().trim().min(6, "Identifiant de wallet invalide").max(100).regex(/^[A-Za-z0-9_-]+$/, "Identifiant de wallet invalide"),
      sandbox: z.boolean().default(false),
    }),
  )
  .handler(async ({ data, context }) => {
    const set = { apiKeyEnc: encryptSecret(data.apiKey), walletId: data.walletId, sandbox: data.sandbox, createdAt: new Date() }
    await db.insert(integrationKonnect).values({ organizationId: context.session.organizationId, ...set }).onConflictDoUpdate({ target: integrationKonnect.organizationId, set })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.konnect_saved", "Paiement en ligne Konnect configuré")
    return { ok: true }
  })

export const disconnectKonnect = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.delete(integrationKonnect).where(eq(integrationKonnect.organizationId, context.session.organizationId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.konnect_removed", "Paiement en ligne Konnect déconnecté")
    return { ok: true }
  })

// Anti-abus simple : 10 paiements lancés par minute et par facture.
const hits = new Map<string, { n: number; since: number }>()
const limited = (key: string) => {
  const now = Date.now()
  const h = hits.get(key)
  if (!h || now - h.since > 60_000) {
    hits.set(key, { n: 1, since: now })
    return false
  }
  return ++h.n > 10
}

/** Le client clique sur « Payer en ligne » depuis le lien de sa facture : on l'envoie sur la page de paiement Konnect. */
export const payInvoiceOnline = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(16).max(64).regex(/^[a-f0-9]+$/), provider: z.enum(PAY_PROVIDERS).default("konnect") }))
  .handler(async ({ data }) => {
    if (limited(data.token)) throw new Error("Trop de tentatives : réessayez dans une minute.")
    const [inv] = await db.select().from(invoice).where(eq(invoice.shareToken, data.token)).limit(1)
    if (!inv || inv.status !== "sent") throw new Error("Facture introuvable")
    const decimals = currencyDecimals(inv.currency)
    const paid = (await paidByInvoice(inv.organizationId, [inv.id])).get(inv.id) ?? 0
    const balance = roundTo(netToPay(Number(inv.total), Number(inv.withholding), decimals) - paid, decimals)
    try {
      return await startInvoicePayment(inv, balance, data.provider)
    } catch (e) {
      return friendly(e)
    }
  })

/** Montant de l'abonnement payable en ligne (prix réglé par Flowproodz dans l'Administration, TTC). */
async function subscriptionQuote(orgId: string) {
  const [org] = await db.select({ price: organization.price, months: organization.billingMonths, isDemo: organization.isDemo }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const adminOrgId = await platformOrgId()
  if (!org || org.isDemo || !org.price || !adminOrgId || adminOrgId === orgId || !platformKonnect()) return null
  const [admin] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, adminOrgId)).limit(1)
  const currency = admin?.currency ?? "TND"
  const settings = await ensureSettings(adminOrgId, currency)
  const totals = computeTotals([{ quantity: 1, unitPrice: Number(org.price), taxRate: Number(settings.defaultTaxRate) }], Number(settings.stampAmount), currencyDecimals(currency))
  return { amount: totals.total, currency, months: org.months }
}

export const getSubscriptionPayInfo = createServerFn({ method: "GET" })
  .middleware([authedEvenSuspended])
  .handler(async ({ context }) => {
    const s = context.session
    if (s.role !== "owner" || s.platformAdmin || s.demo) return null
    // Retour de la page de paiement : l'accès est rouvert dès que Konnect confirme.
    const settled = await settlePendingSubscription(s.organizationId)
    const q = await subscriptionQuote(s.organizationId)
    return q ? { ...q, settled } : settled ? { amount: 0, currency: "TND", months: 0, settled } : null
  })

/** Le client paie lui-même son abonnement en ligne : l'accès est prolongé dès que Konnect confirme le paiement. */
export const paySubscriptionOnline = createServerFn({ method: "POST" })
  .middleware([authedEvenSuspended])
  .handler(async ({ context }) => {
    const s = context.session
    if (s.role !== "owner" || s.demo) throw new Error("Seul le propriétaire de l'espace peut payer l'abonnement.")
    const q = await subscriptionQuote(s.organizationId)
    const cfg = platformKonnect()
    if (!q || !cfg) throw new Error("Le paiement en ligne de l'abonnement n'est pas disponible : contactez Flowproodz.")
    const [open] = await db
      .select({ payUrl: onlinePayment.payUrl, amount: onlinePayment.amount, createdAt: onlinePayment.createdAt })
      .from(onlinePayment)
      .where(and(eq(onlinePayment.organizationId, s.organizationId), eq(onlinePayment.purpose, "subscription"), eq(onlinePayment.status, "pending")))
      .limit(1)
    if (open && Number(open.amount) === q.amount && Date.now() - open.createdAt.getTime() < 30 * 60_000) return { payUrl: open.payUrl }
    try {
      const { payUrl, paymentRef } = await initPayment(cfg, { amount: q.amount, currency: q.currency, description: `Abonnement Flowproodz CRM — ${q.months} mois — ${s.organizationName}`, orderId: `ABO-${s.organizationId.slice(0, 8)}`, email: s.email })
      await db.insert(onlinePayment).values({ id: newId(), organizationId: s.organizationId, purpose: "subscription", paymentRef, payUrl, amount: String(q.amount), currency: q.currency, months: q.months })
      return { payUrl }
    } catch (e) {
      return friendly(e)
    }
  })

// ---------- Flouci et ClicToPay (identifiants de l'espace) ----------
const GATEWAYS = ["flouci", "clictopay"] as const
const GATEWAY_NAME = { flouci: "Flouci", clictopay: "ClicToPay" } as const

export const getPaymentGateways = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const rows = await db
      .select({ provider: integrationPayment.provider, publicKey: integrationPayment.publicKey, sandbox: integrationPayment.sandbox })
      .from(integrationPayment)
      .where(eq(integrationPayment.organizationId, context.session.organizationId))
    const of = (p: (typeof GATEWAYS)[number]) => {
      const r = rows.find((x) => x.provider === p)
      // Le jeton public ou l'identifiant marchand n'est pas secret ; le secret n'est JAMAIS renvoyé à l'écran.
      return { connected: !!r, publicKey: r?.publicKey ?? "", sandbox: r?.sandbox ?? false }
    }
    return { flouci: of("flouci"), clictopay: of("clictopay"), owner: context.session.role === "owner" && !context.session.demo }
  })

export const savePaymentGateway = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(
    z.object({
      provider: z.enum(GATEWAYS),
      publicKey: z.string().trim().min(3, "Identifiant trop court").max(200).regex(/^[A-Za-z0-9_.@:-]+$/, "Identifiant invalide"),
      secret: z.string().trim().min(4, "Secret trop court").max(300),
      sandbox: z.boolean().default(false),
    }),
  )
  .handler(async ({ data, context }) => {
    const set = { publicKey: data.publicKey, secretEnc: encryptSecret(data.secret), sandbox: data.sandbox, createdAt: new Date() }
    await db
      .insert(integrationPayment)
      .values({ organizationId: context.session.organizationId, provider: data.provider, ...set })
      .onConflictDoUpdate({ target: [integrationPayment.organizationId, integrationPayment.provider], set })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.payment_saved", `Paiement en ligne ${GATEWAY_NAME[data.provider]} configuré`)
    return { ok: true }
  })

export const disconnectPaymentGateway = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ provider: z.enum(GATEWAYS) }))
  .handler(async ({ data, context }) => {
    await db.delete(integrationPayment).where(and(eq(integrationPayment.organizationId, context.session.organizationId), eq(integrationPayment.provider, data.provider)))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.payment_removed", `Paiement en ligne ${GATEWAY_NAME[data.provider]} déconnecté`)
    return { ok: true }
  })
