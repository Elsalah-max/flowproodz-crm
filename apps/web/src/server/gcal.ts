// GOOGLE AGENDA — partie SERVEUR SEULEMENT (jamais importée par un écran).
// Connexion : même identifiant Google et même adresse de retour que Gmail (/api/integrations/gmail/callback) ; un « état » signé différent
// (préfixe gcal) dit au retour qu'il s'agit de l'agenda. Aucune configuration supplémentaire dans Google Cloud, sauf activer l'API Google Calendar.
// Utilisation : (1) les créneaux où le propriétaire est occupé dans Google Agenda ne sont jamais proposés ; (2) un rendez-vous validé (OUI)
// est créé dans Google Agenda, avec un vrai lien Google Meet en visio et l'invitation envoyée au client par Google s'il a un e-mail.
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationGoogleCalendar } from "@/db/schema"
import { decryptSecret, encryptSecret, hmacHex, safeEqual } from "./crypto"
import { redirectUri } from "./gmail-oauth"
import { newId } from "./util"

const urls = () => ({
  auth: `${(process.env.GOOGLE_OAUTH_BASE ?? "https://accounts.google.com").replace(/\/$/, "")}/o/oauth2/v2/auth`,
  token: process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token",
  revoke: process.env.GOOGLE_REVOKE_URL ?? "https://oauth2.googleapis.com/revoke",
  api: (process.env.GCAL_API_BASE ?? "https://www.googleapis.com").replace(/\/$/, ""),
})
const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.freebusy"]
const STATE_TTL_MS = 15 * 60_000
const secret = () => process.env.BETTER_AUTH_SECRET ?? ""

/** État signé propre à l'agenda (jamais confondu avec celui de Gmail : préfixe différent dans la signature). */
export function signCalState(orgId: string, userId: string) {
  const body = `${orgId}.${userId}.${Date.now() + STATE_TTL_MS}`
  return `gcal.${body}.${hmacHex(secret(), `gcal:${body}`)}`
}

export function verifyCalState(state: string | null) {
  if (!state?.startsWith("gcal.")) return null
  const s = state.slice(5)
  const i = s.lastIndexOf(".")
  const body = s.slice(0, i)
  if (!safeEqual(s.slice(i + 1), hmacHex(secret(), `gcal:${body}`))) return null
  const [orgId, userId, exp] = body.split(".")
  if (!orgId || !userId || Number(exp) < Date.now()) return null
  return { orgId, userId }
}

export function calAuthorizeUrl(origin: string, state: string) {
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

export const exchangeCalCode = (origin: string, code: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) })

export async function saveCalendarConnection(orgId: string, email: string, refreshToken: string) {
  const set = { email, refreshEnc: encryptSecret(refreshToken), createdAt: new Date() }
  await db.insert(integrationGoogleCalendar).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: integrationGoogleCalendar.organizationId, set })
  cache.delete(orgId)
}

export async function calendarConnection(orgId: string) {
  const [r] = await db.select().from(integrationGoogleCalendar).where(eq(integrationGoogleCalendar.organizationId, orgId)).limit(1)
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

/**
 * Plages occupées dans Google Agenda entre from et to. En cas de panne de Google, renvoie [] SANS bloquer l'Agent
 * (les rendez-vous du CRM restent exclus de toute façon) et le signale dans les journaux.
 */
export async function googleBusy(orgId: string, from: Date, to: Date): Promise<{ start: Date; end: Date }[]> {
  const cal = await calendarConnection(orgId)
  if (!cal) return []
  try {
    const token = await accessToken(orgId, cal.refreshEnc)
    const res = await fetch(`${urls().api}/calendar/v3/freeBusy`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: "Africa/Tunis", items: [{ id: cal.calendarId }] }),
      signal: AbortSignal.timeout(10_000),
    })
    const json = (await res.json().catch(() => ({}))) as { calendars?: Record<string, { busy?: { start: string; end: string }[] }> }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const busy = Object.values(json.calendars ?? {}).flatMap((c) => c.busy ?? [])
    return busy.map((b) => ({ start: new Date(b.start), end: new Date(b.end) })).filter((b) => !Number.isNaN(b.start.getTime()) && b.end > b.start)
  } catch (e) {
    console.error("[google-agenda] disponibilités", orgId, e instanceof Error ? e.message : e)
    return []
  }
}

/**
 * Une plage occupée [début, fin) devient des débuts de rendez-vous espacés de la durée d'un rendez-vous : le contrôle existant
 * (un créneau est pris si un début occupé est à moins d'une durée) exclut alors exactement les créneaux qui chevauchent la plage.
 */
export function busyAsStarts(busy: { start: Date; end: Date }[], durationMin: number) {
  const step = Math.max(5, durationMin) * 60_000
  const out: { start: Date }[] = []
  for (const b of busy) for (let t = b.start.getTime(); t < b.end.getTime() && out.length < 5000; t += step) out.push({ start: new Date(t) })
  return out
}

/** Crée le rendez-vous dans Google Agenda. En visio, Google crée un lien Meet. Le client reçoit l'invitation de Google s'il a un e-mail. */
export async function createGoogleEvent(
  orgId: string,
  e: { summary: string; description: string; start: Date; durationMin: number; meet: boolean; location?: string | null; attendeeEmail?: string | null },
): Promise<{ id: string; meetLink: string | null; htmlLink: string | null } | null> {
  const cal = await calendarConnection(orgId)
  if (!cal) return null
  const token = await accessToken(orgId, cal.refreshEnc)
  const body = {
    summary: e.summary.slice(0, 200),
    description: e.description.slice(0, 4000),
    start: { dateTime: e.start.toISOString(), timeZone: "Africa/Tunis" },
    end: { dateTime: new Date(e.start.getTime() + e.durationMin * 60_000).toISOString(), timeZone: "Africa/Tunis" },
    ...(e.location ? { location: e.location.slice(0, 300) } : {}),
    ...(e.attendeeEmail ? { attendees: [{ email: e.attendeeEmail }] } : {}),
    ...(e.meet ? { conferenceData: { createRequest: { requestId: newId(), conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
    reminders: { useDefault: true },
  }
  const q = new URLSearchParams({ conferenceDataVersion: e.meet ? "1" : "0", sendUpdates: e.attendeeEmail ? "all" : "none" })
  const res = await fetch(`${urls().api}/calendar/v3/calendars/${encodeURIComponent(cal.calendarId)}/events?${q}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { id?: string; hangoutLink?: string; htmlLink?: string; error?: { message?: string } }
  if (!res.ok || !json.id) throw new Error(json.error?.message ?? `Google Agenda a refusé l'événement (HTTP ${res.status})`)
  return { id: json.id, meetLink: json.hangoutLink ?? null, htmlLink: json.htmlLink ?? null }
}

export async function revokeCalendar(orgId: string) {
  const cal = await calendarConnection(orgId)
  if (!cal) return
  try {
    await fetch(`${urls().revoke}?token=${encodeURIComponent(decryptSecret(cal.refreshEnc))}`, { method: "POST", signal: AbortSignal.timeout(10_000) })
  } catch {
    /* la connexion est supprimée chez nous de toute façon */
  }
  await db.delete(integrationGoogleCalendar).where(eq(integrationGoogleCalendar.organizationId, orgId))
  cache.delete(orgId)
}
