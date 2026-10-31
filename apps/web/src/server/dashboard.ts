import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { activity, company, contact, deal } from "@/db/schema"
import { authed } from "./session"
import { DEAL_STAGES } from "./util"

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ dayEnd: z.string(), monthStart: z.string() }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const dayEnd = new Date(data.dayEnd)
    const monthStart = new Date(data.monthStart)
    if (Number.isNaN(dayEnd.getTime()) || Number.isNaN(monthStart.getTime())) throw new Error("Période invalide")

    const [contacts = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(contact)
      .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false)))
    const [companies = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(company)
      .where(and(eq(company.organizationId, orgId), eq(company.archived, false)))

    const stageRows = await db
      .select({
        stage: deal.stage,
        count: sql<number>`count(*)::int`,
        total: sql<string>`coalesce(sum(${deal.amount}), 0)`,
        weighted: sql<string>`coalesce(sum(${deal.amount} * ${deal.probability} / 100.0), 0)`,
      })
      .from(deal)
      .where(and(eq(deal.organizationId, orgId), eq(deal.archived, false)))
      .groupBy(deal.stage)
    const byStage = DEAL_STAGES.map((stage) => {
      const r = stageRows.find((s) => s.stage === stage)
      return { stage, count: r?.count ?? 0, total: Number(r?.total ?? 0), weighted: Number(r?.weighted ?? 0) }
    })
    const open = byStage.filter((s) => s.stage !== "Gagnée" && s.stage !== "Perdue")
    const won = byStage.find((s) => s.stage === "Gagnée")!
    const lost = byStage.find((s) => s.stage === "Perdue")!

    const [wonMonth = { total: "0" }] = await db
      .select({ total: sql<string>`coalesce(sum(${deal.amount}), 0)` })
      .from(deal)
      .where(
        and(
          eq(deal.organizationId, orgId),
          eq(deal.archived, false),
          eq(deal.stage, "Gagnée"),
          sql`${deal.updatedAt} >= ${monthStart}`,
        ),
      )

    const [todo = { open: 0, late: 0 }] = await db
      .select({
        open: sql<number>`count(*)::int`,
        late: sql<number>`count(*) filter (where ${activity.dueDate} < now())::int`,
      })
      .from(activity)
      .where(and(eq(activity.organizationId, orgId), eq(activity.done, false)))

    const upcoming = await db
      .select({ id: activity.id, type: activity.type, title: activity.title, dueDate: activity.dueDate })
      .from(activity)
      .where(and(eq(activity.organizationId, orgId), eq(activity.done, false)))
      .orderBy(sql`${activity.dueDate} asc nulls last`, asc(activity.createdAt))
      .limit(6)

    const recentDeals = await db
      .select({ id: deal.id, name: deal.name, amount: deal.amount, stage: deal.stage, companyName: company.name })
      .from(deal)
      .leftJoin(company, eq(company.id, deal.companyId))
      .where(and(eq(deal.organizationId, orgId), eq(deal.archived, false)))
      .orderBy(desc(deal.createdAt))
      .limit(5)

    const closed = won.count + lost.count
    return {
      contacts: contacts.total,
      companies: companies.total,
      openDeals: open.reduce((n, s) => n + s.count, 0),
      pipelineValue: open.reduce((n, s) => n + s.total, 0),
      weightedValue: open.reduce((n, s) => n + s.weighted, 0),
      wonValue: won.total,
      wonCount: won.count,
      wonThisMonth: Number(wonMonth.total),
      winRate: closed > 0 ? Math.round((won.count / closed) * 100) : null,
      openActivities: todo.open,
      lateActivities: todo.late,
      byStage,
      upcoming,
      recentDeals: recentDeals.map((d) => ({ ...d, amount: Number(d.amount) })),
    }
  })
