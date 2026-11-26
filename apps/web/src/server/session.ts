import { createMiddleware, createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { count, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { member, organization, user } from "@/db/schema"
import { subscriptionOf } from "@/lib/subscription"
import type { Plan, Subscription } from "@/lib/subscription"
import { contactEmail } from "./platform-mail"
import { NOT_INVITED, auth, claimInvite, googleEnabled, isInvited, notifyAccessRequest, publicSignup, sendWelcome } from "./auth"
import { auditUser } from "./audit"
import { clientIp, tooMany } from "./rate-limit"
import { CURRENCIES, DEFAULT_CURRENCY, newId, slugify } from "./util"

export type SessionInfo = {
  userId: string
  name: string
  email: string
  role: "owner" | "member"
  platformAdmin: boolean
  organizationId: string
  organizationName: string
  currency: string
  subscription: Subscription
  plan: Plan
  dailyDigest: boolean
  mailLang: "fr" | "en"
  /** Espace de démonstration (données fictives, effacées après 24 h). */
  demo: boolean
}

async function loadSession(): Promise<SessionInfo | null> {
  const s = await auth.api.getSession({ headers: getRequestHeaders() })
  if (!s) return null
  const [row] = await db
    .select({
      role: member.role,
      platformAdmin: user.platformAdmin,
      dailyDigest: user.dailyDigest,
      mailLang: user.mailLang,
      organizationId: member.organizationId,
      organizationName: organization.name,
      currency: organization.currency,
      paidUntil: organization.paidUntil,
      suspendedAt: organization.suspendedAt,
      graceDays: organization.graceDays,
      reminderDays: organization.reminderDays,
      plan: organization.plan,
      isDemo: organization.isDemo,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.userId, s.user.id))
    .limit(1)
  if (!row) return null
  return {
    userId: s.user.id,
    name: s.user.name,
    email: s.user.email,
    role: row.role === "owner" ? "owner" : "member",
    platformAdmin: row.platformAdmin,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    currency: row.currency,
    subscription: subscriptionOf(row),
    // L'éditeur de la plateforme (Flowproodz) a toujours tout, dont l'Agent, pour l'essayer et le montrer.
    plan: row.plan === "ia" || row.platformAdmin ? "ia" : "essentiel",
    dailyDigest: row.dailyDigest,
    mailLang: row.mailLang === "en" ? "en" : "fr",
    demo: row.isDemo,
  }
}

export const SUSPENDED = "Votre abonnement est suspendu. Contactez Flowproodz pour réactiver votre accès."

/** Middleware : exige une session valide et injecte l'organisation dans le contexte. */
export const authed = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const session = await loadSession()
  if (!session) throw new Error("Session expirée, veuillez vous reconnecter.")
  // Espace suspendu (abonnement non payé) : plus aucune action, sauf pour l'administrateur de la plateforme.
  if (session.subscription.state === "suspended" && !session.platformAdmin) throw new Error(SUSPENDED)
  return next({ context: { session } })
})

/** Middleware : connecté, même si l'espace est suspendu (pour payer son abonnement et rouvrir l'accès). */
export const authedEvenSuspended = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const session = await loadSession()
  if (!session) throw new Error("Session expirée, veuillez vous reconnecter.")
  return next({ context: { session } })
})

/** Middleware : réservé à l'administrateur de la plateforme (éditeur du CRM). */
export const platformAdminOnly = createMiddleware({ type: "function" })
  .middleware([authed])
  .server(async ({ next, context }) => {
    if (!context.session.platformAdmin) throw new Error("Accès réservé à l'administrateur de la plateforme.")
    return next()
  })

/** Middleware : réservé au propriétaire de l'organisation. */
export const ownerOnly = createMiddleware({ type: "function" })
  .middleware([authed])
  .server(async ({ next, context }) => {
    if (context.session.role !== "owner") {
      throw new Error("Action réservée au propriétaire de l'espace.")
    }
    return next()
  })

export const DEMO_BLOCKED = "Indisponible dans la démo. Demandez votre accès pour utiliser cette fonction."

/** Middleware : refusé dans un espace de démonstration (comptes, mots de passe, connexions externes). */
export const notDemo = createMiddleware({ type: "function" })
  .middleware([authed])
  .server(async ({ next, context }) => {
    if (context.session.demo) throw new Error(DEMO_BLOCKED)
    return next()
  })

/** Middleware : propriétaire, hors démonstration. */
export const ownerNotDemo = createMiddleware({ type: "function" })
  .middleware([ownerOnly])
  .server(async ({ next, context }) => {
    if (context.session.demo) throw new Error(DEMO_BLOCKED)
    return next()
  })

export const getSession = createServerFn({ method: "GET" }).handler(async () => loadSession())

/** Contact Flowproodz affiché aux clients (page « accès suspendu »). */
export const getSupportContact = createServerFn({ method: "GET" }).handler(async () => ({ email: contactEmail() }))

export const getSignupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(user)
  // invite : formulaire ouvert, mais seuls les e-mails autorisés dans Administration aboutissent.
  return { open: true, invite: total > 0 && !publicSignup(), firstUser: total === 0, google: googleEnabled() }
})

// Limitation simple des tentatives de connexion (mémoire du processus).
const attempts = new Map<string, { n: number; since: number }>()
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 10

