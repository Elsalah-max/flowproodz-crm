import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { twoFactor } from "better-auth/plugins"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { and, count, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import * as schema from "@/db/schema"
import { addMonths, todayTunis } from "@/lib/subscription"
import { accessRequestMail, appUrl, contactEmail, resetMail, sendPlatformMail, welcomeMail } from "./platform-mail"
import { DEFAULT_CURRENCY, newId, slugify } from "./util"
import { hmacHex, safeEqual } from "./crypto"

const secret = process.env.BETTER_AUTH_SECRET
if (!secret || secret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET doit contenir au moins 32 caractères")
}

export const publicSignup = () => process.env.ALLOW_PUBLIC_SIGNUP === "true"

/** Inscriptions fermées : seuls les e-mails ajoutés dans Administration peuvent créer un compte. */
export async function isInvited(email: string) {
  const [row] = await db
    .select({ email: schema.signupInvite.email })
    .from(schema.signupInvite)
    .where(and(eq(schema.signupInvite.email, email.trim().toLowerCase()), isNull(schema.signupInvite.usedAt)))
    .limit(1)
  return !!row
}

/** Marque l'invitation comme utilisée ; renvoie la fin d'abonnement (null : illimité ou sans invitation) et le pack. */
export async function claimInvite(email: string): Promise<{ paidUntil: string | null; plan: string }> {
  const [row] = await db
    .update(schema.signupInvite)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.signupInvite.email, email.trim().toLowerCase()), isNull(schema.signupInvite.usedAt)))
    .returning({ months: schema.signupInvite.months, plan: schema.signupInvite.plan })
  return { paidUntil: row && row.months > 0 ? addMonths(todayTunis(), row.months) : null, plan: row?.plan ?? "essentiel" }
}

/** E-mail de bienvenue après l'inscription d'un client (sans effet si l'envoi n'est pas configuré). */
export const sendWelcome = (email: string, name: string, paidUntil: string | null) => sendPlatformMail({ to: email, ...welcomeMail(name, paidUntil) })

export const NOT_INVITED = "Cet e-mail n'est pas autorisé à créer un compte. Contactez Flowproodz pour obtenir un accès."

// ---------- demande d'accès automatique (tentative d'inscription refusée) ----------
function signAccessRequest(email: string, name: string, orgName: string) {
  return hmacHex(process.env.BETTER_AUTH_SECRET!, `${email.trim().toLowerCase()}|${name}|${orgName}`)
}

export function verifyAccessRequest(email: string, name: string, orgName: string, sig: string) {
  return safeEqual(signAccessRequest(email, name, orgName), sig)
}

// Mémoire du processus : une notification par e-mail et par heure, pour ne pas spammer Flowproodz
// si quelqu'un retente plusieurs fois la même inscription.
const accessRequestSentAt = new Map<string, number>()

/** Prévient Flowproodz par e-mail qu'une inscription a été refusée, avec un lien pour l'autoriser. */
export async function notifyAccessRequest(email: string, name: string, orgName: string) {
  const key = email.trim().toLowerCase()
  const now = Date.now()
  const last = accessRequestSentAt.get(key)
  if (last && now - last < 60 * 60 * 1000) return
  accessRequestSentAt.set(key, now)
  const sig = signAccessRequest(email, name, orgName)
  const params = new URLSearchParams({ email, name, org: orgName, sig })
  const approveUrl = `${appUrl()}/api/access-request/approve?${params.toString()}`
  await sendPlatformMail({ to: contactEmail(), ...accessRequestMail({ name, email, orgName, approveUrl }) })
}

export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)

// Un compte créé via Google (et non via le formulaire d'inscription) n'a pas encore d'espace de travail.
const isSocialSignup = (ctx: { path?: string } | null | undefined) => !!ctx?.path?.startsWith("/callback")

const isHttpsBase = (process.env.BETTER_AUTH_URL ?? "").startsWith("https://") || process.env.NODE_ENV === "production"
const trustedOrigins = [process.env.BETTER_AUTH_URL, process.env.APP_URL].filter((u): u is string => !!u && /^https?:\/\//.test(u))

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins,
  secret,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  advanced: {
    useSecureCookies: isHttpsBase,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttpsBase,
    },
  },
  // L'inscription passe uniquement par register() (contrôle ALLOW_PUBLIC_SIGNUP) : l'adresse HTTP brute est coupée.
  disabledPaths: ["/sign-up/email"],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
    // Mot de passe oublié : lien valable 1 heure, les autres connexions sont fermées après le changement.
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendPlatformMail({ to: user.email, ...resetMail(url) })
    },
  },
  socialProviders: googleEnabled()
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } }
    : {},
  databaseHooks: {
    user: {
      create: {
        before: async (newUser, ctx) => {
          if (!isSocialSignup(ctx)) return
          const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schema.user)
          if (total > 0 && !publicSignup() && !(await isInvited(newUser.email))) {
            throw new APIError("FORBIDDEN", { message: NOT_INVITED })
          }
        },
        after: async (created, ctx) => {
          if (!isSocialSignup(ctx)) return
          const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schema.user)
          const orgId = newId()
          const orgName = created.name?.trim() || created.email.split("@")[0] || "Mon entreprise"
          const { paidUntil, plan } = await claimInvite(created.email)
          await db.transaction(async (tx) => {
            if (total === 1) await tx.update(schema.user).set({ platformAdmin: true }).where(eq(schema.user.id, created.id))
            await tx.insert(schema.organization).values({ id: orgId, name: orgName, slug: `${slugify(orgName)}-${orgId.slice(0, 6)}`, currency: DEFAULT_CURRENCY, paidUntil, plan })
            await tx.insert(schema.member).values({ id: newId(), organizationId: orgId, userId: created.id, role: "owner" })
          })
          if (total > 1) await sendWelcome(created.email, created.name, paidUntil)
        },
      },
    },
  },
  session: { expiresIn: 60 * 60 * 24 * 14 },
  // Limiteur des adresses brutes /api/auth/* (connexion, double authentification, mot de passe) : activé TOUJOURS, pas seulement si NODE_ENV=production.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 120,
    customRules: {
      "/get-session": false,
      "/sign-in/email": { window: 60, max: 10 },
      "/two-factor/*": { window: 60, max: 10 },
      "/request-password-reset": { window: 3600, max: 5 },
      "/reset-password": { window: 600, max: 10 },
    },
  },
  // Double authentification : code d'une application (Google Authenticator, Microsoft Authenticator…) et codes de secours.
  plugins: [twoFactor({ issuer: "Flowproodz CRM" }), tanstackStartCookies()],
})
