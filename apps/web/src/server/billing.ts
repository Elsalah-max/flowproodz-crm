import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { billingSettings, company, contact, invoice, invoiceItem, invoicePayment } from "@/db/schema"
import {
  INVOICE_TEMPLATES,
  PAYMENT_METHODS,
  computeTotals,
  currencyDecimals,
  deriveStatus,
  localToday,
  roundTo,
} from "@/lib/invoice-math"
import type { InvoiceStatus } from "@/lib/invoice-math"
import { authed } from "./session"
import { publicBaseUrl, sendOrgMail } from "./mailer"
import { emitEvent } from "./webhooks"
import { idInput, newId, optText } from "./util"

type Ctx = { session: { organizationId: string; currency: string } }

const num = (v: string | null | undefined) => Number(v ?? 0)

// ---------------------------------------------------------------------------
// Réglages de l'émetteur
// ---------------------------------------------------------------------------

async function ensureSettings(orgId: string, currency: string) {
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

export type BillingSettingsData = {
  legalName: string | null
  address: string | null
  taxId: string | null
  phone: string | null
  email: string | null
  bankDetails: string | null
  defaultTaxRate: number
  paymentTermsDays: number
  defaultTemplate: string
  prefix: string
  stampAmount: number
  footerNote: string | null
}

function toSettings(r: typeof billingSettings.$inferSelect): BillingSettingsData {
  return {
    legalName: r.legalName,
    address: r.address,
    taxId: r.taxId,
    phone: r.phone,
    email: r.email,
    bankDetails: r.bankDetails,
    defaultTaxRate: num(r.defaultTaxRate),
    paymentTermsDays: r.paymentTermsDays,
    defaultTemplate: r.defaultTemplate,
    prefix: r.prefix,
    stampAmount: num(r.stampAmount),
    footerNote: r.footerNote,
  }
}

export const getBillingSettings = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const c = context as unknown as Ctx
    return toSettings(await ensureSettings(c.session.organizationId, c.session.currency))
  })

const settingsInput = z.object({
  legalName: optText(150),
  address: optText(300),
  taxId: optText(60),
  phone: optText(40),
  email: z.string().trim().toLowerCase().email("E-mail invalide").nullish().or(z.literal("")).transform((v) => v || null),
  bankDetails: optText(300),
  defaultTaxRate: z.number().min(0).max(100),
  paymentTermsDays: z.number().int().min(0).max(365),
  defaultTemplate: z.enum(INVOICE_TEMPLATES),
  prefix: z.string().trim().min(1, "Préfixe requis").max(10).regex(/^[A-Za-z0-9-]+$/, "Lettres, chiffres et tirets uniquement"),
  stampAmount: z.number().min(0).max(1000),
  footerNote: optText(300),
})

export const saveBillingSettings = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(settingsInput)
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    await ensureSettings(c.session.organizationId, c.session.currency)
    await db
      .update(billingSettings)
      .set({
        legalName: data.legalName,
        address: data.address,
        taxId: data.taxId,
        phone: data.phone,
        email: data.email,
        bankDetails: data.bankDetails,
        defaultTaxRate: String(data.defaultTaxRate),
        paymentTermsDays: data.paymentTermsDays,
        defaultTemplate: data.defaultTemplate,
        prefix: data.prefix.toUpperCase(),
        stampAmount: String(data.stampAmount),
        footerNote: data.footerNote,
        updatedAt: new Date(),
      })
      .where(eq(billingSettings.organizationId, c.session.organizationId))
    return { ok: true }
  })

// ---------------------------------------------------------------------------
// Factures
// ---------------------------------------------------------------------------

export type InvoiceRow = {
  id: string
  number: string
  status: InvoiceStatus
  clientName: string
  issueDate: string
  dueDate: string
  currency: string
  total: number
  paid: number
  balance: number
}

