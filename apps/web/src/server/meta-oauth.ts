import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationMeta } from "@/db/schema"
import { decryptSecret, encryptSecret, hmacHex, safeEqual } from "./crypto"
import { subscribePage, subscribeWaba } from "./meta-messaging"
import { META_KINDS } from "./util"
import type { MetaKind } from "./util"

/** Actif quand l'application Meta de Proodz est configurée sur le serveur. */
export const metaEnabled = () => !!(process.env.META_APP_ID && process.env.META_APP_SECRET)

// Adresses de Meta. Elles peuvent être redirigées (tests) avec META_DIALOG_BASE et META_GRAPH_BASE.
const version = () => process.env.META_GRAPH_VERSION ?? "v21.0"
const urls = () => ({
  dialog: process.env.META_DIALOG_BASE ?? `https://www.facebook.com/${version()}/dialog/oauth`,
  graph: (process.env.META_GRAPH_BASE ?? `https://graph.facebook.com/${version()}`).replace(/\/$/, ""),
})

/** Permissions demandées selon la plateforme (le strict nécessaire pour répondre et suivre les prospects). */
const SCOPES: Record<MetaKind, string[]> = {
  facebook: ["public_profile", "pages_show_list", "pages_read_engagement", "pages_messaging", "leads_retrieval"],
  instagram: ["public_profile", "pages_show_list", "instagram_basic", "instagram_manage_messages"],
  whatsapp: ["public_profile", "business_management", "whatsapp_business_management", "whatsapp_business_messaging"],
  // Meta Ads : lecture seule des statistiques du compte publicitaire.
  ads: ["public_profile", "ads_read", "business_management"],
}

const STATE_TTL_MS = 10 * 60_000
const secret = () => process.env.BETTER_AUTH_SECRET ?? ""

export const isKind = (v: string | null): v is MetaKind => !!v && (META_KINDS as readonly string[]).includes(v)

/** État signé : prouve, au retour de Meta, que la demande vient de cet utilisateur, de cet espace et de cette plateforme. */
export function signState(orgId: string, userId: string, kind: MetaKind) {
  const body = `${orgId}.${userId}.${kind}.${Date.now() + STATE_TTL_MS}`
  return `${body}.${hmacHex(secret(), `meta:${body}`)}`
}

export function verifyState(state: string | null) {
  if (!state) return null
  const i = state.lastIndexOf(".")
  const body = state.slice(0, i)
  if (!safeEqual(state.slice(i + 1), hmacHex(secret(), `meta:${body}`))) return null
  const [orgId, userId, kind, exp] = body.split(".")
  if (!orgId || !userId || !isKind(kind ?? null) || Number(exp) < Date.now()) return null
  return { orgId, userId, kind: kind as MetaKind }
}

export const redirectUri = (origin: string) => `${(process.env.BETTER_AUTH_URL ?? origin).replace(/\/$/, "")}/api/integrations/meta/callback`

export function authorizeUrl(origin: string, state: string, kind: MetaKind) {
  const q = new URLSearchParams({
    client_id: process.env.META_APP_ID ?? "",
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: SCOPES[kind].join(","),
    state,
  })
  return `${urls().dialog}?${q.toString()}`
}

export async function graph<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${urls().graph}${path}?${new URLSearchParams(params).toString()}`, { signal: AbortSignal.timeout(15_000) })
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } }
  if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`)
  return json
}

/** Échange le code reçu contre un jeton de longue durée (environ 60 jours pour l'utilisateur, sans expiration pour une Page). */
export async function exchangeCode(origin: string, code: string) {
  const short = await graph<{ access_token: string }>("/oauth/access_token", {
    client_id: process.env.META_APP_ID ?? "",
    client_secret: process.env.META_APP_SECRET ?? "",
    redirect_uri: redirectUri(origin),
    code,
  })
  const long = await graph<{ access_token: string }>("/oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: process.env.META_APP_ID ?? "",
    client_secret: process.env.META_APP_SECRET ?? "",
    fb_exchange_token: short.access_token,
  })
  return long.access_token
}

type Found = { accountId: string; accountName: string; detail: string | null; extra: Record<string, string>; token: string }
type RawPage = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }

async function fetchPages(userToken: string): Promise<RawPage[]> {
  type Pages = { data?: RawPage[] }
  const r = await graph<Pages>("/me/accounts", { access_token: userToken, fields: "id,name,access_token,instagram_business_account{id,username}" })
  return r.data ?? []
}

