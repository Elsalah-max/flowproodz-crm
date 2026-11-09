import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, ilike, or } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { company, contact, deal, member } from "@/db/schema"
import { authed } from "./session"
import { emitEvent } from "./webhooks"
import { onDealWon } from "./automations-core"
import { DEAL_SOURCES, DEAL_STAGES, STAGE_PROBABILITY, idInput, likePattern, newId } from "./util"

export type DealRow = {
  id: string
  name: string
  amount: number
  stage: string
  probability: number
  source: string | null
  expectedCloseAt: Date | null
  contactId: string | null
  contactName: string | null
  companyId: string | null
  companyName: string | null
  ownerId: string | null
}

export const listDeals = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ q: z.string().max(100).optional() }).optional())
  .handler(async ({ data, context }): Promise<DealRow[]> => {
    const where = [eq(deal.organizationId, context.session.organizationId), eq(deal.archived, false)]
    if (data?.q?.trim()) {
      const p = likePattern(data.q)
      where.push(or(ilike(deal.name, p), ilike(company.name, p), ilike(contact.firstName, p), ilike(contact.lastName, p))!)
    }
    const rows = await db
      .select({
        id: deal.id,
        name: deal.name,
        amount: deal.amount,
        stage: deal.stage,
        probability: deal.probability,
        source: deal.source,
        expectedCloseAt: deal.expectedCloseAt,
        contactId: deal.contactId,
        firstName: contact.firstName,
        lastName: contact.lastName,
        companyId: deal.companyId,
        companyName: company.name,
        ownerId: deal.ownerId,
      })
      .from(deal)
      .leftJoin(contact, eq(contact.id, deal.contactId))
      .leftJoin(company, eq(company.id, deal.companyId))
      .where(and(...where))
      .orderBy(desc(deal.createdAt))
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      amount: Number(r.amount),
      stage: r.stage,
      probability: r.probability,
      source: r.source,
      expectedCloseAt: r.expectedCloseAt,
      contactId: r.contactId,
      contactName: r.firstName ? `${r.firstName} ${r.lastName ?? ""}`.trim() : null,
      companyId: r.companyId,
      companyName: r.companyName,
      ownerId: r.ownerId,
    }))
  })

const saveInput = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, "Le titre est requis").max(200),
  amount: z.number().min(0, "Montant invalide").max(1_000_000_000).default(0),
  stage: z.enum(DEAL_STAGES).default("Prospect"),
  source: z.enum(DEAL_SOURCES).nullish().transform((v) => v ?? null),
  expectedCloseAt: z.string().nullish().transform((v) => (v ? new Date(v) : null)),
  contactId: z.string().nullish().transform((v) => v || null),
  companyId: z.string().nullish().transform((v) => v || null),
  /** Responsable ; absent = inchangé (création : l'auteur). */
  ownerId: z.string().nullish(),
})

export const saveDeal = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    if (data.expectedCloseAt && Number.isNaN(data.expectedCloseAt.getTime())) throw new Error("Date de clôture invalide")
    if (data.contactId) {
      const [c] = await db
        .select({ id: contact.id })
        .from(contact)
        .where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId)))
        .limit(1)
      if (!c) throw new Error("Contact invalide")
    }
    if (data.companyId) {
      const [c] = await db
        .select({ id: company.id })
        .from(company)
        .where(and(eq(company.id, data.companyId), eq(company.organizationId, orgId)))
        .limit(1)
      if (!c) throw new Error("Entreprise invalide")
    }
    if (data.ownerId) {
      const [m] = await db
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.userId, data.ownerId), eq(member.organizationId, orgId)))
        .limit(1)
      if (!m) throw new Error("Responsable invalide")
    }
    const owner = data.ownerId === undefined ? {} : { ownerId: data.ownerId || null }
    const values = {
      ...owner,
      name: data.name,
      amount: data.amount.toFixed(2),
      stage: data.stage,
      probability: STAGE_PROBABILITY[data.stage],
      source: data.source,
      expectedCloseAt: data.expectedCloseAt,
      contactId: data.contactId,
      companyId: data.companyId,
    }
    if (data.id) {
      const updated = await db
        .update(deal)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(deal.id, data.id), eq(deal.organizationId, orgId)))
        .returning({ id: deal.id })
      if (updated.length === 0) throw new Error("Opportunité introuvable")
      if (data.stage === "Gagnée") {
        emitEvent(orgId, "deal.won", { id: data.id, name: data.name, amount: data.amount })
        await onDealWon(orgId, data.id)
      }
      return { id: data.id }
    }
    const id = newId()
    await db.insert(deal).values({ id, organizationId: orgId, ownerId: context.session.userId, ...values })
    return { id }
  })

export const moveDeal = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), stage: z.enum(DEAL_STAGES) }))
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(deal)
      .set({ stage: data.stage, probability: STAGE_PROBABILITY[data.stage], updatedAt: new Date() })
      .where(and(eq(deal.id, data.id), eq(deal.organizationId, context.session.organizationId)))
      .returning({ id: deal.id })
    if (updated.length === 0) throw new Error("Opportunité introuvable")
    if (data.stage === "Gagnée") {
      emitEvent(context.session.organizationId, "deal.won", { id: data.id })
      await onDealWon(context.session.organizationId, data.id)
    }
    return { ok: true }
  })

export const archiveDeal = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const updated = await db
      .update(deal)
      .set({ archived: true, updatedAt: new Date() })
      .where(and(eq(deal.id, data.id), eq(deal.organizationId, context.session.organizationId)))
      .returning({ id: deal.id })
    if (updated.length === 0) throw new Error("Opportunité introuvable")
    return { ok: true }
  })
