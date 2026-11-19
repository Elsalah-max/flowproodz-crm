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
type RawPhone = { id: string; display_phone_number: string; verified_name?: string }
type RawWaba = { id: string; name?: string; phone_numbers?: { data?: RawPhone[] } }
type RawAdAccount = { id: string; name?: string; account_status?: number; currency?: string }

async function fetchPages(userToken: string): Promise<RawPage[]> {
  type Pages = { data?: RawPage[] }
  const r = await graph<Pages>("/me/accounts", { access_token: userToken, fields: "id,name,access_token,instagram_business_account{id,username}" })
  return r.data ?? []
}

async function fetchWabas(userToken: string): Promise<{ waba: RawWaba; businessId: string }[]> {
  type Biz = { data?: { id: string; name?: string; owned_whatsapp_business_accounts?: { data?: RawWaba[] } }[] }
  const r = await graph<Biz>("/me/businesses", { access_token: userToken, fields: "id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name}}" })
  return (r.data ?? []).flatMap((b) => (b.owned_whatsapp_business_accounts?.data ?? []).map((waba) => ({ waba, businessId: b.id })))
}

async function fetchAdAccounts(userToken: string): Promise<RawAdAccount[]> {
  type Accounts = { data?: RawAdAccount[] }
  const r = await graph<Accounts>("/me/adaccounts", { access_token: userToken, fields: "id,name,account_status,currency", limit: "50" })
  // Les comptes actifs d'abord (statut 1 chez Meta).
  return (r.data ?? []).sort((a, b) => (a.account_status === 1 ? -1 : 0) - (b.account_status === 1 ? -1 : 0))
}

export type ChoiceOption = { id: string; label: string; sublabel: string | null }

/** Pages Facebook/Instagram, numéros WhatsApp ou comptes publicitaires accessibles par ce compte : pour laisser choisir quand il y en a plusieurs (cas d'une agence qui gère plusieurs clients). */
export async function listChoices(kind: MetaKind, userToken: string): Promise<ChoiceOption[]> {
  if (kind === "ads") return (await fetchAdAccounts(userToken)).map((a) => ({ id: a.id, label: a.name ?? a.id, sublabel: a.currency ?? null }))
  if (kind === "whatsapp")
    return (await fetchWabas(userToken)).flatMap(({ waba }) => (waba.phone_numbers?.data ?? []).map((p) => ({ id: p.id, label: p.display_phone_number, sublabel: p.verified_name ?? waba.name ?? null })))
  const pages = await fetchPages(userToken)
  const relevant = kind === "instagram" ? pages.filter((p) => p.instagram_business_account) : pages
  return relevant.map((p) =>
    kind === "instagram" && p.instagram_business_account
      ? { id: p.id, label: `@${p.instagram_business_account.username ?? p.name}`, sublabel: p.name }
      : { id: p.id, label: p.name, sublabel: null },
  )
}

/** Relie la Page, le compte Instagram, le numéro WhatsApp ou le compte publicitaire choisi (explicitement, ou le seul disponible). */
export async function discoverChosen(kind: MetaKind, userToken: string, id: string): Promise<Found | null> {
  if (kind === "ads") {
    const a = (await fetchAdAccounts(userToken)).find((x) => x.id === id)
    return a ? { accountId: a.id, accountName: a.name ?? a.id, detail: a.currency ?? null, extra: { currency: a.currency ?? "" }, token: userToken } : null
  }
  if (kind === "whatsapp") {
    for (const { waba, businessId } of await fetchWabas(userToken)) {
      const p = waba.phone_numbers?.data?.find((x) => x.id === id)
      if (p) return { accountId: p.id, accountName: p.display_phone_number, detail: p.verified_name ?? waba.name ?? null, extra: { wabaId: waba.id, businessId }, token: userToken }
    }
    return null
  }
  const p = (await fetchPages(userToken)).find((x) => x.id === id)
  if (!p) return null
  if (kind === "facebook") return { accountId: p.id, accountName: p.name, detail: null, extra: { pageId: p.id }, token: p.access_token }
  if (!p.instagram_business_account) return null
  return { accountId: p.instagram_business_account.id, accountName: `@${p.instagram_business_account.username ?? p.name}`, detail: p.name, extra: { pageId: p.id }, token: p.access_token }
}

/** État du choix (Page, numéro ou compte publicitaire) : signé et chiffré (il transporte le jeton utilisateur Facebook, de courte durée). */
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