async function paidByInvoice(orgId: string, ids?: string[]) {
  const rows = await db
    .select({ invoiceId: invoicePayment.invoiceId, paid: sql<string>`coalesce(sum(${invoicePayment.amount}), 0)` })
    .from(invoicePayment)
    .where(ids ? and(eq(invoicePayment.organizationId, orgId), inArray(invoicePayment.invoiceId, ids)) : eq(invoicePayment.organizationId, orgId))
    .groupBy(invoicePayment.invoiceId)
  return new Map(rows.map((r) => [r.invoiceId, Number(r.paid)]))
}

const listInput = z
  .object({ today: z.string(), q: z.string().max(100).optional(), status: z.string().optional() })
  .optional()

export const listInvoices = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(listInput)
  .handler(async ({ data, context }): Promise<InvoiceRow[]> => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const today = data?.today ?? localToday()
    const rows = await db.select().from(invoice).where(eq(invoice.organizationId, orgId)).orderBy(desc(invoice.issueDate), desc(invoice.number))
    const paid = await paidByInvoice(orgId)
    const q = data?.q?.trim().toLowerCase()
    return rows
      .map((r) => {
        const total = num(r.total)
        const p = paid.get(r.id) ?? 0
        const status = deriveStatus({ status: r.status, total, paid: p, dueDate: r.dueDate }, today, currencyDecimals(r.currency))
        return {
          id: r.id,
          number: r.number,
          status,
          clientName: r.clientName,
          issueDate: r.issueDate,
          dueDate: r.dueDate,
          currency: r.currency,
          total,
          paid: p,
          balance: status === "draft" || status === "void" ? 0 : roundTo(total - p, currencyDecimals(r.currency)),
        }
      })
      .filter((r) => (data?.status && data.status !== "all" ? r.status === data.status : true))
      .filter((r) => (q ? r.number.toLowerCase().includes(q) || r.clientName.toLowerCase().includes(q) : true))
  })

export const getInvoice = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), today: z.string() }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const [inv] = await db
      .select()
      .from(invoice)
      .where(and(eq(invoice.id, data.id), eq(invoice.organizationId, c.session.organizationId)))
      .limit(1)
    if (!inv) throw new Error("Facture introuvable")
    const items = await db.select().from(invoiceItem).where(eq(invoiceItem.invoiceId, inv.id)).orderBy(asc(invoiceItem.position))
    const payments = await db
      .select()
      .from(invoicePayment)
      .where(eq(invoicePayment.invoiceId, inv.id))
      .orderBy(asc(invoicePayment.paidAt), asc(invoicePayment.createdAt))
    const settings = toSettings(await ensureSettings(c.session.organizationId, c.session.currency))
    const [ct] = inv.contactId ? await db.select({ phone: contact.phone }).from(contact).where(eq(contact.id, inv.contactId)).limit(1) : []
    const decimals = currencyDecimals(inv.currency)
    const paid = roundTo(payments.reduce((n, p) => n + num(p.amount), 0), decimals)
    const total = num(inv.total)
    return {
      invoice: {
        id: inv.id,
        number: inv.number,
        storedStatus: inv.status,
        status: deriveStatus({ status: inv.status, total, paid, dueDate: inv.dueDate }, data.today, decimals),
        companyId: inv.companyId,
        contactId: inv.contactId,
        clientName: inv.clientName,
        clientAddress: inv.clientAddress,
        clientTaxId: inv.clientTaxId,
        clientEmail: inv.clientEmail,
        contactPhone: ct?.phone ?? null,
        emailedAt: inv.emailedAt,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        template: inv.template,
        currency: inv.currency,
        subtotal: num(inv.subtotal),
        taxTotal: num(inv.taxTotal),
        stamp: num(inv.stamp),
        total,
        notes: inv.notes,
        shareToken: inv.shareToken,
        paid,
        balance: roundTo(total - paid, decimals),
      },
      items: items.map((i) => ({ id: i.id, description: i.description, quantity: num(i.quantity), unitPrice: num(i.unitPrice), taxRate: num(i.taxRate) })),
      payments: payments.map((p) => ({ id: p.id, amount: num(p.amount), paidAt: p.paidAt, method: p.method, reference: p.reference })),
      issuer: settings,
    }
  })

