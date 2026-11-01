import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { count, eq } from "drizzle-orm"
import { db } from "@/db"
import * as schema from "@/db/schema"
import { DEFAULT_CURRENCY, newId, slugify } from "./util"

const secret = process.env.BETTER_AUTH_SECRET
if (!secret || secret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET doit contenir au moins 32 caractères")
}

export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)

// Un compte créé via Google (et non via le formulaire d'inscription) n'a pas encore d'espace de travail.
const isSocialSignup = (ctx: { path?: string } | null | undefined) => !!ctx?.path?.startsWith("/callback")

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  // L'inscription passe uniquement par register() (contrôle ALLOW_PUBLIC_SIGNUP) : l'adresse HTTP brute est coupée.
  disabledPaths: ["/sign-up/email"],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
  },
  socialProviders: googleEnabled()
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } }
    : {},
  databaseHooks: {
    user: {
      create: {
        before: async (_user, ctx) => {
          if (!isSocialSignup(ctx)) return
          const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schema.user)
          if (total > 0 && process.env.ALLOW_PUBLIC_SIGNUP !== "true") {
            throw new APIError("FORBIDDEN", { message: "Les inscriptions sont fermées." })
          }
        },
        after: async (created, ctx) => {
          if (!isSocialSignup(ctx)) return
          const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schema.user)
          const orgId = newId()
          const orgName = created.name?.trim() || created.email.split("@")[0] || "Mon entreprise"
          await db.transaction(async (tx) => {
            if (total === 1) await tx.update(schema.user).set({ platformAdmin: true }).where(eq(schema.user.id, created.id))
            await tx.insert(schema.organization).values({ id: orgId, name: orgName, slug: `${slugify(orgName)}-${orgId.slice(0, 6)}`, currency: DEFAULT_CURRENCY })
            await tx.insert(schema.member).values({ id: newId(), organizationId: orgId, userId: created.id, role: "owner" })
          })
        },
      },
    },
  },
  session: { expiresIn: 60 * 60 * 24 * 14 },
  plugins: [tanstackStartCookies()],
})
