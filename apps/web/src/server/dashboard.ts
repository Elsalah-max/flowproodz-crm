import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, company, contact, deal } from "@/db/schema"
import { authed } from "./session"
import { DEAL_SOURCES, DEAL_STAGES } from "./util"

/** Prospects sans aucune activité, note ou message depuis N jours (relance oubliée). */
export const getStaleProspects = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ days: z.number().int().min(1).max(365).default(10) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const since = new Date(Date.now() - data.days * 86_400_000)
    const rows = await db.execute(sql`
      select c.id, c.first_name, c.last_name, c.created_at
      from contact c
      where c.organization_id = ${orgId} and c.archived = false and c.status = 'prospect' and c.created_at < ${since}
        and not exists (select 1 from activity a where a.contact_id = c.id and a.created_at >= ${since})
        and not exists (select 1 from contact_note n where n.contact_id = c.id and n.created_at >= ${since})
        and not exists (select 1 from conversation v join message m on m.conversation_id = v.id where v.contact_id = c.id and m.created_at >= ${since})
      order by c.created_at asc limit 10`)
    return { days: data.days, prospects: rows.rows.map((r: any) => ({ id: r.id as string, name: `${r.first_name} ${r.last_name}`.trim(), since: (r.created_at as Date).toISOString() })) }
  })

const input = z.object({
  from: z.string(),
  to: z.string(),
  dayStart: z.string(),
  dayEnd: z.string(),
  unit: z.enum(["week", "month", "year"]).default("month"),
})

type Unit = "week" | "month" | "year"

/** Variation en % entre deux périodes ; null = « nouveau » (pas de période précédente). */
function delta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null
  return Math.round(((current - previous) / previous) * 100)
}

function bucketStart(d: Date, unit: Unit) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  if (unit === "week") x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  if (unit === "month") x.setDate(1)
  if (unit === "year") {
    x.setMonth(0)
    x.setDate(1)
  }
  return x
}

