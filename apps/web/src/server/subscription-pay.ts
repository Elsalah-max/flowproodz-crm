import { and, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { billingSettings, invoice, invoiceItem, invoicePayment, member, organization, subscriptionPayment, user } from "@/db/schema"
import { computeTotals, currencyDecimals, roundTo } from "@/lib/invoice-math"
import type { PaymentMethod } from "@/lib/invoice-math"
import { addMonths, daysBetween, todayTunis } from "@/lib/subscription"
import { ensureSettings } from "./billing-core"
import { sendPlatformMail, subscriptionInvoiceMail } from "./platform-mail"
import { newId } from "./util"

// Paiement d'abonnement d'un client à Flowproodz : prolonge l'abonnement, crée la facture acquittée
// dans la facturation de Flowproodz et l'envoie au client. Utilisé par l'Administration et par le paiement en ligne.

export type SubscriptionPaymentInput = { orgId: string; amount: number; months: number; paidAt: string; method: PaymentMethod; invoice: boolean; email: boolean }

export async function recordSubscription(adminOrgId: string, data: SubscriptionPaymentInput) {

    const [admin] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, adminOrgId)).limit(1)
    const currency = admin?.currency ?? "TND"
    const decimals = currencyDecimals(currency)
    const settings = data.invoice ? await ensureSettings(adminOrgId, currency) : null
    const [owner] = await db
      .select({ email: user.email })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, data.orgId), eq(member.role, "owner")))
      .orderBy(member.createdAt)
      .limit(1)

    const result = await db.transaction(async (tx) => {
      const [org] = await tx.select().from(organization).where(eq(organization.id, data.orgId)).for("update").limit(1)
      if (!org) throw new Error("Client introuvable")
      const today = todayTunis()
      // Même règle que « Prolonger » : encore actif ou payé pendant le délai, on repart de l'échéance.
      const from = org.paidUntil && daysBetween(org.paidUntil, today) <= org.graceDays ? org.paidUntil : today
      const to = addMonths(from, data.months)
      const planLabel = org.plan === "ia" ? "Pack Agent" : "Pack Essentiel"
      let invoiceId: string | null = null
      let invoiceNumber: string | null = null
      let shareToken: string | null = null
      let total = roundTo(data.amount, decimals)
      if (settings) {
        const line = { quantity: 1, unitPrice: roundTo(data.amount, decimals), taxRate: Number(settings.defaultTaxRate) }
        const totals = computeTotals([line], Number(settings.stampAmount), decimals)
        total = totals.total
        const [counter] = await tx
          .update(billingSettings)
          .set({ nextNumber: sql`${billingSettings.nextNumber} + 1` })
          .where(eq(billingSettings.organizationId, adminOrgId))
          .returning({ next: billingSettings.nextNumber, prefix: billingSettings.prefix })
        if (!counter) throw new Error("Réglages de facturation introuvables")
        invoiceId = newId()
        invoiceNumber = `${counter.prefix}-${data.paidAt.slice(0, 4)}-${String(counter.next - 1).padStart(4, "0")}`
        shareToken = newId().replace(/-/g, "")
        await tx.insert(invoice).values({
          id: invoiceId,
          organizationId: adminOrgId,
          number: invoiceNumber,
          status: "sent",
          clientName: org.name,
          clientAddress: org.billingAddress,
          clientTaxId: org.billingTaxId,
          clientEmail: owner?.email ?? null,
          issueDate: data.paidAt,
          dueDate: data.paidAt,
          template: settings.defaultTemplate,
          currency,
          subtotal: String(totals.subtotal),
          taxTotal: String(totals.taxTotal),
          stamp: String(totals.stamp),
          total: String(totals.total),
          notes: `Abonnement du ${from} au ${to}. Facture acquittée.`,
          shareToken,
        })
        await tx.insert(invoiceItem).values({
          id: newId(),
          invoiceId,
          position: 0,
          description: `Abonnement Flowproodz CRM, ${planLabel}, ${data.months} mois (du ${from} au ${to})`,
          quantity: "1",
          unitPrice: String(line.unitPrice),
          taxRate: String(line.taxRate),
        })
        await tx.insert(invoicePayment).values({ id: newId(), invoiceId, organizationId: adminOrgId, amount: String(total), paidAt: data.paidAt, method: data.method, reference: "Abonnement" })
      }
      const paymentId = newId()
      await tx.insert(subscriptionPayment).values({
        id: paymentId,
        organizationId: org.id,
        amount: String(total),
        currency,
        months: data.months,
        paidAt: data.paidAt,
        method: data.method,
        periodFrom: from,
        periodTo: to,
        invoiceId,
        invoiceNumber,
      })
      await tx.update(organization).set({ paidUntil: to, suspendedAt: null, lastReminder: null, updatedAt: new Date() }).where(eq(organization.id, org.id))
      return { paymentId, invoiceId, invoiceNumber, shareToken, total, to, orgName: org.name, issuer: settings?.legalName || "Flowproodz" }
    })

    let emailSent = false
    if (data.email && result.invoiceId && result.invoiceNumber && result.shareToken && owner?.email) {
      const mail = subscriptionInvoiceMail({ orgName: result.orgName, number: result.invoiceNumber, amount: result.total, currency, paidUntil: result.to, token: result.shareToken, issuer: result.issuer })
      emailSent = (await sendPlatformMail({ to: owner.email, ...mail })).sent
      if (emailSent) {
        const now = new Date()
        await db.update(subscriptionPayment).set({ emailedAt: now }).where(eq(subscriptionPayment.id, result.paymentId))
        await db.update(invoice).set({ emailedAt: now }).where(eq(invoice.id, result.invoiceId))
      }
    }
    return { ok: true, invoiceId: result.invoiceId, invoiceNumber: result.invoiceNumber, paidUntil: result.to, total: result.total, emailSent, ownerEmail: owner?.email ?? null }
}

/** Espace de l'administrateur de la plateforme (Flowproodz), qui émet les factures d'abonnement. */
export async function platformOrgId() {
  const [r] = await db
    .select({ orgId: member.organizationId })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(user.platformAdmin, true), eq(member.role, "owner")))
    .orderBy(member.createdAt)
    .limit(1)
  return r?.orgId ?? null
}

/** Abonnement payé en ligne (Konnect) : le montant payé est TTC, la facture est établie hors taxes. */
export async function applySubscriptionPayment(p: { orgId: string; amountTtc: number; months: number; method: PaymentMethod; reference: string }) {
  const adminOrgId = await platformOrgId()
  if (!adminOrgId || adminOrgId === p.orgId) return
  const [admin] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, adminOrgId)).limit(1)
  const settings = await ensureSettings(adminOrgId, admin?.currency ?? "TND")
  const rate = Number(settings.defaultTaxRate)
  const ht = roundTo((p.amountTtc - Number(settings.stampAmount)) / (1 + rate / 100), currencyDecimals(admin?.currency ?? "TND"))
  await recordSubscription(adminOrgId, { orgId: p.orgId, amount: Math.max(0, ht), months: p.months, paidAt: todayTunis(), method: p.method, invoice: true, email: true })
}