const itemInput = z.object({
  description: z.string().trim().min(1, "La description est requise").max(300),
  quantity: z.number().min(0.001, "Quantité invalide").max(1_000_000),
  unitPrice: z.number().min(0, "Prix invalide").max(1_000_000_000),
  taxRate: z.number().min(0).max(100),
})

const saveInput = z.object({
  id: z.string().min(1).optional(),
  companyId: z.string().nullish().transform((v) => v || null),
  contactId: z.string().nullish().transform((v) => v || null),
  clientName: z.string().trim().min(1, "Le client est requis").max(200),
  clientAddress: optText(300),
  clientTaxId: optText(60),
  clientEmail: z.string().trim().toLowerCase().email("E-mail du client invalide").nullish().or(z.literal("")).transform((v) => v || null),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'émission invalide"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'échéance invalide"),
  template: z.enum(INVOICE_TEMPLATES),
  applyStamp: z.boolean().default(false),
  notes: optText(1000),
  items: z.array(itemInput).min(1, "Ajoutez au moins une ligne").max(100),
})

export const saveInvoice = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    if (data.dueDate < data.issueDate) throw new Error("L'échéance doit être postérieure à la date d'émission")
    if (data.companyId) {
      const [co] = await db.select({ id: company.id }).from(company).where(and(eq(company.id, data.companyId), eq(company.organizationId, orgId))).limit(1)
      if (!co) throw new Error("Entreprise invalide")
    }
    if (data.contactId) {
      const [ct] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId))).limit(1)
      if (!ct) throw new Error("Contact invalide")
    }
    const settings = await ensureSettings(orgId, c.session.currency)
    const decimals = currencyDecimals(c.session.currency)
    const totals = computeTotals(data.items, data.applyStamp ? num(settings.stampAmount) : 0, decimals)

    const base = {
      companyId: data.companyId,
      contactId: data.contactId,
      clientName: data.clientName,
      clientAddress: data.clientAddress,
      clientTaxId: data.clientTaxId,
      clientEmail: data.clientEmail,
      issueDate: data.issueDate,
      dueDate: data.dueDate,
      template: data.template,
      subtotal: String(totals.subtotal),
      taxTotal: String(totals.taxTotal),
      stamp: String(totals.stamp),
      total: String(totals.total),
      notes: data.notes,
      updatedAt: new Date(),
    }

    return db.transaction(async (tx) => {
      let id = data.id
      if (id) {
        const [existing] = await tx.select({ status: invoice.status }).from(invoice).where(and(eq(invoice.id, id), eq(invoice.organizationId, orgId))).limit(1)
        if (!existing) throw new Error("Facture introuvable")
        if (existing.status !== "draft") throw new Error("Seul un brouillon peut être modifié. Annulez la facture pour en créer une nouvelle.")
        await tx.update(invoice).set(base).where(eq(invoice.id, id))
        await tx.delete(invoiceItem).where(eq(invoiceItem.invoiceId, id))
      } else {
        // Numérotation continue : incrément atomique du compteur de l'espace.
        const [counter] = await tx
          .update(billingSettings)
          .set({ nextNumber: sql`${billingSettings.nextNumber} + 1` })
          .where(eq(billingSettings.organizationId, orgId))
          .returning({ next: billingSettings.nextNumber, prefix: billingSettings.prefix })
        if (!counter) throw new Error("Réglages de facturation introuvables")
        const seq = counter.next - 1
        const year = data.issueDate.slice(0, 4)
        id = newId()
        await tx.insert(invoice).values({
          id,
          organizationId: orgId,
          number: `${counter.prefix}-${year}-${String(seq).padStart(4, "0")}`,
          status: "draft",
          currency: c.session.currency,
          shareToken: newId().replace(/-/g, ""),
          ...base,
        })
      }
      await tx.insert(invoiceItem).values(
        data.items.map((i, position) => ({
          id: newId(),
          invoiceId: id!,
          position,
          description: i.description,
          quantity: String(i.quantity),
          unitPrice: String(i.unitPrice),
          taxRate: String(i.taxRate),
        })),
      )
      return { id }
    })
  })