/** Cherche, sur le compte qui vient de se connecter, la Page, le compte Instagram ou le numéro WhatsApp à relier. */
export async function discover(kind: MetaKind, userToken: string): Promise<Found | null> {
  if (kind === "ads") {
    type Accounts = { data?: { id: string; name?: string; account_status?: number; currency?: string }[] }
    const r = await graph<Accounts>("/me/adaccounts", { access_token: userToken, fields: "id,name,account_status,currency", limit: "50" })
    const list = r.data ?? []
    // Le compte actif d'abord (statut 1 chez Meta).
    const a = list.find((x) => x.account_status === 1) ?? list[0]
    return a ? { accountId: a.id, accountName: a.name ?? a.id, detail: a.currency ?? null, extra: { currency: a.currency ?? "" }, token: userToken } : null
  }
  if (kind === "whatsapp") {
    type Biz = { data?: { id: string; name?: string; owned_whatsapp_business_accounts?: { data?: { id: string; name?: string; phone_numbers?: { data?: { id: string; display_phone_number: string; verified_name?: string }[] } }[] } }[] }
    const r = await graph<Biz>("/me/businesses", { access_token: userToken, fields: "id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name}}" })
    for (const b of r.data ?? []) {
      for (const w of b.owned_whatsapp_business_accounts?.data ?? []) {
        const p = w.phone_numbers?.data?.[0]
        if (p) return { accountId: p.id, accountName: p.display_phone_number, detail: p.verified_name ?? w.name ?? null, extra: { wabaId: w.id, businessId: b.id }, token: userToken }
      }
    }
    return null
  }
  const pages = await fetchPages(userToken)
  if (kind === "facebook") {
    const p = pages[0]
    return p ? { accountId: p.id, accountName: p.name, detail: null, extra: { pageId: p.id }, token: p.access_token } : null
  }
  const p = pages.find((x) => x.instagram_business_account)
  return p?.instagram_business_account
    ? { accountId: p.instagram_business_account.id, accountName: `@${p.instagram_business_account.username ?? p.name}`, detail: p.name, extra: { pageId: p.id }, token: p.access_token }
    : null
}

export type PageChoice = { pageId: string; pageName: string; instagram: { id: string; username: string | null } | null }

/** Pages (ou comptes Instagram) accessibles par ce compte Facebook, pour laisser l'utilisateur choisir quand il en gère plusieurs (cas d'une agence). */
export async function listPageChoices(kind: "facebook" | "instagram", userToken: string): Promise<PageChoice[]> {
  const pages = await fetchPages(userToken)
  const relevant = kind === "instagram" ? pages.filter((p) => p.instagram_business_account) : pages
  return relevant.map((p) => ({ pageId: p.id, pageName: p.name, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username ?? null } : null }))
}

/** Relie la Page (ou son compte Instagram) explicitement choisie par l'utilisateur sur l'écran de sélection. */
export async function discoverChosenPage(kind: "facebook" | "instagram", userToken: string, pageId: string): Promise<Found | null> {
  const pages = await fetchPages(userToken)
  const p = pages.find((x) => x.id === pageId)
  if (!p) return null
  if (kind === "facebook") return { accountId: p.id, accountName: p.name, detail: null, extra: { pageId: p.id }, token: p.access_token }
  if (!p.instagram_business_account) return null
  return { accountId: p.instagram_business_account.id, accountName: `@${p.instagram_business_account.username ?? p.name}`, detail: p.name, extra: { pageId: p.id }, token: p.access_token }
}

/** État du choix de Page : signé et chiffré (il transporte le jeton utilisateur Facebook, de courte durée). */
export function signPageChoice(orgId: string, userId: string, kind: MetaKind, userToken: string) {
  const body = `${orgId}.${userId}.${kind}.${Date.now() + STATE_TTL_MS}.${encryptSecret(userToken)}`
  return `${body}.${hmacHex(secret(), `meta-choice:${body}`)}`
}

export function verifyPageChoice(state: string | null) {
  if (!state) return null
  const i = state.lastIndexOf(".")
  const body = state.slice(0, i)
  if (!safeEqual(state.slice(i + 1), hmacHex(secret(), `meta-choice:${body}`))) return null
  const [orgId, userId, kind, exp, tokenEnc] = body.split(".")
  if (!orgId || !userId || !isKind(kind ?? null) || !tokenEnc || Number(exp) < Date.now()) return null
  try {
    return { orgId, userId, kind: kind as MetaKind, userToken: decryptSecret(tokenEnc) }
  } catch {
    return null
  }
}

export async function saveConnection(orgId: string, kind: MetaKind, f: Found) {
  const values = { accountId: f.accountId, accountName: f.accountName, detail: f.detail, extra: JSON.stringify(f.extra), tokenEnc: encryptSecret(f.token), createdAt: new Date() }
  await db.insert(integrationMeta).values({ organizationId: orgId, kind, ...values }).onConflictDoUpdate({ target: [integrationMeta.organizationId, integrationMeta.kind], set: values })
  // WhatsApp : les messages reçus sur ce numéro sont envoyés au CRM.
  if (kind === "whatsapp" && f.extra.wabaId) await subscribeWaba(f.extra.wabaId, f.token)
  // Facebook / Instagram : les messages privés reçus par la Page (ou son compte Instagram) sont envoyés au CRM.
  if ((kind === "facebook" || kind === "instagram") && f.extra.pageId) await subscribePage(f.extra.pageId, f.token)
}

/** Supprime la connexion et retire, au mieux, l'autorisation chez Meta. */
export async function removeConnection(orgId: string, kind: MetaKind) {
  const [row] = await db.select().from(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, kind))).limit(1)
  await db.delete(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, kind)))
  if (!row) return
  try {
    await fetch(`${urls().graph}/me/permissions?${new URLSearchParams({ access_token: decryptSecret(row.tokenEnc) }).toString()}`, { method: "DELETE", signal: AbortSignal.timeout(8000) })
  } catch {
    /* sans importance */
  }
}
