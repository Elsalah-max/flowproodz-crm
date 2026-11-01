import { eq } from "drizzle-orm"
import nodemailer from "nodemailer"
import { db } from "@/db"
import { integrationEmail } from "@/db/schema"
import { decryptSecret, encryptSecret, hmacHex, safeEqual } from "./crypto"

// Adresses de Google. Elles peuvent être redirigées (tests) avec GOOGLE_OAUTH_BASE, GOOGLE_TOKEN_URL, GOOGLE_REVOKE_URL et GMAIL_API_BASE.
const urls = () => ({
  auth: `${(process.env.GOOGLE_OAUTH_BASE ?? "https://accounts.google.com").replace(/\/$/, "")}/o/oauth2/v2/auth`,
  token: process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token",
  revoke: process.env.GOOGLE_REVOKE_URL ?? "https://oauth2.googleapis.com/revoke",
  api: (process.env.GMAIL_API_BASE ?? "https://gmail.googleapis.com").replace(/\/$/, ""),
})

/** Permissions demandées : seulement l'envoi d'e-mails (pas de lecture de la boîte) et l'adresse du compte. */
const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send"]

const STATE_TTL_MS = 10 * 60_000
const secret = () => process.env.BETTER_AUTH_SECRET ?? ""

/** État signé : prouve, au retour de Google, que la demande vient bien de cet utilisateur et de cet espace. */
export function signState(orgId: string, userId: string) {
  const body = `${orgId}.${userId}.${Date.now() + STATE_TTL_MS}`
  return `${body}.${hmacHex(secret(), `gmail:${body}`)}`
}

export function verifyState(state: string | null) {
  if (!state) return null
  const i = state.lastIndexOf(".")
  const body = state.slice(0, i)
  const mac = state.slice(i + 1)
  if (!safeEqual(mac, hmacHex(secret(), `gmail:${body}`))) return null
  const [orgId, userId, exp] = body.split(".")
  if (!orgId || !userId || Number(exp) < Date.now()) return null
  return { orgId, userId }
}

export const redirectUri = (origin: string) => `${(process.env.BETTER_AUTH_URL ?? origin).replace(/\/$/, "")}/api/integrations/gmail/callback`

export function authorizeUrl(origin: string, state: string) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  })
  return `${urls().auth}?${q.toString()}`
}

type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string }

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(urls().token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...body }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as Tokens & { error?: string }
  if (!res.ok) throw Object.assign(new Error(json.error ?? `HTTP ${res.status}`), { code: json.error })
  return json
}

export async function exchangeCode(origin: string, code: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) })
}

/** Adresse du compte Google, lue dans le jeton d'identité reçu directement de Google. */
export function emailFromIdToken(idToken: string | undefined) {
  try {
    const payload = JSON.parse(Buffer.from((idToken ?? "").split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: string }
    return payload.email?.toLowerCase() ?? null
  } catch {
    return null
  }
}

/** Enregistre la connexion Gmail de l'espace (remplace l'ancien réglage d'envoi). */
export async function saveGmailConnection(orgId: string, email: string, refreshToken: string) {
  const values = {
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    username: null,
    passwordEnc: null,
    fromName: null,
    fromEmail: email,
    provider: "gmail",
    oauthRefreshEnc: encryptSecret(refreshToken),
    oauthEmail: email,
    updatedAt: new Date(),
  }
  await db.insert(integrationEmail).values({ organizationId: orgId, ...values }).onConflictDoUpdate({ target: integrationEmail.organizationId, set: values })
  cache.delete(orgId)
}

const cache = new Map<string, { token: string; exp: number }>()

async function accessToken(orgId: string, refreshEnc: string) {
  const hit = cache.get(orgId)
  if (hit && hit.exp > Date.now() + 60_000) return hit.token
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptSecret(refreshEnc) })
    if (!t.access_token) throw new Error("jeton manquant")
    cache.set(orgId, { token: t.access_token, exp: Date.now() + (t.expires_in ?? 3000) * 1000 })
    return t.access_token
  } catch (e) {
    cache.delete(orgId)
    if ((e as { code?: string }).code === "invalid_grant") throw new Error("La connexion Gmail a expiré ou a été retirée : reconnectez Gmail dans Intégrations.")
    throw new Error("Impossible de joindre Google pour envoyer l'e-mail. Réessayez dans un instant.")
  }
}

/** Envoie un e-mail depuis le compte Gmail connecté (API Gmail, sans mot de passe). */
export async function sendViaGmail(cfg: { organizationId: string; oauthRefreshEnc: string | null; fromEmail: string; fromName: string | null }, mail: { to: string; subject: string; text: string; html?: string }) {
  if (!cfg.oauthRefreshEnc) throw new Error("Gmail n'est pas connecté : reconnectez-le dans Intégrations.")
  const token = await accessToken(cfg.organizationId, cfg.oauthRefreshEnc)
  const built = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" }).sendMail({
    from: cfg.fromName ? `"${cfg.fromName.replace(/"/g, "")}" <${cfg.fromEmail}>` : cfg.fromEmail,
    replyTo: cfg.fromEmail,
    ...mail,
  })
  const raw = (built.message as Buffer).toString("base64url")
  const res = await fetch(`${urls().api}/gmail/v1/users/me/messages/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ raw }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new Error("Impossible de joindre Gmail pour envoyer l'e-mail. Réessayez dans un instant.")
  })
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      cache.delete(cfg.organizationId)
      throw new Error("Gmail a refusé l'envoi : reconnectez Gmail dans Intégrations.")
    }
    throw new Error(`Envoi impossible : Gmail a répondu ${res.status}.`)
  }
}

/** Retire l'autorisation chez Google (au mieux : la déconnexion locale ne dépend pas de cette étape). */
export async function revokeGmail(orgId: string) {
  const [cfg] = await db.select().from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
  cache.delete(orgId)
  if (!cfg || cfg.provider !== "gmail" || !cfg.oauthRefreshEnc) return
  try {
    await fetch(urls().revoke, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: decryptSecret(cfg.oauthRefreshEnc) }), signal: AbortSignal.timeout(8000) })
  } catch {
    /* sans importance */
  }
}