export const setInvoiceStatus = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), status: z.enum(["sent", "void"]) }))
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const [inv] = await db.select().from(invoice).where(and(eq(invoice.id, data.id), eq(invoice.organizationId, orgId))).limit(1)
    if (!inv) throw new Error("Facture introuvable")
    if (data.status === "sent") {
      if (inv.status !== "draft") throw new Error("Seul un brouillon peut être marqué comme envoyé")
      if (num(inv.total) <= 0) throw new Error("Le total doit être supérieur à zéro")
    } else {
      if (inv.status === "void") throw new Error("Facture déjà annulée")
      const paid = (await paidByInvoice(orgId, [inv.id])).get(inv.id) ?? 0
      if (paid > 0) throw new Error("Cette facture a des paiements : supprimez-les avant de l'annuler")
    }
    await db.update(invoice).set({ status: data.status, updatedAt: new Date() }).where(eq(invoice.id, inv.id))
    if (data.status === "sent") emitEvent(orgId, "invoice.sent", { id: inv.id, number: inv.number, total: num(inv.total), currency: inv.currency })
    return { ok: true }
  })

export const deleteInvoice = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const [inv] = await db.select({ status: invoice.status }).from(invoice).where(and(eq(invoice.id, data.id), eq(invoice.organizationId, orgId))).limit(1)
    if (!inv) throw new Error("Facture introuvable")
    if (inv.status !== "draft") throw new Error("Seul un brouillon peut être supprimé. Pour une facture émise, utilisez « Annuler ».")
    await db.delete(invoice).where(eq(invoice.id, data.id))
    return { ok: true }
  })

// ---------------------------------------------------------------------------
// Paiements
// ---------------------------------------------------------------------------

export const addPayment = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(
    z.object({
      invoiceId: z.string().min(1),
      amount: z.number().positive("Montant invalide"),
      paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide"),
      method: z.enum(PAYMENT_METHODS),
      reference: optText(100),
    }),
  )
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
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
      const balance = roundTo(num(inv.total) - Number(paid), decimals)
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
    return { ok: true }
  })

export const removePayment = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const deleted = await db
      .delete(invoicePayment)
      .where(and(eq(invoicePayment.id, data.id), eq(invoicePayment.organizationId, orgId)))
      .returning({ id: invoicePayment.id })
    if (deleted.length === 0) throw new Error("Paiement introuvable")
    return { ok: true }
  })

// ---------------------------------------------------------------------------
// Revenus
// ---------------------------------------------------------------------------

