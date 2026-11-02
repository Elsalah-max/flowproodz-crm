import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { account, member, organization, signupInvite, user } from "@/db/schema"
import { auth } from "./auth"
import { platformAdminOnly } from "./session"
import { CURRENCIES, DEFAULT_CURRENCY, newId, slugify } from "./util"

// Référence qualifiée : Drizzle n'ajoute pas le préfixe de table dans un SELECT sans jointure.
const ORG_ID = sql.raw('"organization"."id"')

export type ClientRow = {
  id: string
  name: string
  createdAt: Date
  currency: string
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
        ownerId: sql<string | null>`(select u.id from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        ownerName: sql<string | null>`(select u.name from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        ownerEmail: sql<string | null>`(select u.email from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        users: sql<number>`(select count(*)::int from member m where m.organization_id = ${ORG_ID})`,
        contacts: sql<number>`(select count(*)::int from contact c where c.organization_id = ${ORG_ID} and c.archived = false)`,
        deals: sql<number>`(select count(*)::int from deal d where d.organization_id = ${ORG_ID} and d.archived = false)`,
        lastLogin: sql<Date | null>`(select max(s.created_at) from session s join member m on m.user_id = s.user_id where m.organization_id = ${ORG_ID})`,
      })
      .from(organization)
      .orderBy(desc(organization.createdAt))

    return { totals, clients }
  })

const createClientInput = z.object({
  organizationName: z.string().trim().min(1, "Nom de l'entreprise requis").max(100),
  ownerName: z.string().trim().min(1, "Nom du responsable requis").max(100),
  ownerEmail: z.string().trim().toLowerCase().email("E-mail invalide"),
  password: z.string().min(8, "8 caractères minimum").max(128),
  currency: z.enum(CURRENCIES).default(DEFAULT_CURRENCY),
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

export type InviteRow = { email: string; note: string | null; createdAt: Date; usedAt: Date | null }

/** E-mails autorisés à créer leur compte (les plus récents d'abord). */
export const listInvites = createServerFn({ method: "GET" })
  .middleware([platformAdminOnly])
  .handler(async (): Promise<InviteRow[]> => db.select().from(signupInvite).orderBy(desc(signupInvite.createdAt)))

const inviteInput = z.object({
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  note: z.string().trim().max(150).optional().transform((v) => v || null),
})

export const addInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(inviteInput)
  .handler(async ({ data }) => {
    const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email)).limit(1)
    if (exists) throw new Error("Un compte existe déjà avec cet e-mail.")
    const inserted = await db.insert(signupInvite).values(data).onConflictDoNothing().returning({ email: signupInvite.email })
    if (inserted.length === 0) throw new Error("Cet e-mail est déjà autorisé.")
    return { ok: true }
  })

export const removeInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ email: z.string().min(1) }))
  .handler(async ({ data }) => {
    await db.delete(signupInvite).where(eq(signupInvite.email, data.email))
    return { ok: true }
  })
