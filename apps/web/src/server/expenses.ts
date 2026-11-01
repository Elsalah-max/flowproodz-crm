import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, gte, ilike, lte, or } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { expense, invoicePayment } from "@/db/schema"
import { currencyDecimals, roundTo } from "@/lib/invoice-math"
import { ownerOnly } from "./session"
import { EXPENSE_CATEGORIES, idInput, likePattern, newId, optText } from "./util"

// Dépenses et résultats : réservés au propriétaire (les salaires sont des données sensibles).

const DAY = /^\d{4}-\d{2}-\d{2}$/
const num = (v: string | null | undefined) => Number(v ?? 0)

export type ExpenseRow = {
  id: string
  spentAt: string
  category: string
  label: string
  amount: number
  supplier: string | null
  notes: string | null
}

export const listExpenses = createServerFn({ method: "GET" })
  .middleware([ownerOnly])
  .validator(
    z.object({
      from: z.string().regex(DAY),
      to: z.string().regex(DAY),
      category: z.enum(EXPENSE_CATEGORIES).optional(),
      q: z.string().max(100).optional(),
    }),
  )
  .handler(async ({ data, context }): Promise<ExpenseRow[]> => {
    const where = [
      eq(expense.organizationId, context.session.organizationId),
      gte(expense.spentAt, data.from),
      lte(expense.spentAt, data.to),
    ]
    if (data.category) where.push(eq(expense.category, data.category))
    if (data.q?.trim()) {
      const p = likePattern(data.q)
      where.push(or(ilike(expense.label, p), ilike(expense.supplier, p), ilike(expense.notes, p))!)
    }
    const rows = await db
      .select()
      .from(expense)
      .where(and(...where))
      .orderBy(desc(expense.spentAt), desc(expense.createdAt))
    return rows.map((r) => ({
      id: r.id,
      spentAt: r.spentAt,
      category: r.category,
      label: r.label,
      amount: num(r.amount),
      supplier: r.supplier,
      notes: r.notes,
    }))
  })

const saveInput = z.object({
  id: z.string().min(1).optional(),
  spentAt: z.string().regex(DAY, "Date invalide"),
  category: z.enum(EXPENSE_CATEGORIES),
  label: z.string().trim().min(1, "Le libellé est requis").max(200),
  amount: z.number().positive("Le montant doit être supérieur à 0").max(1e11),
  supplier: optText(200),
  notes: optText(1000),
})

export const saveExpense = createServerFn({ method: "POST" })
  .middleware([ownerOnly])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const values = {
      spentAt: data.spentAt,
      category: data.category,
      label: data.label,
      amount: roundTo(data.amount, currencyDecimals(context.session.currency)).toString(),
      supplier: data.supplier,
      notes: data.notes,
    }
    if (data.id) {
      const updated = await db
        .update(expense)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(expense.id, data.id), eq(expense.organizationId, orgId)))
        .returning({ id: expense.id })
      if (updated.length === 0) throw new Error("Dépense introuvable")
      return { id: data.id }
    }
    const id = newId()
    await db.insert(expense).values({ id, organizationId: orgId, createdBy: context.session.userId, ...values })
    return { id }
  })

export const deleteExpense = createServerFn({ method: "POST" })
  .middleware([ownerOnly])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const deleted = await db
      .delete(expense)
      .where(and(eq(expense.id, data.id), eq(expense.organizationId, context.session.organizationId)))
      .returning({ id: expense.id })
    if (deleted.length === 0) throw new Error("Dépense introuvable")
    return { ok: true }
  })

/** Résultats d'une année et de la précédente : encaissé, dépenses et bénéfice, mois par mois. */
export const getResults = createServerFn({ method: "GET" })
  .middleware([ownerOnly])
  // upTo : dernier mois pris en compte (année en cours → comparer à période égale avec N-1).
  .validator(z.object({ year: z.number().int().min(2000).max(2100), upTo: z.number().int().min(1).max(12).default(12) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const decimals = currencyDecimals(context.session.currency)
    const from = `${data.year - 1}-01-01`
    const to = `${data.year}-12-31`
    const payments = await db
      .select({ paidAt: invoicePayment.paidAt, amount: invoicePayment.amount })
      .from(invoicePayment)
      .where(and(eq(invoicePayment.organizationId, orgId), gte(invoicePayment.paidAt, from), lte(invoicePayment.paidAt, to)))
    const expenses = await db
      .select({ spentAt: expense.spentAt, amount: expense.amount, category: expense.category })
      .from(expense)
      .where(and(eq(expense.organizationId, orgId), gte(expense.spentAt, from), lte(expense.spentAt, to)))

    const sum = (rows: { date: string; amount: string }[], prefix: string) =>
      roundTo(rows.filter((r) => r.date.startsWith(prefix)).reduce((n, r) => n + num(r.amount), 0), decimals)
    const pay = payments.map((p) => ({ date: p.paidAt, amount: p.amount }))
    const exp = expenses.map((e) => ({ date: e.spentAt, amount: e.amount }))

    const months = Array.from({ length: 12 }, (_, i) => {
      const m = String(i + 1).padStart(2, "0")
      const cur = `${data.year}-${m}`
      const prev = `${data.year - 1}-${m}`
      const collected = sum(pay, cur)
      const spent = sum(exp, cur)
      const prevCollected = sum(pay, prev)
      const prevSpent = sum(exp, prev)
      return {
        month: cur,
        collected,
        spent,
        profit: roundTo(collected - spent, decimals),
        prevCollected,
        prevSpent,
        prevProfit: roundTo(prevCollected - prevSpent, decimals),
      }
    })
    const byCategory = (y: number) => {
      const map = new Map<string, number>()
      for (const e of expenses)
        if (e.spentAt.startsWith(String(y)) && Number(e.spentAt.slice(5, 7)) <= data.upTo) map.set(e.category, (map.get(e.category) ?? 0) + num(e.amount))
      return map
    }
    const catNow = byCategory(data.year)
    const catPrev = byCategory(data.year - 1)
    const categories = EXPENSE_CATEGORIES.map((c) => ({
      category: c,
      amount: roundTo(catNow.get(c) ?? 0, decimals),
      previous: roundTo(catPrev.get(c) ?? 0, decimals),
    }))
      .filter((c) => c.amount > 0 || c.previous > 0)
      .sort((a, b) => b.amount - a.amount)

    return { year: data.year, upTo: data.upTo, months, categories }
  })
