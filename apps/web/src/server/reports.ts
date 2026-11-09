import { createServerFn } from "@tanstack/react-start"
import { and, eq, gte, lt } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, contact, conversation, deal, expense, invoice, invoicePayment, member, user } from "@/db/schema"
import { addDays } from "@/lib/invoice-math"
import { authed } from "./session"

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const input = z.object({ from: day, to: day, today: day })

/** Minuit à Tunis (UTC+1, sans heure d'été) pour une date AAAA-MM-JJ. */
const tunis = (d: string) => new Date(`${d}T00:00:00+01:00`)
const r3 = (v: number) => Math.round(v * 1000) / 1000
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null)

export type ReportData = Awaited<ReturnType<typeof buildReport>>

async function buildReport(orgId: string, isOwner: boolean, data: z.infer<typeof input>) {
  const from = tunis(data.from)
  const to = tunis(addDays(data.to, 1))
  const inPeriod = (d: Date | null) => !!d && d >= from && d < to
  const inDays = (d: string | null) => !!d && d >= data.from && d <= data.to
  const now = new Date()

  const [team, deals, contacts, acts, invoices, payments, convs, expenses] = await Promise.all([
    db.select({ id: user.id, name: user.name, role: member.role }).from(member).innerJoin(user, eq(user.id, member.userId)).where(eq(member.organizationId, orgId)),
    db.select({ id: deal.id, amount: deal.amount, stage: deal.stage, ownerId: deal.ownerId, contactId: deal.contactId, createdAt: deal.createdAt, updatedAt: deal.updatedAt }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.archived, false))),
    db.select({ id: contact.id, status: contact.status, source: contact.source, campaign: contact.campaign, createdAt: contact.createdAt }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.archived, false))),
    db.select({ ownerId: activity.ownerId, doneBy: activity.doneBy, done: activity.done, dueDate: activity.dueDate, completedAt: activity.completedAt }).from(activity).where(eq(activity.organizationId, orgId)),
    db.select({ id: invoice.id, status: invoice.status, clientName: invoice.clientName, issueDate: invoice.issueDate, dueDate: invoice.dueDate, total: invoice.total, withholding: invoice.withholding, subtotal: invoice.subtotal }).from(invoice).where(eq(invoice.organizationId, orgId)),
    db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount, paidAt: invoicePayment.paidAt }).from(invoicePayment).where(eq(invoicePayment.organizationId, orgId)),
    db.select({ assignedTo: conversation.assignedTo, status: conversation.status }).from(conversation).where(eq(conversation.organizationId, orgId)),
    isOwner
      ? db.select({ amount: expense.amount, spentAt: expense.spentAt }).from(expense).where(and(eq(expense.organizationId, orgId), gte(expense.spentAt, addDays(data.to, -400)), lt(expense.spentAt, addDays(data.to, 1))))
      : Promise.resolve([] as { amount: string; spentAt: string }[]),
  ])

  const amount = (d: { amount: string }) => Number(d.amount)
  const won = deals.filter((d) => d.stage === "Gagnée")
  const lost = deals.filter((d) => d.stage === "Perdue")
  const wonP = won.filter((d) => inPeriod(d.updatedAt))
  const lostP = lost.filter((d) => inPeriod(d.updatedAt))

  // Factures émises (hors brouillons et annulées) et encaissements.
  const issued = invoices.filter((i) => i.status === "sent")
  const paidBy = new Map<string, number>()
  for (const p of payments) paidBy.set(p.invoiceId, (paidBy.get(p.invoiceId) ?? 0) + Number(p.amount))
  const balanceOf = (i: (typeof invoices)[number]) => r3(Number(i.total) - Number(i.withholding) - (paidBy.get(i.id) ?? 0))
  const issuedP = issued.filter((i) => inDays(i.issueDate))
  const collectedP = payments.filter((p) => inDays(p.paidAt)).reduce((n, p) => n + Number(p.amount), 0)

  const open = issued.filter((i) => balanceOf(i) > 0.0005)
  const aging = [
    { key: "notDue", min: -Infinity, max: 0 },
    { key: "d30", min: 1, max: 30 },
    { key: "d60", min: 31, max: 60 },
    { key: "d90", min: 61, max: 90 },
    { key: "d90plus", min: 91, max: Infinity },
  ].map((b) => {
    const list = open.filter((i) => {
      const late = Math.round((tunis(data.today).getTime() - tunis(i.dueDate).getTime()) / 86_400_000)
      return late >= b.min && late <= b.max
    })
    return { key: b.key, count: list.length, amount: r3(list.reduce((n, i) => n + balanceOf(i), 0)) }
  })

  const newContacts = contacts.filter((c) => inPeriod(c.createdAt))
  const summary = {
    invoiced: r3(issuedP.reduce((n, i) => n + Number(i.total), 0)),
    invoiceCount: issuedP.length,
    collected: r3(collectedP),
    unpaid: r3(open.reduce((n, i) => n + balanceOf(i), 0)),
    overdue: r3(aging.slice(1).reduce((n, b) => n + b.amount, 0)),
    wonValue: wonP.reduce((n, d) => n + amount(d), 0),
    wonCount: wonP.length,
    lostValue: lostP.reduce((n, d) => n + amount(d), 0),
    lostCount: lostP.length,
    winRate: pct(wonP.length, wonP.length + lostP.length),
    newContacts: newContacts.length,
    newClients: newContacts.filter((c) => c.status === "actif").length,
    expenses: isOwner ? r3(expenses.filter((e) => inDays(e.spentAt)).reduce((n, e) => n + Number(e.amount), 0)) : null,
  }

  // 12 mois glissants se terminant au mois de fin de période.
  const months: { month: string; invoiced: number; collected: number; won: number; expenses: number | null }[] = []
  for (let i = 11; i >= 0; i--) {
    const [y, m] = data.to.split("-").map(Number) as [number, number]
    const d = new Date(Date.UTC(y, m - 1 - i, 1))
    months.push({ month: d.toISOString().slice(0, 7), invoiced: 0, collected: 0, won: 0, expenses: isOwner ? 0 : null })
  }
  const slot = (ym: string) => months.find((x) => x.month === ym)
  const tunisMonth = (d: Date) => new Date(d.getTime() + 3600_000).toISOString().slice(0, 7)
  for (const i of issued) { const s = slot(i.issueDate.slice(0, 7)); if (s) s.invoiced += Number(i.total) }
  for (const p of payments) { const s = slot(p.paidAt.slice(0, 7)); if (s) s.collected += Number(p.amount) }
  for (const d of won) { const s = slot(tunisMonth(d.updatedAt)); if (s) s.won += amount(d) }
  for (const e of expenses) { const s = slot(e.spentAt.slice(0, 7)); if (s && s.expenses !== null) s.expenses += Number(e.amount) }
  for (const s of months) {
    s.invoiced = r3(s.invoiced)
    s.collected = r3(s.collected)
    s.won = r3(s.won)
    if (s.expenses !== null) s.expenses = r3(s.expenses)
  }

  // Équipe : opportunités, activités faites sur la période, retards et conversations ouvertes.
  const people = [...team.map((m) => ({ id: m.id as string | null, name: m.name })), { id: null, name: "" }]
  const teamRows = people
    .map((p) => {
      const mine = deals.filter((d) => d.ownerId === p.id)
      const w = mine.filter((d) => d.stage === "Gagnée" && inPeriod(d.updatedAt))
      const l = mine.filter((d) => d.stage === "Perdue" && inPeriod(d.updatedAt))
      const openDeals = mine.filter((d) => d.stage !== "Gagnée" && d.stage !== "Perdue")
      return {
        id: p.id,
        name: p.name,
        openCount: openDeals.length,
        openValue: openDeals.reduce((n, d) => n + amount(d), 0),
        createdCount: mine.filter((d) => inPeriod(d.createdAt)).length,
        wonCount: w.length,
        wonValue: w.reduce((n, d) => n + amount(d), 0),
        lostCount: l.length,
        winRate: pct(w.length, w.length + l.length),
        activitiesDone: acts.filter((a) => a.done && (a.doneBy ?? a.ownerId) === p.id && inPeriod(a.completedAt)).length,
        activitiesLate: acts.filter((a) => !a.done && a.ownerId === p.id && a.dueDate && a.dueDate < now).length,
        openConversations: convs.filter((c) => c.assignedTo === p.id && c.status === "open").length,
      }
    })
    // La ligne « non attribué » n'apparaît que si elle contient quelque chose.
    .filter((r) => r.id !== null || r.openCount + r.createdCount + r.wonCount + r.lostCount + r.activitiesDone + r.activitiesLate + r.openConversations > 0)
    .sort((a, b) => b.wonValue - a.wonValue || b.activitiesDone - a.activitiesDone)

  // Origine des contacts créés sur la période : combien sont devenus clients, et ventes gagnées associées.
  const contactSource = new Map(contacts.map((c) => [c.id, c.source ?? ""]))
  const group = (key: (c: (typeof contacts)[number]) => string | null) => {
    const map = new Map<string, { name: string; contacts: number; clients: number; wonValue: number }>()
    for (const c of newContacts) {
      const k = key(c)
      if (k === null) continue
      const e = map.get(k) ?? { name: k, contacts: 0, clients: 0, wonValue: 0 }
      e.contacts++
      if (c.status === "actif") e.clients++
      map.set(k, e)
    }
    return map
  }
  const sourcesMap = group((c) => c.source ?? "")
  for (const d of wonP) {
    const src = d.contactId ? contactSource.get(d.contactId) : undefined
    if (src === undefined) continue
    const e = sourcesMap.get(src) ?? { name: src, contacts: 0, clients: 0, wonValue: 0 }
    e.wonValue += amount(d)
    sourcesMap.set(src, e)
  }
  const sources = [...sourcesMap.values()].map((s) => ({ ...s, rate: pct(s.clients, s.contacts) })).sort((a, b) => b.contacts - a.contacts || b.wonValue - a.wonValue)
  const campaigns = [...group((c) => c.campaign || null).values()].map((s) => ({ ...s, rate: pct(s.clients, s.contacts) })).sort((a, b) => b.contacts - a.contacts).slice(0, 10)

  const byClient = new Map<string, { name: string; invoiced: number; paid: number; count: number }>()
  for (const i of issuedP) {
    const e = byClient.get(i.clientName) ?? { name: i.clientName, invoiced: 0, paid: 0, count: 0 }
    e.invoiced += Number(i.total)
    e.paid += paidBy.get(i.id) ?? 0
    e.count++
    byClient.set(i.clientName, e)
  }
  const topClients = [...byClient.values()].map((c) => ({ ...c, invoiced: r3(c.invoiced), paid: r3(c.paid) })).sort((a, b) => b.invoiced - a.invoiced).slice(0, 10)

  return { period: { from: data.from, to: data.to }, summary, months, team: teamRows, sources, campaigns, aging, topClients, isOwner }
}

export const getReports = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(input)
  .handler(async ({ data, context }) => {
    if (data.to < data.from) throw new Error("Période invalide")
    return buildReport(context.session.organizationId, context.session.role === "owner", data)
  })
