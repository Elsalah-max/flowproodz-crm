import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { billingSettings, invoice, invoicePayment, organization } from "@/db/schema"
import { currencyDecimals, netToPay, roundTo } from "@/lib/invoice-math"
import type { PaymentMethod } from "@/lib/invoice-math"
import { publicBaseUrl, sendOrgMail } from "./mailer"
import { newId } from "./util"
import { emitEvent } from "./webhooks"

// Logique de facturation réservée au serveur (utilisée par les routes de l'application).
const num = (v: string | null | undefined) => Number(v ?? 0)
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Réglages de facturation de l'espace, créés avec les valeurs par défaut (TVA 19 %, timbre 1 TND) au premier besoin. */
export async function ensureSettings(orgId: string, currency: string) {
  await db
    .insert(billingSettings)
    .values({
      organizationId: orgId,
      defaultTaxRate: currency === "TND" ? "19" : "20",
      stampAmount: currency === "TND" ? "1" : "0",
    })
    .onConflictDoNothing()
  const [row] = await db.select().from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
  if (!row) throw new Error("Réglages de facturation introuvables")
  return row
}

export async function paidByInvoice(orgId: string, ids?: string[]) {
  const rows = await db
    .select({ invoiceId: invoicePayment.invoiceId, paid: sql<string>`coalesce(sum(${invoicePayment.amount}), 0)` })
    .from(invoicePayment)
    .where(ids ? and(eq(invoicePayment.organizationId, orgId), inArray(invoicePayment.invoiceId, ids)) : eq(invoicePayment.organizationId, orgId))
    .groupBy(invoicePayment.invoiceId)
  return new Map(rows.map((r) => [r.invoiceId, Number(r.paid)]))
}

export type InvoiceEmailInput = { id: string; to: string; message: string | null; lang: "fr" | "en"; today: string }

/** Envoie la facture (ou sa relance si elle est en retard) par e-mail via le SMTP de l'espace. */
export async function deliverInvoiceEmail(orgId: string, data: InvoiceEmailInput) {
  const [inv] = await db.select().from(invoice).where(and(eq(invoice.id, data.id), eq(invoice.organizationId, orgId))).limit(1)
  if (!inv) throw new Error("Facture introuvable")
  if (inv.status !== "sent" || !inv.shareToken) throw new Error("Marquez d'abord la facture comme envoyée pour l'envoyer par e-mail")
  const [settings] = await db.select().from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
  const paid = (await paidByInvoice(orgId, [inv.id])).get(inv.id) ?? 0
  const decimals = currencyDecimals(inv.currency)
  const balance = roundTo(netToPay(num(inv.total), num(inv.withholding), decimals) - paid, decimals)
  const overdue = balance > 0 && inv.dueDate < data.today
  const fr = data.lang === "fr"
  // Nom affiché au client : raison sociale, sinon le nom de l'espace (jamais « Flowproodz »).
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const issuer = settings?.legalName || org?.name || "—"
  const amount = new Intl.NumberFormat(fr ? "fr-FR" : "en-GB", { style: "currency", currency: inv.currency }).format(balance)
  const link = `${publicBaseUrl()}/i/${inv.shareToken}`
  const subject = overdue
    ? fr ? `Relance : facture ${inv.number} de ${issuer}` : `Reminder: invoice ${inv.number} from ${issuer}`
    : fr ? `Facture ${inv.number} de ${issuer}` : `Invoice ${inv.number} from ${issuer}`
  const intro = overdue
    ? fr ? `Sauf erreur de notre part, la facture ${inv.number} n'est pas encore réglée.` : `Our records show invoice ${inv.number} is still unpaid.`
    : fr ? `Veuillez trouver votre facture ${inv.number}.` : `Please find your invoice ${inv.number}.`
  const amountLine = fr ? `Montant à régler : ${amount}` : `Amount due: ${amount}`
  const dueLine = fr ? `Échéance : ${inv.dueDate}` : `Due date: ${inv.dueDate}`
  const lines = [
    fr ? `Bonjour ${inv.clientName},` : `Hello ${inv.clientName},`,
    "",
    intro,
    ...(data.message ? ["", data.message] : []),
    "",
    amountLine,
    dueLine,
    "",
    fr ? `Consulter et imprimer la facture : ${link}` : `View and print the invoice: ${link}`,
    "",
    fr ? "Cordialement," : "Kind regards,",
    issuer,
  ]
  const messageHtml = data.message ? `<p>${esc(data.message).split("\n").join("<br>")}</p>` : ""
  const html = `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.5"><p>${esc(lines[0]!)}</p><p>${esc(intro)}</p>${messageHtml}<p><strong>${esc(amountLine)}</strong><br>${esc(dueLine)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#FC5F00;color:#17212B;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${fr ? "Voir la facture" : "View invoice"}</a></p><p>${fr ? "Cordialement," : "Kind regards,"}<br>${esc(issuer)}</p></div>`
  await sendOrgMail(orgId, { to: data.to, subject, text: lines.join("\n"), html })
  await db
    .update(invoice)
    .set({
      clientEmail: inv.clientEmail ?? data.to,
      emailedAt: new Date(),
      ...(overdue ? { reminderCount: sql`${invoice.reminderCount} + 1`, lastRemindedOn: data.today } : {}),
    })
    .where(eq(invoice.id, inv.id))
  return { ok: true, reminder: overdue }
}


export type PaymentInput = { invoiceId: string; amount: number; paidAt: string; method: PaymentMethod; reference: string | null }

/** Enregistre un paiement sur une facture envoyée (refusé s'il dépasse le solde) et prévient les webhooks. */
export async function recordPayment(orgId: string, data: PaymentInput) {
    const result = await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoice)
        .where(and(eq(invoice.id, data.invoiceId), eq(invoice.organizationId, orgId)))
        .for("update")
        .limit(1)
      if (!inv) throw new Error("Facture introuvable")
      if (inv.status !== "sent") throw new Error("Marquez d'abord la facture comme envoyée pour enregistrer un paiement")
      const decimals = currencyDecimals(inv.currency)
      const [{ paid } = { paid: "0" }] = await tx
        .select({ paid: sql<string>`coalesce(sum(${invoicePayment.amount}), 0)` })
        .from(invoicePayment)
        .where(eq(invoicePayment.invoiceId, inv.id))
      const balance = roundTo(netToPay(num(inv.total), num(inv.withholding), decimals) - Number(paid), decimals)
      const amount = roundTo(data.amount, decimals)
      if (amount > balance) throw new Error("Le paiement dépasse le solde restant à payer")
      await tx.insert(invoicePayment).values({
        id: newId(),
        invoiceId: inv.id,
        organizationId: orgId,
        amount: String(amount),
        paidAt: data.paidAt,
        method: data.method,
        reference: data.reference,
      })
      return { ok: true, number: inv.number, currency: inv.currency, amount, fullyPaid: amount >= balance }
    })
  emitEvent(orgId, "payment.received", { invoiceId: data.invoiceId, number: result.number, amount: result.amount, currency: result.currency })
  if (result.fullyPaid) emitEvent(orgId, "invoice.paid", { invoiceId: data.invoiceId, number: result.number, currency: result.currency })
  return { ok: true as const }
}
