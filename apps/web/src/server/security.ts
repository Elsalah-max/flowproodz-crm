import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { and, desc, eq, ilike, lt, or } from "drizzle-orm"
import QRCode from "qrcode"
import { z } from "zod"
import { db } from "@/db"
import { auditLog, user } from "@/db/schema"
import { AUDIT_GROUPS } from "@/lib/audit"
import { auditS, auditUser } from "./audit"
import { auth } from "./auth"
import { clientIp, cookieKey, tooMany } from "./rate-limit"
import { authed, ownerOnly } from "./session"

// Double authentification (application d'authentification + codes de secours) et journal des actions.

type S = { organizationId: string; userId: string; name: string; email: string; demo: boolean }
const sess = (context: unknown) => (context as { session: S }).session
const noDemo = (s: S) => {
  if (s.demo) throw new Error("Indisponible dans la démo.")
}
const wrongPassword = () => new Error("Mot de passe incorrect.")

export const getTwoFactorStatus = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const s = sess(context)
    const [u] = await db.select({ on: user.twoFactorEnabled }).from(user).where(eq(user.id, s.userId)).limit(1)
    return { enabled: !!u?.on, demo: s.demo }
  })

/** Étape 1 : mot de passe → QR code à scanner et codes de secours (la double authentification n'est active qu'après le 1er code). */
export const startTwoFactor = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ password: z.string().min(1, "Mot de passe requis") }))
  .handler(async ({ data, context }) => {
    const s = sess(context)
    noDemo(s)
    let res: Awaited<ReturnType<typeof auth.api.enableTwoFactor>>
    try {
      res = await auth.api.enableTwoFactor({ body: { password: data.password }, headers: getRequestHeaders() })
    } catch {
      throw wrongPassword()
    }
    if (!("totpURI" in res)) throw new Error("Double authentification indisponible.")
    const r = res
    const secret = new URL(r.totpURI).searchParams.get("secret") ?? ""
    const qr = await QRCode.toString(r.totpURI, { type: "svg", margin: 1, width: 200 })
    return { qr, secret, uri: r.totpURI, backupCodes: r.backupCodes }
  })

/** Étape 2 : le premier code de l'application confirme et active la double authentification. */
export const confirmTwoFactor = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ code: z.string().trim().regex(/^\d{6}$/, "Le code a 6 chiffres") }))
  .handler(async ({ data, context }) => {
    const s = sess(context)
    try {
      await auth.api.verifyTOTP({ body: { code: data.code }, headers: getRequestHeaders() })
    } catch {
      throw new Error("Code incorrect : vérifiez l'heure de votre téléphone et réessayez.")
    }
    await auditS(s, "security.2fa_on", "Double authentification activée")
    return { ok: true }
  })

export const disableTwoFactor = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ password: z.string().min(1, "Mot de passe requis") }))
  .handler(async ({ data, context }) => {
    const s = sess(context)
    try {
      await auth.api.disableTwoFactor({ body: { password: data.password }, headers: getRequestHeaders() })
    } catch {
      throw wrongPassword()
    }
    await auditS(s, "security.2fa_off", "Double authentification désactivée")
    return { ok: true }
  })

export const newBackupCodes = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ password: z.string().min(1, "Mot de passe requis") }))
  .handler(async ({ data, context }) => {
    const s = sess(context)
    let r: { backupCodes: string[] }
    try {
      r = await auth.api.generateBackupCodes({ body: { password: data.password }, headers: getRequestHeaders() })
    } catch {
      throw wrongPassword()
    }
    await auditS(s, "security.backup_codes", "Nouveaux codes de secours générés")
    return { backupCodes: r.backupCodes }
  })

/** Connexion, 2e étape : code de l'application (ou code de secours). « Faire confiance à cet appareil » : 30 jours sans code. */
export const verifyLoginCode = createServerFn({ method: "POST" })
  .validator(z.object({ code: z.string().trim().min(6).max(20), backup: z.boolean().default(false), trust: z.boolean().default(false) }))
  .handler(async ({ data }) => {
    const headers = getRequestHeaders()
    // Code à 6 chiffres : 5 essais par connexion en cours et 20 par adresse, par quart d'heure (sinon il pourrait être deviné par essais successifs).
    if (tooMany(`2fa:${cookieKey(headers)}`, 5, 15 * 60_000) || tooMany(`2fa-ip:${clientIp(headers)}`, 60, 15 * 60_000))
      throw new Error("Trop de tentatives. Reconnectez-vous dans quelques minutes.")
    let r: { user?: { id: string; name: string } } | null = null
    try {
      const res = data.backup
        ? await auth.api.verifyBackupCode({ body: { code: data.code, trustDevice: data.trust }, headers })
        : await auth.api.verifyTOTP({ body: { code: data.code, trustDevice: data.trust }, headers })
      r = res as unknown as { user?: { id: string; name: string } }
    } catch {
      throw new Error(data.backup ? "Code de secours incorrect ou déjà utilisé." : "Code incorrect. Réessayez avec le code affiché maintenant.")
    }
    if (r?.user) await auditUser(r.user.id, r.user.name, "auth.login", data.backup ? "Connexion (code de secours)" : "Connexion (double authentification)")
    return { ok: true }
  })


/** Journal des actions de l'espace (propriétaire). */
export const listAuditLog = createServerFn({ method: "GET" })
  .middleware([ownerOnly])
  .validator(z.object({ group: z.enum(AUDIT_GROUPS).optional(), q: z.string().max(100).optional(), before: z.string().optional() }))
  .handler(async ({ data, context }) => {
    const s = sess(context)
    const where = [eq(auditLog.organizationId, s.organizationId)]
    if (data.group) where.push(ilike(auditLog.action, `${data.group}.%`))
    if (data.q?.trim()) where.push(or(ilike(auditLog.summary, `%${data.q.trim()}%`), ilike(auditLog.userName, `%${data.q.trim()}%`))!)
    if (data.before) where.push(lt(auditLog.createdAt, new Date(data.before)))
    const rows = await db
      .select({ id: auditLog.id, at: auditLog.createdAt, user: auditLog.userName, action: auditLog.action, summary: auditLog.summary, ip: auditLog.ip })
      .from(auditLog)
      .where(and(...where))
      .orderBy(desc(auditLog.createdAt))
      .limit(101)
    return { rows: rows.slice(0, 100), more: rows.length > 100 }
  })