function throttle(key: string) {
  const now = Date.now()
  const entry = attempts.get(key)
  if (!entry || now - entry.since > WINDOW_MS) {
    attempts.set(key, { n: 1, since: now })
    return
  }
  entry.n += 1
  if (entry.n > MAX_ATTEMPTS) {
    throw new Error("Trop de tentatives. Réessayez dans quelques minutes.")
  }
}

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  password: z.string().min(1, "Mot de passe requis"),
})

export const signIn = createServerFn({ method: "POST" })
  .validator(signInSchema)
  .handler(async ({ data }) => {
    throttle(data.email)
    // Par appareil aussi : quelqu'un qui essaie beaucoup d'adresses différentes depuis le même endroit est freiné.
    if (tooMany(`signin-ip:${clientIp(getRequestHeaders())}`, 100, 15 * 60_000)) throw new Error("Trop de tentatives. Réessayez dans quelques minutes.")
    let res: Awaited<ReturnType<typeof auth.api.signInEmail>>
    try {
      // Les en-têtes du navigateur permettent de reconnaître un « appareil de confiance » (double authentification).
      res = await auth.api.signInEmail({ body: { email: data.email, password: data.password }, headers: getRequestHeaders() })
    } catch {
      // Tentative notée dans le journal de l'espace concerné (si l'e-mail existe).
      const [u] = await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.email, data.email)).limit(1)
      if (u) await auditUser(u.id, u.name, "auth.login_failed", "Échec de connexion : mot de passe incorrect")
      throw new Error("E-mail ou mot de passe incorrect.")
    }
    attempts.delete(data.email)
    // Double authentification active : le code de l'application est demandé avant d'ouvrir la session.
    if (res && "twoFactorRedirect" in res && res.twoFactorRedirect) return { ok: true, twoFactor: true }
    if (res && "user" in res && res.user) await auditUser(res.user.id, res.user.name, "auth.login", "Connexion")
    return { ok: true, twoFactor: false }
  })

export const signOut = createServerFn({ method: "POST" }).handler(async () => {
  const current = await loadSession().catch(() => null)
  if (current) await auditUser(current.userId, current.name, "auth.logout", "Déconnexion")
  await auth.api.signOut({ headers: getRequestHeaders() })
  return { ok: true }
})

const registerSchema = z.object({
  name: z.string().trim().min(1, "Nom requis").max(100),
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  password: z.string().min(8, "8 caractères minimum").max(128),
  organizationName: z.string().trim().min(1, "Nom de l'entreprise requis").max(100),
  currency: z.enum(CURRENCIES).default(DEFAULT_CURRENCY),
})

export const register = createServerFn({ method: "POST" })
  .validator(registerSchema)
  .handler(async ({ data }) => {
    // 5 inscriptions (ou demandes d'accès) par heure et par appareil : évite la création de comptes en masse et l'inondation de la boîte du propriétaire.
    if (tooMany(`register-ip:${clientIp(getRequestHeaders())}`, 10, 60 * 60_000)) throw new Error("Trop de demandes. Réessayez dans une heure.")
    const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(user)
    if (total > 0 && !publicSignup() && !(await isInvited(data.email))) {
      await notifyAccessRequest(data.email, data.name, data.organizationName).catch(() => undefined)
      throw new Error(NOT_INVITED)
    }
    const exists = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email)).limit(1)
    if (exists.length > 0) throw new Error("Un compte existe déjà avec cet e-mail.")

    const created = await auth.api.signUpEmail({
      body: { name: data.name, email: data.email, password: data.password },
    })
    const orgId = newId()
    const { paidUntil, plan } = await claimInvite(data.email)
    await db.transaction(async (tx) => {
      if (total === 0) await tx.update(user).set({ platformAdmin: true }).where(eq(user.id, created.user.id))
      await tx.insert(organization).values({
        id: orgId,
        name: data.organizationName,
        slug: `${slugify(data.organizationName)}-${orgId.slice(0, 6)}`,
        currency: data.currency,
        paidUntil,
        plan,
      })
      await tx.insert(member).values({
        id: newId(),
        organizationId: orgId,
        userId: created.user.id,
        role: "owner",
      })
    })
    if (total > 0) await sendWelcome(data.email, data.name, paidUntil)
    return { ok: true }
  })

// ---------- mot de passe oublié ----------
const resetAttempts = new Map<string, number[]>()

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().trim().toLowerCase().email("E-mail invalide") }))
  .handler(async ({ data }) => {
    // 3 demandes par adresse et par heure ; la réponse est la même que le compte existe ou non.
    const now = Date.now()
    const recent = (resetAttempts.get(data.email) ?? []).filter((t) => now - t < 60 * 60 * 1000)
    if (recent.length >= 3) throw new Error("Trop de demandes. Réessayez dans une heure.")
    resetAttempts.set(data.email, [...recent, now])
    await auth.api.requestPasswordReset({ body: { email: data.email, redirectTo: "/reset-password" } }).catch(() => undefined)
    return { ok: true }
  })

export const resetPassword = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(1), password: z.string().min(8, "8 caractères minimum").max(128) }))
  .handler(async ({ data }) => {
    try {
      await auth.api.resetPassword({ body: { newPassword: data.password, token: data.token } })
    } catch {
      throw new Error("Ce lien n'est plus valable. Demandez un nouveau lien.")
    }
    return { ok: true }
  })
