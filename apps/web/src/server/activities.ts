import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, gt, gte, isNotNull, lt, lte  } from "drizzle-orm"
import type {SQL} from "drizzle-orm";
import { z } from "zod"
import { db } from "@/db"
import { activity, company, contact, deal } from "@/db/schema"
import { authed } from "./session"
import { idInput, newId, optText } from "./util"

export const ACTIVITY_TYPES = ["Tâche", "Appel", "Rendez-vous", "Note"] as const
export const ACTIVITY_VIEWS = ["todo", "today", "upcoming", "late", "done", "all"] as const

export type ActivityRow = {
  id: string
  type: string
  title: string
  description: string | null
  dueDate: Date | null
  done: boolean
  completedAt: Date | null
  contactId: string | null
  contactName: string | null
  companyId: string | null
  companyName: string | null
  dealId: string | null
  dealName: string | null
}

const listInput = z.object({
  // « range » : activités dont l'échéance tombe entre dayStart et dayEnd (calendrier).
  view: z.enum([...ACTIVITY_VIEWS, "range"]).default("todo"),
  dayStart: z.string(),
  dayEnd: z.string(),
})

export const listActivities = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(listInput)
  .handler(async ({ data, context }): Promise<ActivityRow[]> => {
    const start = new Date(data.dayStart)
    const end = new Date(data.dayEnd)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new Error("Période invalide")
    const where: SQL[] = [eq(activity.organizationId, context.session.organizationId)]
    switch (data.view) {
      case "todo":
        where.push(eq(activity.done, false))
        break
      case "today":
        where.push(eq(activity.done, false), isNotNull(activity.dueDate), gte(activity.dueDate, start), lte(activity.dueDate, end))
        break
      case "upcoming":
        where.push(eq(activity.done, false), gt(activity.dueDate, end))
        break
      case "late":
        where.push(eq(activity.done, false), lt(activity.dueDate, start))
        break
      case "done":
        where.push(eq(activity.done, true))
        break
      case "range":
        if (end.getTime() - start.getTime() > 100 * 86_400_000) throw new Error("Période trop longue")
        where.push(isNotNull(activity.dueDate), gte(activity.dueDate, start), lte(activity.dueDate, end))
        break
    }
    const rows = await db
      .select({
        id: activity.id,
        type: activity.type,
        title: activity.title,
        description: activity.description,
        dueDate: activity.dueDate,
        done: activity.done,
        completedAt: activity.completedAt,
        contactId: activity.contactId,
        firstName: contact.firstName,
        lastName: contact.lastName,
        companyId: activity.companyId,
        companyName: company.name,
        dealId: activity.dealId,
        dealName: deal.name,
      })
      .from(activity)
      .leftJoin(contact, eq(contact.id, activity.contactId))
      .leftJoin(company, eq(company.id, activity.companyId))
      .leftJoin(deal, eq(deal.id, activity.dealId))
      .where(and(...where))
      .orderBy(data.view === "done" ? desc(activity.completedAt) : asc(activity.dueDate), desc(activity.createdAt))
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      description: r.description,
      dueDate: r.dueDate,
      done: r.done,
      completedAt: r.completedAt,
      contactId: r.contactId,
      contactName: r.firstName ? `${r.firstName} ${r.lastName ?? ""}`.trim() : null,
      companyId: r.companyId,
      companyName: r.companyName,
      dealId: r.dealId,
      dealName: r.dealName,
    }))
  })

const saveInput = z.object({
  id: z.string().min(1).optional(),
  type: z.enum(ACTIVITY_TYPES).default("Tâche"),
  title: z.string().trim().min(1, "Le titre est requis").max(200),
  description: optText(2000),
  dueDate: z.string().nullish().transform((v) => (v ? new Date(v) : null)),
  contactId: z.string().nullish().transform((v) => v || null),
  companyId: z.string().nullish().transform((v) => v || null),
  dealId: z.string().nullish().transform((v) => v || null),
})

export const saveActivity = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    if (data.dueDate && Number.isNaN(data.dueDate.getTime())) throw new Error("Échéance invalide")
    const checks: [string | null, typeof contact | typeof company | typeof deal, string][] = [
      [data.contactId, contact, "Contact invalide"],
      [data.companyId, company, "Entreprise invalide"],
      [data.dealId, deal, "Opportunité invalide"],
    ]
    for (const [id, table, message] of checks) {
      if (!id) continue
      const [found] = await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.id, id), eq(table.organizationId, orgId)))
        .limit(1)
      if (!found) throw new Error(message)
    }
    const values = {
      type: data.type,
      title: data.title,
      description: data.description,
      dueDate: data.dueDate,
      contactId: data.contactId,
      companyId: data.companyId,
      dealId: data.dealId,
    }
    if (data.id) {
      const updated = await db
        .update(activity)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(activity.id, data.id), eq(activity.organizationId, orgId)))
        .returning({ id: activity.id })
      if (updated.length === 0) throw new Error("Activité introuvable")
      return { id: data.id }
    }
    const id = newId()
    await db.insert(activity).values({ id, organizationId: orgId, ownerId: context.session.userId, ...values })
    return { id }
  })

export const setActivityDone = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), done: z.boolean() }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(activity)
      .set({ done: data.done, completedAt: data.done ? new Date() : null, doneBy: data.done ? context.session.userId : null, updatedAt: new Date() })
      .where(and(eq(activity.id, data.id), eq(activity.organizationId, context.session.organizationId)))
      .returning({ id: activity.id })
    if (updated.length === 0) throw new Error("Activité introuvable")
    return { ok: true }
  })

export const deleteActivity = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const deleted = await db
      .delete(activity)
      .where(and(eq(activity.id, data.id), eq(activity.organizationId, context.session.organizationId)))
      .returning({ id: activity.id })
    if (deleted.length === 0) throw new Error("Activité introuvable")
    return { ok: true }
  })