export const getBillingStats = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const decimals = currencyDecimals(c.session.currency)
    const today = data.today
    const year = today.slice(0, 4)
    const month = today.slice(0, 7)

    const invoices = await db.select().from(invoice).where(eq(invoice.organizationId, orgId))
    const payments = await db.select().from(invoicePayment).where(eq(invoicePayment.organizationId, orgId))
    const paidMap = new Map<string, number>()
    for (const p of payments) paidMap.set(p.invoiceId, (paidMap.get(p.invoiceId) ?? 0) + num(p.amount))

    const live = invoices.filter((i) => i.status === "sent")
    let outstanding = 0
    let overdue = 0
    let overdueCount = 0
    let outstandingCount = 0
    const unpaid: { id: string; number: string; clientName: string; dueDate: string; balance: number; overdue: boolean }[] = []
    for (const i of live) {
      const balance = roundTo(num(i.total) - (paidMap.get(i.id) ?? 0), decimals)
      if (balance <= 0) continue
      const isOverdue = i.dueDate < today
      if (isOverdue) {
        overdue += balance
        overdueCount++
      } else {
        outstanding += balance
        outstandingCount++
      }
      unpaid.push({ id: i.id, number: i.number, clientName: i.clientName, dueDate: i.dueDate, balance, overdue: isOverdue })
    }
    unpaid.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.dueDate.localeCompare(b.dueDate))

    const sumPayments = (prefix: string) => roundTo(payments.filter((p) => p.paidAt.startsWith(prefix)).reduce((n, p) => n + num(p.amount), 0), decimals)
    const billed = invoices.filter((i) => i.status === "sent")
    const invoicedYear = roundTo(billed.filter((i) => i.issueDate.startsWith(year)).reduce((n, i) => n + num(i.total), 0), decimals)

    // 12 derniers mois : facturé (date d'émission) et encaissé (date de paiement).
    const months: string[] = []
    const [ty, tm] = [Number(year), Number(today.slice(5, 7))]
    for (let k = 11; k >= 0; k--) {
      const d = new Date(ty, tm - 1 - k, 1)
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`)
    }
    const series = months.map((m) => ({
      month: m,
      invoiced: roundTo(billed.filter((i) => i.issueDate.startsWith(m)).reduce((n, i) => n + num(i.total), 0), decimals),
      collected: sumPayments(m),
    }))

    const byClient = new Map<string, number>()
    const nameOf = new Map(invoices.map((i) => [i.id, i.clientName]))
    for (const p of payments.filter((x) => x.paidAt.startsWith(year))) {
      const name = nameOf.get(p.invoiceId) ?? "—"
      byClient.set(name, (byClient.get(name) ?? 0) + num(p.amount))
    }
    const topClients = [...byClient.entries()]
      .map(([name, total]) => ({ name, total: roundTo(total, decimals) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)

    const statusOf = (i: (typeof invoices)[number]) =>
      deriveStatus({ status: i.status, total: num(i.total), paid: paidMap.get(i.id) ?? 0, dueDate: i.dueDate }, today, decimals)
    const counts = { draft: 0, sent: 0, partial: 0, paid: 0, overdue: 0, void: 0 } as Record<InvoiceStatus, number>
    for (const i of invoices) counts[statusOf(i)]++

    return {
      collectedMonth: sumPayments(month),
      collectedYear: sumPayments(year),
      invoicedYear,
      outstanding: roundTo(outstanding, decimals),
      outstandingCount,
      overdue: roundTo(overdue, decimals),
      overdueCount,
      series,
      topClients,
      unpaid: unpaid.slice(0, 8),
      counts,
      total: invoices.length,
    }
  })



// ---------------------------------------------------------------------------
// Consultation publique par le client (lien secret, lecture seule)
// ---------------------------------------------------------------------------

export const getPublicInvoice = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(16).max(64).regex(/^[a-f0-9]+$/), today: z.string() }))
  .handler(async ({ data }) => {
    const [inv] = await db.select().from(invoice).where(eq(invoice.shareToken, data.token)).limit(1)
    if (!inv || inv.status === "draft") throw new Error("Facture introuvable")
    const items = await db.select().from(invoiceItem).where(eq(invoiceItem.invoiceId, inv.id)).orderBy(asc(invoiceItem.position))
    const payments = await db.select().from(invoicePayment).where(eq(invoicePayment.invoiceId, inv.id))
    const [s] = await db.select().from(billingSettings).where(eq(billingSettings.organizationId, inv.organizationId)).limit(1)
    const decimals = currencyDecimals(inv.currency)
    const paid = roundTo(payments.reduce((n, p) => n + num(p.amount), 0), decimals)
    const total = num(inv.total)
    return {
      invoice: {
        id: inv.id,
        number: inv.number,
        storedStatus: inv.status,
        status: deriveStatus({ status: inv.status, total, paid, dueDate: inv.dueDate }, data.today, decimals),
        clientName: inv.clientName,
        clientAddress: inv.clientAddress,
        clientTaxId: inv.clientTaxId,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        template: inv.template,
        currency: inv.currency,
        subtotal: num(inv.subtotal),
        taxTotal: num(inv.taxTotal),
        stamp: num(inv.stamp),
        total,
        notes: inv.notes,
        paid,
        balance: roundTo(total - paid, decimals),
      },
      items: items.map((i) => ({ id: i.id, description: i.description, quantity: num(i.quantity), unitPrice: num(i.unitPrice), taxRate: num(i.taxRate) })),
      issuer: s ? toSettings(s) : null,
    }
  })

// ---------------------------------------------------------------------------
// Exports pour la comptabilité
// ---------------------------------------------------------------------------

export const getAccountingData = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const invoices = (await db.select().from(invoice).where(eq(invoice.organizationId, orgId))).filter(
      (i) => i.status === "sent" && i.issueDate >= data.from && i.issueDate <= data.to,
    )
    const ids = invoices.map((i) => i.id)
    const items = ids.length ? await db.select().from(invoiceItem).where(inArray(invoiceItem.invoiceId, ids)) : []
    const payments = (await db.select().from(invoicePayment).where(eq(invoicePayment.organizationId, orgId))).filter(
      (p) => p.paidAt >= data.from && p.paidAt <= data.to,
    )
    const names = new Map((await db.select({ id: invoice.id, number: invoice.number, clientName: invoice.clientName }).from(invoice).where(eq(invoice.organizationId, orgId))).map((i) => [i.id, i]))
    return {
      invoices: invoices.map((i) => ({
        number: i.number,
        issueDate: i.issueDate,
        dueDate: i.dueDate,
        clientName: i.clientName,
        clientTaxId: i.clientTaxId,
        currency: i.currency,
        subtotal: num(i.subtotal),
        taxTotal: num(i.taxTotal),
        stamp: num(i.stamp),
        total: num(i.total),
      })),
      lines: items.map((l) => ({ invoiceId: l.invoiceId, quantity: num(l.quantity), unitPrice: num(l.unitPrice), taxRate: num(l.taxRate) })),
      invoiceIdsByNumber: Object.fromEntries(invoices.map((i) => [i.id, i.number])),
      payments: payments.map((p) => ({
        paidAt: p.paidAt,
        number: names.get(p.invoiceId)?.number ?? "",
        clientName: names.get(p.invoiceId)?.clientName ?? "",
        amount: num(p.amount),
        method: p.method,
        reference: p.reference,
      })),
    }
  })

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export const sendInvoiceEmail = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(
    z.object({
      id: z.string().min(1),
      to: z.string().trim().toLowerCase().email("Adresse e-mail invalide"),
      message: optText(1000),
      lang: z.enum(["fr", "en"]).default("fr"),
      today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  )
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const [inv] = await db.select().from(invoice).where(and(eq(invoice.id, data.id), eq(invoice.organizationId, orgId))).limit(1)
    if (!inv) throw new Error("Facture introuvable")
    if (inv.status !== "sent" || !inv.shareToken) throw new Error("Marquez d'abord la facture comme envoyée pour l'envoyer par e-mail")
    const [settings] = await db.select().from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
    const paid = (await paidByInvoice(orgId, [inv.id])).get(inv.id) ?? 0
    const decimals = currencyDecimals(inv.currency)
    const balance = roundTo(num(inv.total) - paid, decimals)
    const overdue = balance > 0 && inv.dueDate < data.today
    const fr = data.lang === "fr"
    const issuer = settings?.legalName || "Flowproodz"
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
    await db.update(invoice).set({ clientEmail: inv.clientEmail ?? data.to, emailedAt: new Date() }).where(eq(invoice.id, inv.id))
    return { ok: true }
  })
