import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { account, member, organization, session, signupInvite, user } from "@/db/schema"
import { PLANS, addMonths, daysBetween, todayTunis } from "@/lib/subscription"
import { auth } from "./auth"
import { inviteMail, platformMailEnabled, sendPlatformMail } from "./platform-mail"
import { platformAdminOnly } from "./session"
import { CURRENCIES, DEFAULT_CURRENCY, newId, slugify } from "./util"

// Référence qualifiée : Drizzle n'ajoute pas le préfixe de table dans un SELECT sans jointure.
const ORG_ID = sql.raw('"organization"."id"')

export type ClientRow = {
  id: string
  name: string
  createdAt: Date
  currency: string
  paidUntil: string | null
  suspendedAt: Date | null
  graceDays: number
  reminderDays: number
  plan: string
  ownerId: string | null
  ownerName: string | null
  ownerEmail: string | null
  users: number
  contacts: number
  deals: number
  lastLogin: Date | null
}

export const getAdminOverview = createServerFn({ method: "GET" })
  .middleware([platformAdminOnly])
  .handler(async () => {
    const [totals = { organizations: 0, users: 0, week: 0, month: 0 }] = await db
      .select({
        organizations: sql<number>`(select count(*)::int from organization)`,
        users: sql<number>`(select count(*)::int from "user")`,
        week: sql<number>`(select count(*)::int from organization where created_at > now() - interval '7 days')`,
        month: sql<number>`(select count(*)::int from organization where created_at > now() - interval '30 days')`,
      })
      .from(sql`(select 1) as t`)

    const clients: ClientRow[] = await db
      .select({
        id: organization.id,
        name: organization.name,
        createdAt: organization.createdAt,
        currency: organization.currency,
        paidUntil: organization.paidUntil,
        suspendedAt: organization.suspendedAt,
        graceDays: organization.graceDays,
        reminderDays: organization.reminderDays,
        plan: organization.plan,
        ownerId: sql<string | null>`(select u.id from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        ownerName: sql<string | null>`(select u.name from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        ownerEmail: sql<string | null>`(select u.email from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        users: sql<number>`(select count(*)::int from member m where m.organization_id = ${ORG_ID})`,
        contacts: sql<number>`(select count(*)::int from contact c where c.organization_id = ${ORG_ID} and c.archived = false)`,
        deals: sql<number>`(select count(*)::int from deal d where d.organization_id = ${ORG_ID} and d.archived = false)`,
        // mapWith : la date brute (sans fuseau, en UTC) est convertie comme une colonne timestamp, sinon décalage d'une heure.
        lastLogin: sql<Date | null>`(select max(s.created_at) from session s join member m on m.user_id = s.user_id where m.organization_id = ${ORG_ID})`.mapWith(session.createdAt),
      })
      .from(organization)
      .orderBy(desc(organization.createdAt))

    return { totals, clients, mailEnabled: platformMailEnabled() }
  })

const createClientInput = z.object({
  organizationName: z.string().trim().min(1, "Nom de l'entreprise requis").max(100),
  ownerName: z.string().trim().min(1, "Nom du responsable requis").max(100),
  ownerEmail: z.string().trim().toLowerCase().email("E-mail invalide"),
  password: z.string().min(8, "8 caractères minimum").max(128),
  currency: z.enum(CURRENCIES).default(DEFAULT_CURRENCY),
  /** Durée de l'abonnement en mois ; 0 = illimité. */
  months: z.number().int().min(0).max(36).default(1),
  plan: z.enum(PLANS).default("essentiel"),
})

/** Crée l'espace d'un client avec son responsable (propriétaire de cet espace). */
export const createClient = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(createClientInput)
  .handler(async ({ data }) => {
    const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.ownerEmail)).limit(1)
    if (exists) throw new Error("Un compte existe déjà avec cet e-mail.")
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const orgId = newId()
    const userId = newId()
    await db.transaction(async (tx) => {
      await tx.insert(organization).values({
        id: orgId,
        name: data.organizationName,
        slug: `${slugify(data.organizationName)}-${orgId.slice(0, 6)}`,
        currency: data.currency,
        paidUntil: data.months > 0 ? addMonths(todayTunis(), data.months) : null,
        plan: data.plan,
      })
      await tx.insert(user).values({ id: userId, name: data.ownerName, email: data.ownerEmail })
      await tx.insert(account).values({
        id: newId(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hash,
      })
      await tx.insert(member).values({ id: newId(), organizationId: orgId, userId, role: "owner" })
    })
    return { id: orgId }
  })

/** Réinitialise le mot de passe du responsable d'un client. */
export const resetClientPassword = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ userId: z.string().min(1), password: z.string().min(8, "8 caractères minimum").max(128) }))
  .handler(async ({ data }) => {
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const updated = await db
      .update(account)
      .set({ password: hash, updatedAt: new Date() })
      .where(and(eq(account.userId, data.userId), eq(account.providerId, "credential")))
      .returning({ id: account.id })
    if (updated.length === 0) throw new Error("Compte introuvable")
    return { ok: true }
  })

export type InviteRow = { email: string; note: string | null; months: number; plan: string; emailSentAt: Date | null; createdAt: Date; usedAt: Date | null }

/** E-mails autorisés à créer leur compte (les plus récents d'abord). */
export const listInvites = createServerFn({ method: "GET" })
  .middleware([platformAdminOnly])
  .handler(async (): Promise<InviteRow[]> => db.select().from(signupInvite).orderBy(desc(signupInvite.createdAt)))

const inviteInput = z.object({
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  note: z.string().trim().max(150).optional().transform((v) => v || null),
  months: z.number().int().min(0).max(36).default(1),
  plan: z.enum(PLANS).default("essentiel"),
})

async function mailInvite(email: string) {
  const res = await sendPlatformMail({ to: email, ...inviteMail() })
  if (res.sent) await db.update(signupInvite).set({ emailSentAt: new Date() }).where(eq(signupInvite.email, email))
  return res.sent
}

export const addInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(inviteInput)
  .handler(async ({ data }) => {
    const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email)).limit(1)
    if (exists) throw new Error("Un compte existe déjà avec cet e-mail.")
    const inserted = await db.insert(signupInvite).values(data).onConflictDoNothing().returning({ email: signupInvite.email })
    if (inserted.length === 0) throw new Error("Cet e-mail est déjà autorisé.")
    return { ok: true, emailSent: await mailInvite(data.email) }
  })

export const removeInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ email: z.string().min(1) }))
  .handler(async ({ data }) => {
    await db.delete(signupInvite).where(eq(signupInvite.email, data.email))
    return { ok: true }
  })

/** Renvoie l'e-mail d'invitation (client qui ne l'a pas reçu). */
export const resendInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ email: z.string().min(1) }))
  .handler(async ({ data }) => {
    if (!platformMailEnabled()) throw new Error("L'envoi d'e-mails n'est pas configuré (SMTP).")
    if (!(await mailInvite(data.email))) throw new Error("Envoi impossible : vérifiez les réglages SMTP.")
    return { ok: true }
  })

const subscriptionInput = z.discriminatedUnion("action", [
  z.object({ orgId: z.string().min(1), action: z.literal("extend"), months: z.number().int().min(1).max(36) }),
  z.object({ orgId: z.string().min(1), action: z.literal("set"), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide") }),
  z.object({ orgId: z.string().min(1), action: z.literal("unlimited") }),
  z.object({ orgId: z.string().min(1), action: z.literal("suspend") }),
  z.object({ orgId: z.string().min(1), action: z.literal("reactivate") }),
  z.object({ orgId: z.string().min(1), action: z.literal("rules"), graceDays: z.number().int().min(0).max(60), reminderDays: z.number().int().min(0).max(60) }),
  z.object({ orgId: z.string().min(1), action: z.literal("plan"), plan: z.enum(PLANS) }),
])

/** Prolonger (client qui a payé), fixer une date, rendre illimité, suspendre ou réactiver un espace client. */
export const setSubscription = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(subscriptionInput)
  .handler(async ({ data, context }) => {
    if (data.orgId === context.session.organizationId && data.action === "suspend") throw new Error("Vous ne pouvez pas suspendre votre propre espace.")
    const [org] = await db.select({ paidUntil: organization.paidUntil, graceDays: organization.graceDays }).from(organization).where(eq(organization.id, data.orgId)).limit(1)
    if (!org) throw new Error("Client introuvable")
    const today = todayTunis()
    let set: Partial<typeof organization.$inferInsert> = { updatedAt: new Date() }
    if (data.action === "extend") {
      // Encore actif, ou payé pendant le délai accordé : on repart de l'échéance ; sinon d'aujourd'hui.
      const base = org.paidUntil && daysBetween(org.paidUntil, today) <= org.graceDays ? org.paidUntil : today
      set = { ...set, paidUntil: addMonths(base, data.months), suspendedAt: null, lastReminder: null }
    } else if (data.action === "set") set = { ...set, paidUntil: data.date, suspendedAt: null, lastReminder: null }
    else if (data.action === "unlimited") set = { ...set, paidUntil: null, suspendedAt: null, lastReminder: null }
    else if (data.action === "suspend") set = { ...set, suspendedAt: new Date() }
    else if (data.action === "reactivate") set = { ...set, suspendedAt: null }
    // Nouveau délai ou rappel : les e-mails déjà envoyés pour cette échéance ne repartent pas.
    else if (data.action === "rules") set = { ...set, graceDays: data.graceDays, reminderDays: data.reminderDays }
    else set = { ...set, plan: data.plan }
    await db.update(organization).set(set).where(eq(organization.id, data.orgId))
    return { ok: true }
  })
