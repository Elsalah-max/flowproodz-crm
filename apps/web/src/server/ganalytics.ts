// GOOGLE ANALYTICS (GA4) PAR CLIENT — partie SERVEUR SEULEMENT (jamais importée par un écran).
// Connexion : même identifiant Google et même adresse de retour que Gmail (/api/integrations/gmail/callback) ; un « état »
// signé différent (préfixe ga.) dit au retour qu'il s'agit d'Analytics. Aucune configuration supplémentaire dans Google
// Cloud, sauf activer « Google Analytics Admin API » et « Google Analytics Data API ».
// Si le compte Google gère plusieurs propriétés GA4 (agence), on laisse choisir laquelle plutôt que d'en prendre une au hasard
// (même principe que WhatsApp/Facebook : voir meta-oauth.ts).
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationGoogleAnalytics } from "@/db/schema"
import { decryptSecret, encryptSecret, hmacHex, safeEqual } from "./crypto"
import { redirectUri } from "./gmail-oauth"

const urls = () => ({
  auth: `${(process.env.GOOGLE_OAUTH_BASE ?? "https://accounts.google.com").replace(/\/$/, "")}/o/oauth2/v2/auth`,
  token: process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token",
  revoke: process.env.GOOGLE_REVOKE_URL ?? "https://oauth2.googleapis.com/revoke",
  admin: (process.env.GA_ADMIN_API_BASE ?? "https://analyticsadmin.googleapis.com").replace(/\/$/, ""),
  data: (process.env.GA_DATA_API_BASE ?? "https://analyticsdata.googleapis.com").replace(/\/$/, ""),
})
const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/analytics.readonly"]
const STATE_TTL_MS = 15 * 60_000
const secret = () => process.env.BETTER_AUTH_SECRET ?? ""

/** État signé propre à Analytics (jamais confondu avec Gmail ou l'agenda : préfixe différent dans la signature). */
export function signGaState(orgId: string, userId: string) {
  const body = `${orgId}.${userId}.${Date.now() + STATE_TTL_MS}`
  return `ga.${body}.${hmacHex(secret(), `ga:${body}`)}`
}

export function verifyGaState(state: string | null) {
  if (!state?.startsWith("ga.")) return null
  const s = state.slice(3)
  const i = s.lastIndexOf(".")
  const body = s.slice(0, i)
  if (!safeEqual(s.slice(i + 1), hmacHex(secret(), `ga:${body}`))) return null
  const [orgId, userId, exp] = body.split(".")
  if (!orgId || !userId || Number(exp) < Date.now()) return null
  return { orgId, userId }
}

export function gaAuthorizeUrl(origin: string, state: string) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  })
  return `${urls().auth}?${q.toString()}`
}

type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string }

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch(urls().token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...body }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as Tokens
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`)
  return json
}

export const exchangeGaCode = (origin: string, code: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) })

/** Jeton d'accès frais à partir d'un jeton de renouvellement, sans cache : utilisé pour lister les propriétés
 * au moment du choix (l'accès obtenu à la connexion peut avoir expiré si l'utilisateur a mis du temps à choisir). */
export async function freshAccessToken(refreshToken: string) {
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken })
  if (!t.access_token) throw new Error("jeton Google manquant")
  return t.access_token
}

export type GaProperty = { id: string; label: string; sublabel: string | null }

/** Propriétés GA4 accessibles par ce compte Google (Admin API) : pour laisser choisir quand il y en a plusieurs. */
export async function listGaProperties(userToken: string): Promise<GaProperty[]> {
  type Summary = { account?: string; displayName?: string; propertySummaries?: { property?: string; displayName?: string }[] }
  const res = await fetch(`${urls().admin}/v1beta/accountSummaries?pageSize=200`, { headers: { authorization: `Bearer ${userToken}` }, signal: AbortSignal.timeout(15_000) })
  const json = (await res.json().catch(() => ({}))) as { accountSummaries?: Summary[]; error?: { message?: string } }
  if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`)
  return (json.accountSummaries ?? []).flatMap((a) => (a.propertySummaries ?? []).filter((p) => p.property).map((p) => ({ id: p.property!, label: p.displayName || p.property!, sublabel: a.displayName ?? null })))
}

export async function saveGaConnection(orgId: string, email: string, refreshToken: string, propertyId: string, propertyName: string) {
  const set = { email, refreshEnc: encryptSecret(refreshToken), propertyId, propertyName, createdAt: new Date() }
  await db.insert(integrationGoogleAnalytics).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: integrationGoogleAnalytics.organizationId, set })
  cache.delete(orgId)
}

export async function gaConnection(orgId: string) {
  const [r] = await db.select().from(integrationGoogleAnalytics).where(eq(integrationGoogleAnalytics.organizationId, orgId)).limit(1)
  return r ?? null
}

