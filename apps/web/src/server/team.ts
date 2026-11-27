import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { and, asc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { account, member, organization, session, user } from "@/db/schema"
import { auth } from "./auth"
import { authed, notDemo, ownerNotDemo, ownerOnly } from "./session"
import { auditS } from "./audit"
import { CURRENCIES, newId } from "./util"

export type TeamMember = {
  userId: string
  name: string
  email: string
  role: string
  createdAt: Date
}

export const listMembers = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }): Promise<TeamMember[]> => {
    return db
      .select({ userId: user.id, name: user.name, email: user.email, role: member.role, createdAt: member.createdAt })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, context.session.organizationId))
      .orderBy(asc(member.createdAt))
  })

const addInput = z.object({
  name: z.string().trim().min(1, "Nom requis").max(100),
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  password: z.string().min(8, "8 caractères minimum").max(128),
  role: z.enum(["owner", "member"]).default("member"),
})

export const addMember = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(addInput)
  .handler(async ({ data, context }) => {
    const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email)).limit(1)
    if (exists) throw new Error("Un compte existe déjà avec cet e-mail.")
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const userId = newId()
    await db.transaction(async (tx) => {
      await tx.insert(user).values({ id: userId, name: data.name, email: data.email })
      await tx.insert(account).values({
        id: newId(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hash,
      })
      await tx.insert(member).values({
        id: newId(),
        organizationId: context.session.organizationId,
        userId,
        role: data.role,
      })
    })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "team.member_added", `Membre ajouté : ${data.email}`)
    return { ok: true }
  })

export const removeMember = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    if (data.userId === context.session.userId) throw new Error("Vous ne pouvez pas retirer votre propre compte.")
    const [target] = await db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.userId, data.userId), eq(member.organizationId, context.session.organizationId)))
      .limit(1)
    if (!target) throw new Error("Membre introuvable")
    await db.delete(user).where(eq(user.id, data.userId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "team.member_removed", "Membre retiré de l'espace")
    return { ok: true }
  })

export const resetMemberPassword = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ userId: z.string().min(1), password: z.string().min(8, "8 caractères minimum").max(128) }))
  .handler(async ({ data, context }) => {
    const [target] = await db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.userId, data.userId), eq(member.organizationId, context.session.organizationId)))
      .limit(1)
    if (!target) throw new Error("Membre introuvable")
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const updated = await db
      .update(account)
      .set({ password: hash, updatedAt: new Date() })
      .where(and(eq(account.userId, data.userId), eq(account.providerId, "credential")))
      .returning({ id: account.id })
    if (updated.length === 0) throw new Error("Compte introuvable")
    // Comme « mot de passe oublié » : les connexions déjà ouvertes avec l'ancien mot de passe sont fermées.
    await db.delete(session).where(eq(session.userId, data.userId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "team.password_reset", "Mot de passe d'un membre réinitialisé")
    return { ok: true }
  })

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ name: z.string().trim().min(1, "Nom requis").max(100) }))
  .handler(async ({ data, context }) => {
    await db.update(user).set({ name: data.name, updatedAt: new Date() }).where(eq(user.id, context.session.userId))
    return { ok: true }
  })

/** Résumé du matin par e-mail : activé ou non, et sa langue. */
export const updateMailPrefs = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ dailyDigest: z.boolean(), mailLang: z.enum(["fr", "en"]) }))
  .handler(async ({ data, context }) => {
    await db.update(user).set({ dailyDigest: data.dailyDigest, mailLang: data.mailLang, updatedAt: new Date() }).where(eq(user.id, context.session.userId))
    return { ok: true }
  })

export const changePassword = createServerFn({ method: "POST" })
  .middleware([notDemo])
  .validator(
    z.object({
      currentPassword: z.string().min(1, "Mot de passe actuel requis"),
      newPassword: z.string().min(8, "8 caractères minimum").max(128),
    }),
  )
  .handler(async ({ data, context }) => {
    try {
      await auth.api.changePassword({
        body: { currentPassword: data.currentPassword, newPassword: data.newPassword, revokeOtherSessions: true },
        headers: getRequestHeaders(),
      })
    } catch {
      throw new Error("Mot de passe actuel incorrect.")
    }
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "security.password_changed", "Mot de passe modifié")
    return { ok: true }
  })

export const updateOrganization = createServerFn({ method: "POST" })
  .middleware([ownerOnly])
  .validator(z.object({ name: z.string().trim().min(1, "Nom requis").max(100), currency: z.enum(CURRENCIES).optional() }))
  .handler(async ({ data, context }) => {
    await db
      .update(organization)
      .set({ name: data.name, ...(data.currency ? { currency: data.currency } : {}), updatedAt: new Date() })
      .where(eq(organization.id, context.session.organizationId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "settings.workspace", "Espace modifié (nom ou monnaie)")
    return { ok: true }
  })

export const changeEmail = createServerFn({ method: "POST" })
  .middleware([notDemo])
  .validator(
    z.object({
      email: z.string().trim().toLowerCase().email("E-mail invalide"),
      password: z.string().min(1, "Mot de passe requis"),
    }),
  )
  .handler(async ({ data, context }) => {
    const [cred] = await db
      .select({ password: account.password })
      .from(account)
      .where(and(eq(account.userId, context.session.userId), eq(account.providerId, "credential")))
      .limit(1)
    const ctx = await auth.$context
    if (!cred?.password || !(await ctx.password.verify({ hash: cred.password, password: data.password }))) {
      throw new Error("Mot de passe incorrect.")
    }
    const [taken] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email)).limit(1)
    if (taken && taken.id !== context.session.userId) throw new Error("Cet e-mail est déjà utilisé.")
    await db.update(user).set({ email: data.email, updatedAt: new Date() }).where(eq(user.id, context.session.userId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "security.email_changed", "E-mail de connexion modifié")
    return { ok: true }
  })
