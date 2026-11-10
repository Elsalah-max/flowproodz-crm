import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { company, contact, integrationEmail, invoice, invoiceRecurrence } from "@/db/schema"
import { INVOICE_TEMPLATES, addDays, computeTotals, currencyDecimals, roundTo } from "@/lib/invoice-math"
import { RECURRENCE_MODES, addMonthsAnchored, firstDateFrom, monthlyShare } from "@/lib/recurring"
import type { RecurrenceStatus } from "@/lib/recurring"
import { ensureSettings } from "./billing-core"
import { generateRecurringInvoice } from "./recurring-core"
import { authed } from "./session"
import { auditS } from "./audit"
import { idInput, newId, optText } from "./util"

type Ctx = { session: { organizationId: string; currency: string; userId: string } }
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide")

async function stampOf(orgId: string, currency: string) {
  return Number((await ensureSettings(orgId, currency)).stampAmount)
}

function amountOf(r: typeof invoiceRecurrence.$inferSelect, stamp: number, currency: string) {
  return computeTotals(r.items, r.applyStamp ? stamp : 0, currencyDecimals(currency)).total
}

export type RecurrenceRow = {
  id: string
  clientName: string
  status: RecurrenceStatus
  intervalMonths: number
  nextDate: string
  endDate: string | null
  mode: string
  amount: number
  generatedCount: number
  lastError: string | null
  description: string
}

export const listRecurrences = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ today: isoDate }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const stamp = await stampOf(orgId, c.session.currency)
    const decimals = currencyDecimals(c.session.currency)
    const rows = await db.select().from(invoiceRecurrence).where(eq(invoiceRecurrence.organizationId, orgId)).orderBy(desc(invoiceRecurrence.createdAt))
    const list: RecurrenceRow[] = rows.map((r) => ({
      id: r.id,
      clientName: r.clientName,
      status: r.status as RecurrenceStatus,
      intervalMonths: r.intervalMonths,
      nextDate: r.nextDate,
      endDate: r.endDate,
      mode: r.mode,
      amount: amountOf(r, stamp, c.session.currency),
      generatedCount: r.generatedCount,
      lastError: r.lastError,
      description: r.items[0]?.description ?? "",
    }))
    const order = { active: 0, paused: 1, ended: 2 } as const
    list.sort((a, b) => order[a.status] - order[b.status] || a.nextDate.localeCompare(b.nextDate))
    const active = list.filter((r) => r.status === "active")
    const soon = active.filter((r) => r.nextDate <= addDays(data.today, 30))
    return {
      list,
      stats: {
        active: active.length,
        monthly: roundTo(active.reduce((n, r) => n + monthlyShare(r.amount, r.intervalMonths), 0), decimals),
        yearly: roundTo(active.reduce((n, r) => n + monthlyShare(r.amount, r.intervalMonths) * 12, 0), decimals),
        next30Count: soon.length,
        next30Amount: roundTo(soon.reduce((n, r) => n + r.amount, 0), decimals),
      },
    }
  })

export const getRecurrence = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const [r] = await db.select().from(invoiceRecurrence).where(and(eq(invoiceRecurrence.id, data.id), eq(invoiceRecurrence.organizationId, orgId))).limit(1)
    if (!r) throw new Error("Facture récurrente introuvable")
    const stamp = await stampOf(orgId, c.session.currency)
    const totals = computeTotals(r.items, r.applyStamp ? stamp : 0, currencyDecimals(c.session.currency))
    const invoices = await db
      .select({ id: invoice.id, number: invoice.number, issueDate: invoice.issueDate, status: invoice.status, total: invoice.total })
      .from(invoice)
      .where(and(eq(invoice.organizationId, orgId), eq(invoice.recurrenceId, r.id)))
      .orderBy(desc(invoice.issueDate), desc(invoice.number))
    const upcoming: string[] = []
    if (r.status !== "ended") {
      let d = r.nextDate
      for (let i = 0; i < 3 && (!r.endDate || d <= r.endDate); i++) {
        upcoming.push(d)
        d = addMonthsAnchored(d, r.intervalMonths, r.anchorDay)
      }
    }
    const [mail] = await db.select({ id: integrationEmail.organizationId }).from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
    return {
      recurrence: {
        ...r,
        status: r.status as RecurrenceStatus,
        withholdingRate: Number(r.withholdingRate),
        subtotal: totals.subtotal,
        taxTotal: totals.taxTotal,
        stamp: totals.stamp,
        total: totals.total,
      },
      invoices: invoices.map((i) => ({ ...i, total: Number(i.total) })),
      upcoming,
      emailReady: !!mail,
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
  today: isoDate,
  companyId: z.string().nullish().transform((v) => v || null),
  contactId: z.string().nullish().transform((v) => v || null),
  clientName: z.string().trim().min(1, "Le client est requis").max(200),
  clientAddress: optText(300),
  clientTaxId: optText(60),
  clientEmail: z.string().trim().toLowerCase().email("E-mail du client invalide").nullish().or(z.literal("")).transform((v) => v || null),
  template: z.enum(INVOICE_TEMPLATES),
  applyStamp: z.boolean().default(false),
  withholdingRate: z.number().min(0).max(100).default(0),
  notes: optText(1000),
  items: z.array(itemInput).min(1, "Ajoutez au moins une ligne").max(100),
  startDate: isoDate,
  intervalMonths: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  endDate: isoDate.nullish().or(z.literal("")).transform((v) => v || null),
  termsDays: z.number().int().min(0, "Délai invalide").max(365, "Délai invalide"),
  mode: z.enum(RECURRENCE_MODES),
})