const cache = new Map<string, { token: string; exp: number }>()

async function accessToken(orgId: string, refreshEnc: string) {
  const hit = cache.get(orgId)
  if (hit && hit.exp > Date.now() + 60_000) return hit.token
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptSecret(refreshEnc) })
  if (!t.access_token) throw new Error("jeton Google manquant")
  cache.set(orgId, { token: t.access_token, exp: Date.now() + (t.expires_in ?? 3000) * 1000 })
  return t.access_token
}

type ReportRow = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }
async function runReport(token: string, propertyId: string, body: Record<string, unknown>): Promise<ReportRow[]> {
  const res = await fetch(`${urls().data}/v1beta/${propertyId}:runReport`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { rows?: ReportRow[]; error?: { message?: string } }
  if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`)
  return json.rows ?? []
}

export type GaReport = {
  totals: { users: number; pageViews: number; sessions: number; avgDurationSec: number }
  trend: { date: string; users: number }[]
  topPages: { path: string; views: number }[]
}

/** Statistiques du site du client entre `since` et `until` (AAAA-MM-JJ, bornes incluses). En panne : renvoie null (jamais d'erreur). */
export async function gaReport(orgId: string, since: string, until: string): Promise<GaReport | null> {
  const conn = await gaConnection(orgId)
  if (!conn) return null
  try {
    const token = await accessToken(orgId, conn.refreshEnc)
    const dateRanges = [{ startDate: since, endDate: until }]
    const [totalsRows, trendRows, pagesRows] = await Promise.all([
      runReport(token, conn.propertyId, { dateRanges, metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "sessions" }, { name: "averageSessionDuration" }] }),
      runReport(token, conn.propertyId, { dateRanges, dimensions: [{ name: "date" }], metrics: [{ name: "activeUsers" }], orderBys: [{ dimension: { dimensionName: "date" } }], limit: "366" }),
      runReport(token, conn.propertyId, { dateRanges, dimensions: [{ name: "pagePath" }], metrics: [{ name: "screenPageViews" }], orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }], limit: "10" }),
    ])
    const num = (r: ReportRow, i = 0) => Number(r.metricValues?.[i]?.value ?? 0)
    const t = totalsRows[0]
    const ymd = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : v)
    return {
      totals: { users: t ? num(t, 0) : 0, pageViews: t ? num(t, 1) : 0, sessions: t ? num(t, 2) : 0, avgDurationSec: t ? Math.round(num(t, 3)) : 0 },
      trend: trendRows.map((r) => ({ date: ymd(r.dimensionValues?.[0]?.value ?? ""), users: num(r, 0) })),
      topPages: pagesRows.map((r) => ({ path: r.dimensionValues?.[0]?.value || "/", views: num(r, 0) })),
    }
  } catch (e) {
    console.error("[google-analytics] rapport", orgId, e instanceof Error ? e.message : e)
    return null
  }
}

export async function revokeGa(orgId: string) {
  const conn = await gaConnection(orgId)
  if (!conn) return
  try {
    await fetch(`${urls().revoke}?token=${encodeURIComponent(decryptSecret(conn.refreshEnc))}`, { method: "POST", signal: AbortSignal.timeout(10_000) })
  } catch {
    /* la connexion est supprimée chez nous de toute façon */
  }
  await db.delete(integrationGoogleAnalytics).where(eq(integrationGoogleAnalytics.organizationId, orgId))
  cache.delete(orgId)
}

// ---------- choix de la propriété (compte avec plusieurs propriétés GA4) ----------
/** État signé et chiffré (transporte le jeton utilisateur Google, de courte durée) : affiche la liste pour choisir.
 * L'adresse e-mail est encodée en base64url : une adresse contient presque toujours des points, qui casseraient le découpage. */
export function signGaChoice(orgId: string, userId: string, email: string, userToken: string) {
  const emailEnc = Buffer.from(email, "utf8").toString("base64url")
  const body = `${orgId}.${userId}.${emailEnc}.${Date.now() + STATE_TTL_MS}.${encryptSecret(userToken)}`
  return `${body}.${hmacHex(secret(), `ga-choice:${body}`)}`
}

export function verifyGaChoice(choice: string | null) {
  if (!choice) return null
  const i = choice.lastIndexOf(".")
  const body = choice.slice(0, i)
  if (!safeEqual(choice.slice(i + 1), hmacHex(secret(), `ga-choice:${body}`))) return null
  const [orgId, userId, emailEnc, exp, tokenEnc] = body.split(".")
  if (!orgId || !userId || !emailEnc || !tokenEnc || Number(exp) < Date.now()) return null
  try {
    const email = Buffer.from(emailEnc, "base64url").toString("utf8")
    if (!email) return null
    return { orgId, userId, email, userToken: decryptSecret(tokenEnc) }
  } catch {
    return null
  }
}