function stepBack(d: Date, unit: Unit) {
  const x = new Date(d)
  if (unit === "week") x.setDate(x.getDate() - 7)
  if (unit === "month") x.setMonth(x.getMonth() - 1)
  if (unit === "year") x.setFullYear(x.getFullYear() - 1)
  return x
}

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(input)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const from = new Date(data.from)
    const to = new Date(data.to)
    const dayStart = new Date(data.dayStart)
    const dayEnd = new Date(data.dayEnd)
    if ([from, to, dayStart, dayEnd].some((d) => Number.isNaN(d.getTime())) || to <= from) {
      throw new Error("Période invalide")
    }
    const length = to.getTime() - from.getTime()
    const prevFrom = new Date(from.getTime() - length)

    const deals = await db
      .select({
        id: deal.id,
        name: deal.name,
        amount: deal.amount,
        stage: deal.stage,
        probability: deal.probability,
        source: deal.source,
        createdAt: deal.createdAt,
        updatedAt: deal.updatedAt,
        companyId: deal.companyId,
        companyName: company.name,
      })
      .from(deal)
      .leftJoin(company, eq(company.id, deal.companyId))
      .where(and(eq(deal.organizationId, orgId), eq(deal.archived, false)))
    const amountOf = (d: { amount: string }) => Number(d.amount)
    const inRange = (d: Date, a: Date, b: Date) => d >= a && d < b
    const isOpen = (s: string) => s !== "Gagnée" && s !== "Perdue"

    const contacts = await db
      .select({ status: contact.status, createdAt: contact.createdAt })
      .from(contact)
      .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false)))
    const prospects = contacts.filter((c) => c.status === "prospect")
    const open = deals.filter((d) => isOpen(d.stage))
    const won = deals.filter((d) => d.stage === "Gagnée")
    const lost = deals.filter((d) => d.stage === "Perdue")

    const wonIn = (a: Date, b: Date) => won.filter((d) => inRange(d.updatedAt, a, b))
    const lostIn = (a: Date, b: Date) => lost.filter((d) => inRange(d.updatedAt, a, b))
    const wonNow = wonIn(from, to)
    const wonPrev = wonIn(prevFrom, from)
    const revenueNow = wonNow.reduce((n, d) => n + amountOf(d), 0)
    const revenuePrev = wonPrev.reduce((n, d) => n + amountOf(d), 0)
    const createdValue = (a: Date, b: Date) =>
      deals.filter((d) => inRange(d.createdAt, a, b)).reduce((n, d) => n + amountOf(d), 0)

    const kpis = {
      prospects: {
        value: prospects.length,
        delta: delta(
          prospects.filter((c) => inRange(c.createdAt, from, to)).length,
          prospects.filter((c) => inRange(c.createdAt, prevFrom, from)).length,
        ),
      },
      openDeals: {
        value: open.length,
        delta: delta(
          deals.filter((d) => inRange(d.createdAt, from, to)).length,
          deals.filter((d) => inRange(d.createdAt, prevFrom, from)).length,
        ),
      },
      pipelineValue: {
        value: open.reduce((n, d) => n + amountOf(d), 0),
        delta: delta(createdValue(from, to), createdValue(prevFrom, from)),
      },
      revenue: { value: revenueNow, delta: delta(revenueNow, revenuePrev) },
    }

    const closedNow = wonNow.length + lostIn(from, to).length
    const closedPrev = wonPrev.length + lostIn(prevFrom, from).length
    const winRate = closedNow > 0 ? Math.round((wonNow.length / closedNow) * 100) : 0
    const winRatePrev = closedPrev > 0 ? Math.round((wonPrev.length / closedPrev) * 100) : 0
    const cycleDays = (list: typeof won) =>
      list.length === 0
        ? 0
        : Math.round(
            list.reduce((n, d) => n + (d.updatedAt.getTime() - d.createdAt.getTime()) / 86_400_000, 0) / list.length,
          )
    const pulse = {
      pipelineValue: kpis.pipelineValue.value,
      weightedValue: open.reduce((n, d) => n + (amountOf(d) * d.probability) / 100, 0),
      winRate,
      winRateDelta: winRate - winRatePrev,
      cycleDays: cycleDays(wonNow),
      cycleDaysDelta: cycleDays(wonNow) - cycleDays(wonPrev),
      inMotion: [...open]
        .sort((a, b) => amountOf(b) - amountOf(a))
        .slice(0, 3)
        .map((d) => ({ id: d.id, name: d.name, company: d.companyName, amount: amountOf(d), stage: d.stage })),
    }

    // Séries par tranche de temps : opportunités créées par étape actuelle, et chiffre d'affaires gagné.
    const count = data.unit === "week" ? 8 : data.unit === "month" ? 12 : 5
    const buckets: { start: Date; qualified: number; proposal: number; negotiation: number; revenue: number }[] = []
    let cursor = bucketStart(new Date(), data.unit)
    for (let i = 0; i < count; i++) {
      buckets.unshift({ start: new Date(cursor), qualified: 0, proposal: 0, negotiation: 0, revenue: 0 })
      cursor = stepBack(cursor, data.unit)
    }
    const bucketOf = (d: Date) => [...buckets].reverse().find((x) => d >= x.start)
    for (const d of deals) {
      const b = bucketOf(d.createdAt)
      if (b) {
        if (d.stage === "Prospect" || d.stage === "Qualification") b.qualified++
        else if (d.stage === "Proposition") b.proposal++
        else if (d.stage === "Négociation") b.negotiation++
      }
      if (d.stage === "Gagnée") {
        const w = bucketOf(d.updatedAt)
        if (w) w.revenue += amountOf(d)
      }
    }
    // Le libellé de chaque tranche est formaté côté navigateur, dans la langue de l'interface.
    const series = buckets.map(({ start, qualified, proposal, negotiation, revenue }) => ({ start: start.toISOString(), qualified, proposal, negotiation, revenue }))
    const speed = { rate: winRate, rateDelta: winRate - winRatePrev }

    // Pipeline par source (valeur des opportunités créées sur la période, comparée à la précédente).
    const channelValue = (src: string, a: Date, b: Date) =>
      deals.filter((d) => (d.source ?? "Autre") === src && inRange(d.createdAt, a, b)).reduce((n, d) => n + amountOf(d), 0)
    const channels = DEAL_SOURCES.map((name) => {
      const value = channelValue(name, from, to)
      return { name, value, delta: delta(value, channelValue(name, prevFrom, from)) }
    })

    const byStage = DEAL_STAGES.map((stage) => {
      const list = deals.filter((d) => d.stage === stage)
      return { stage, count: list.length, total: list.reduce((n, d) => n + amountOf(d), 0) }
    })

    const lifecycle = ["prospect", "actif", "inactif"].map((status) => ({
      status,
      count: contacts.filter((c) => c.status === status).length,
    }))

    const byCompany = new Map<string, { name: string; total: number; count: number }>()
    for (const d of deals) {
      if (!d.companyId || d.stage === "Perdue") continue
      const e = byCompany.get(d.companyId) ?? { name: d.companyName ?? "—", total: 0, count: 0 }
      e.total += amountOf(d)
      e.count++
      byCompany.set(d.companyId, e)
    }
    const topCompanies = [...byCompany.values()].sort((a, b) => b.total - a.total).slice(0, 5)

    const today = await db
      .select({ id: activity.id, type: activity.type, title: activity.title, dueDate: activity.dueDate, done: activity.done })
      .from(activity)
      .where(
        and(
          eq(activity.organizationId, orgId),
          gte(activity.dueDate, dayStart),
          lt(activity.dueDate, new Date(dayEnd.getTime() + 1)),
        ),
      )
      .orderBy(asc(activity.dueDate), desc(activity.createdAt))
    const [late = { n: 0 }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(activity)
      .where(and(eq(activity.organizationId, orgId), eq(activity.done, false), lt(activity.dueDate, dayStart)))

    return {
      kpis,
      pulse,
      series,
      seriesUnit: data.unit,
      speed,
      channels,
      byStage,
      lifecycle,
      topCompanies,
      today,
      lateActivities: late.n,
      hasData: contacts.length + deals.length > 0,
    }
  })