export const saveRecurrence = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    if (computeTotals(data.items, 0, 3).total <= 0) throw new Error("Le total doit être supérieur à zéro")
    if (data.mode === "send" && !data.clientEmail) throw new Error("Ajoutez l'e-mail du client pour l'envoi automatique.")
    if (data.endDate && data.endDate < data.startDate) throw new Error("La date de fin doit être après la première facture.")
    if (data.companyId) {
      const [co] = await db.select({ id: company.id }).from(company).where(and(eq(company.id, data.companyId), eq(company.organizationId, orgId))).limit(1)
      if (!co) throw new Error("Entreprise invalide")
    }
    if (data.contactId) {
      const [ct] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId))).limit(1)
      if (!ct) throw new Error("Contact invalide")
    }
    const base = {
      companyId: data.companyId,
      contactId: data.contactId,
      clientName: data.clientName,
      clientAddress: data.clientAddress,
      clientTaxId: data.clientTaxId,
      clientEmail: data.clientEmail,
      template: data.template,
      applyStamp: data.applyStamp,
      withholdingRate: String(data.withholdingRate),
      notes: data.notes,
      items: data.items,
      intervalMonths: data.intervalMonths,
      endDate: data.endDate,
      termsDays: data.termsDays,
      mode: data.mode,
      updatedAt: new Date(),
    }
    if (data.id) {
      const [r] = await db.select().from(invoiceRecurrence).where(and(eq(invoiceRecurrence.id, data.id), eq(invoiceRecurrence.organizationId, orgId))).limit(1)
      if (!r) throw new Error("Facture récurrente introuvable")
      const dateChanged = data.startDate !== r.nextDate
      // Une date passée créerait aussitôt des factures en rattrapage : seule la date actuelle peut rester dans le passé.
      if (dateChanged && data.startDate < data.today) throw new Error("La prochaine facture ne peut pas être dans le passé.")
      const stillEnded = !!data.endDate && data.startDate > data.endDate
      await db
        .update(invoiceRecurrence)
        .set({
          ...base,
          nextDate: data.startDate,
          anchorDay: dateChanged ? Number(data.startDate.slice(8, 10)) : r.anchorDay,
          status: r.status === "ended" ? (stillEnded ? "ended" : "active") : r.status,
          lastError: null,
        })
        .where(eq(invoiceRecurrence.id, r.id))
      return { id: r.id }
    }
    if (data.startDate < data.today) throw new Error("La première facture ne peut pas être dans le passé.")
    const id = newId()
    await db.insert(invoiceRecurrence).values({
      id,
      organizationId: orgId,
      status: "active",
      nextDate: data.startDate,
      anchorDay: Number(data.startDate.slice(8, 10)),
      createdBy: c.session.userId,
      ...base,
    })
    return { id }
  })

export const setRecurrenceStatus = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), status: z.enum(["active", "paused"]), today: isoDate }))
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const [r] = await db.select().from(invoiceRecurrence).where(and(eq(invoiceRecurrence.id, data.id), eq(invoiceRecurrence.organizationId, orgId))).limit(1)
    if (!r) throw new Error("Facture récurrente introuvable")
    if (r.status === "ended") throw new Error("Cette facture récurrente est terminée : modifiez la date de fin pour la relancer.")
    if (data.status === "paused") {
      await db.update(invoiceRecurrence).set({ status: "paused", updatedAt: new Date() }).where(eq(invoiceRecurrence.id, r.id))
      return { ok: true, nextDate: r.nextDate }
    }
    // Reprise : les échéances manquées pendant la pause ne sont pas rattrapées.
    const next = firstDateFrom(r.nextDate, r.intervalMonths, r.anchorDay, data.today)
    if (r.endDate && next > r.endDate) throw new Error("La date de fin est dépassée : modifiez-la avant de reprendre.")
    await db.update(invoiceRecurrence).set({ status: "active", nextDate: next, lastError: null, updatedAt: new Date() }).where(eq(invoiceRecurrence.id, r.id))
    return { ok: true, nextDate: next }
  })

export const deleteRecurrence = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const r = await db.delete(invoiceRecurrence).where(and(eq(invoiceRecurrence.id, data.id), eq(invoiceRecurrence.organizationId, orgId))).returning({ id: invoiceRecurrence.id })
    if (r.length === 0) throw new Error("Facture récurrente introuvable")
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "billing.recurring_deleted", "Facture récurrente supprimée")
    return { ok: true }
  })

/** Crée tout de suite la prochaine facture (datée d'aujourd'hui) ; la date suivante avance d'une période. */
export const runRecurrenceNow = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), today: isoDate }))
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const g = await generateRecurringInvoice(data.id, orgId, data.today, { now: true })
    if (!g) throw new Error("Facture récurrente introuvable")
    return g
  })
