// WhatsApp multi-clients via Kapso (https://kapso.ai) — fichier SERVEUR uniquement (jamais importé par un écran).
// Coexiste avec la connexion Meta directe (utilisée par le compte propriétaire de la plateforme Flowproodz) :
// - Si une organisation a une connexion Meta directe (integration_meta), Meta direct est utilisé.
// - Pour tous les clients SaaS, Kapso fournit un lien d'onboarding en 1 clic (Setup Link), synchronise le phone_number_id,
//   crée automatiquement le webhook Kapso du numéro (messages reçus / lus / échoués) avec secret chiffré, et envoie via le proxy Meta de Kapso.

import { eq } from "drizzle-orm"
import { db } from "@/db"
import { agentSettings, integrationKapso, message } from "@/db/schema"
import { handleOwnerWhatsAppMessage, matchesOwnerNumber } from "./agent-owner-chat"
import { decryptSecret, encryptSecret, hmacHex, safeEqual } from "./crypto"
import { receiveMessage } from "./inbound"

export class KapsoError extends Error {}

const kapsoBase = () => (process.env.KAPSO_API_BASE_URL ?? "https://api.kapso.ai").replace(/\/+$/, "")
export const kapsoPlatformBase = () => `${kapsoBase()}/platform/v1`
export const kapsoWhatsappProxyBase = () => `${kapsoBase()}/meta/whatsapp/${process.env.KAPSO_GRAPH_VERSION ?? "v24.0"}`

export function kapsoEnabled(): boolean {
  return Boolean((process.env.KAPSO_API_KEY ?? "").trim())
}

function apiKey(): string {
  const k = (process.env.KAPSO_API_KEY ?? "").trim()
  if (!k) throw new KapsoError("Kapso n'est pas encore configuré sur le serveur (KAPSO_API_KEY manquante).")
  return k
}

const signSecret = () => process.env.BETTER_AUTH_SECRET ?? ""
const CALLBACK_TTL_MS = 24 * 3_600_000

export function signKapsoCallback(orgId: string): string {
  const body = `${orgId}.${Date.now() + CALLBACK_TTL_MS}`
  return `${body}.${hmacHex(signSecret(), `kapso:${body}`)}`
}

export function verifyKapsoCallback(token: string | null): string | null {
  if (!token) return null
  const i = token.lastIndexOf(".")
  if (i <= 0) return null
  const body = token.slice(0, i)
  if (!safeEqual(token.slice(i + 1), hmacHex(signSecret(), `kapso:${body}`))) return null
  const [orgId, exp] = body.split(".")
  if (!orgId || Number(exp) < Date.now()) return null
  return orgId
}

async function kapsoFetch<T = Record<string, unknown>>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    redirect: "error",
    headers: {
      "X-API-Key": apiKey(),
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: init.signal ?? AbortSignal.timeout(20_000),
  })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    json = {}
  }
  if (!res.ok) {
    const errMsg = (json.error as { message?: string } | undefined)?.message ?? (typeof json.message === "string" ? json.message : `HTTP ${res.status}`)
    throw new KapsoError(`Kapso a refusé la requête : ${errMsg}`)
  }
  return json as T
}

export async function kapsoConnection(orgId: string) {
  if (!kapsoEnabled()) return null
  const [row] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  if (!row || row.status !== "connected" || !row.phoneNumberId) return null
  return {
    phoneNumberId: row.phoneNumberId,
    number: row.phoneNumber ?? row.phoneNumberId,
    apiKey: apiKey(),
  }
}

export async function kapsoStatusOf(orgId: string) {
  if (!kapsoEnabled()) return { enabled: false, status: null as "pending" | "connected" | null, phoneNumber: null, phoneNumberId: null }
  const [row] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  return {
    enabled: kapsoEnabled(),
    status: (row?.status ?? null) as "pending" | "connected" | null,
    phoneNumber: row?.phoneNumber ?? null,
    phoneNumberId: row?.phoneNumberId ?? null,
  }
}

async function ensureKapsoCustomer(orgId: string, orgName: string): Promise<string> {
  const [existing] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  if (existing?.customerId) return existing.customerId
  const res = await kapsoFetch<{ data?: { id?: string }; id?: string }>(`${kapsoPlatformBase()}/customers`, {
    method: "POST",
    body: JSON.stringify({
      customer: {
        name: (orgName || "Client Flowproodz").slice(0, 200),
        external_customer_id: orgId,
      },
    }),
  })
  const customerId = res.data?.id ?? res.id
  if (!customerId) throw new KapsoError("Kapso n'a pas renvoyé d'identifiant client.")
  await db
    .insert(integrationKapso)
    .values({ organizationId: orgId, customerId, status: "pending" })
    .onConflictDoUpdate({ target: integrationKapso.organizationId, set: { customerId, updatedAt: new Date() } })
  return customerId
}

/** Génère un Setup Link Kapso pour qu'un client connecte son WhatsApp Business en 1 clic (Coexistence ou Dedicated). */
export async function createKapsoSetupLink(orgId: string, orgName: string, baseOrigin: string): Promise<string> {
  const origin = baseOrigin.replace(/\/+$/, "")
  const customerId = await ensureKapsoCustomer(orgId, orgName)
  const signed = encodeURIComponent(signKapsoCallback(orgId))
  const res = await kapsoFetch<{ data?: { url?: string }; url?: string }>(`${kapsoPlatformBase()}/customers/${encodeURIComponent(customerId)}/setup_links`, {
    method: "POST",
    body: JSON.stringify({
      setup_link: {
        allowed_connection_types: ["coexistence", "dedicated"],
        success_redirect_url: `${origin}/api/integrations/kapso/callback?org=${signed}`,
        failure_redirect_url: `${origin}/integrations?kapso=error`,
      },
    }),
  })
  const url = res.data?.url ?? res.url
  if (!url) throw new KapsoError("Kapso n'a pas renvoyé de lien de connexion WhatsApp.")
  return url
}

/** Crée automatiquement le webhook Kapso attaché à ce numéro (obligatoire chez Kapso pour recevoir whatsapp.message.*). */
async function ensureKapsoPhoneWebhook(orgId: string, phoneNumberId: string, baseOrigin: string, existingWebhookId: string | null) {
  if (existingWebhookId) return
  const origin = baseOrigin.replace(/\/+$/, "")
  if (!origin.startsWith("https://") && process.env.KAPSO_ALLOW_INSECURE_HTTP !== "true") return
  try {
    const res = await kapsoFetch<{ data?: { id?: string; secret_key?: string }; id?: string; secret_key?: string }>(
      `${kapsoPlatformBase()}/whatsapp/phone_numbers/${encodeURIComponent(phoneNumberId)}/webhooks`,
      {
        method: "POST",
        body: JSON.stringify({
          whatsapp_webhook: {
            url: `${origin}/api/kapso/webhook`,
            events: ["whatsapp.message.received", "whatsapp.message.delivered", "whatsapp.message.read", "whatsapp.message.failed"],
            kind: "kapso",
            payload_version: "v2",
            active: true,
          },
        }),
      },
    )
    const webhookId = res.data?.id ?? res.id ?? null
    const secret = res.data?.secret_key ?? res.secret_key ?? null
    if (webhookId) {
      await db
        .update(integrationKapso)
        .set({
          webhookId,
          ...(secret ? { webhookSecretEnc: encryptSecret(secret) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(integrationKapso.organizationId, orgId))
    }
  } catch (e) {
    console.error("[kapso] création automatique du webhook numéro", phoneNumberId, e instanceof Error ? e.message : e)
  }
}

/** Synchronise le numéro WhatsApp connecté par le client chez Kapso et provisionne son webhook messages. */
export async function syncKapsoPhoneNumber(orgId: string, baseOrigin: string) {
  const [row] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  if (!row) return null
  const res = await kapsoFetch<{
    data?: { phone_number_id?: string; id?: string; display_phone_number_normalized?: string; display_phone_number?: string; status?: string }[]
  }>(`${kapsoPlatformBase()}/whatsapp/phone_numbers?customer_id=${encodeURIComponent(row.customerId)}`)
  const list = Array.isArray(res.data) ? res.data : []
  const connected = list.find((n) => String(n.status ?? "").toUpperCase() === "CONNECTED") ?? list[0]
  const phoneId = connected?.phone_number_id ?? connected?.id
  if (!connected || !phoneId) return row
  const display = connected.display_phone_number_normalized ?? connected.display_phone_number ?? row.phoneNumber ?? null
  const isOk = !connected.status || String(connected.status).toUpperCase() === "CONNECTED"
  const nextStatus = isOk ? "connected" : "pending"
  await db
    .update(integrationKapso)
    .set({
      phoneNumberId: phoneId,
      phoneNumber: display,
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(eq(integrationKapso.organizationId, orgId))
  if (nextStatus === "connected") {
    await ensureKapsoPhoneWebhook(orgId, phoneId, baseOrigin, row.webhookId)
  }
  return { ...row, phoneNumberId: phoneId, phoneNumber: display, status: nextStatus }
}

export async function disconnectKapsoOf(orgId: string) {
  const [row] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  if (!row) return
  if (row.webhookId && row.phoneNumberId && kapsoEnabled()) {
    await kapsoFetch(`${kapsoPlatformBase()}/whatsapp/phone_numbers/${encodeURIComponent(row.phoneNumberId)}/webhooks/${encodeURIComponent(row.webhookId)}`, { method: "DELETE" }).catch(() => {})
  }
  await db.delete(integrationKapso).where(eq(integrationKapso.organizationId, orgId))
}

function checkHmac(raw: string, signatureHeader: string | null, secret: string | null | undefined): boolean {
  if (!secret || !signatureHeader) return false
  const clean = signatureHeader.trim().replace(/^sha256=/i, "").toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(clean)) return false
  return safeEqual(clean, hmacHex(secret, raw))
}

type KapsoEnvelope = {
  event?: string
  data?: Record<string, unknown>
  phone_number_id?: string
  customer?: { id?: string }
  project?: { id?: string }
  message?: {
    id?: string
    from?: string
    type?: string
    status?: string
    text?: { body?: string }
    kapso?: { content?: string }
  }
  conversation?: { phone_number?: string }
}

/** Vérifie la signature et traite un webhook Kapso (cycle de vie projet OU message/statut d'un numéro). */
export async function verifyAndHandleKapsoWebhook(
  raw: string,
  signatureHeader: string | null,
  eventHeader: string | null,
  baseOrigin: string,
  options: { defer?: boolean } = {},
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  let payload: KapsoEnvelope
  try {
    payload = JSON.parse(raw) as KapsoEnvelope
  } catch {
    return { ok: false, status: 400, body: { error: "JSON invalide" } }
  }
  const event = String(payload.event ?? eventHeader ?? "").trim()
  const data = (payload.data && typeof payload.data === "object" ? (payload.data as KapsoEnvelope) : payload) as KapsoEnvelope
  const phoneNumberId = String(data.phone_number_id ?? payload.phone_number_id ?? "").trim()
  const customerId = String(data.customer?.id ?? payload.customer?.id ?? "").trim()

  // Retrouve la ligne client pour vérifier le secret propre au numéro, ou le secret projet KAPSO_WEBHOOK_SECRET.
  const [row] = phoneNumberId
    ? await db.select().from(integrationKapso).where(eq(integrationKapso.phoneNumberId, phoneNumberId)).limit(1)
    : customerId
      ? await db.select().from(integrationKapso).where(eq(integrationKapso.customerId, customerId)).limit(1)
      : []

  let perNumberSecret: string | null = null
  if (row?.webhookSecretEnc) {
    try {
      perNumberSecret = decryptSecret(row.webhookSecretEnc)
    } catch {
      perNumberSecret = null
    }
  }
  const projectSecret = (process.env.KAPSO_WEBHOOK_SECRET ?? "").trim() || null
  const valid = checkHmac(raw, signatureHeader, perNumberSecret) || checkHmac(raw, signatureHeader, projectSecret)
  if (!valid) return { ok: false, status: 401, body: { error: "signature invalide" } }

  const processEvent = async (): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> => {
  // 1. Événement projet : le client vient de terminer la connexion de son numéro WhatsApp.
  if (event === "whatsapp.phone_number.created" && row) {
    if (process.env.KAPSO_PROJECT_ID && data.project?.id && data.project.id !== process.env.KAPSO_PROJECT_ID) {
      return { ok: false, status: 403, body: { error: "projet Kapso inattendu" } }
    }
    if (phoneNumberId) {
      await db.update(integrationKapso).set({ phoneNumberId, status: "connected", updatedAt: new Date() }).where(eq(integrationKapso.organizationId, row.organizationId))
      await ensureKapsoPhoneWebhook(row.organizationId, phoneNumberId, baseOrigin, row.webhookId)
    }
    await syncKapsoPhoneNumber(row.organizationId, baseOrigin).catch(() => {})
    return { ok: true, status: 200, body: { ok: true, synced: true } }
  }

  if (!row) return { ok: true, status: 200, body: { ok: true, ignored: true } }

  // 2. Statuts de remise / lecture (delivered, read, failed).
  const m = data.message
  if (event === "whatsapp.message.delivered" || event === "whatsapp.message.read" || event === "whatsapp.message.failed") {
    if (m?.id) {
      const st = event.endsWith(".read") ? "read" : event.endsWith(".delivered") ? "delivered" : "failed"
      await db.update(message).set({ deliveryStatus: st }).where(eq(message.externalId, m.id))
    }
    return { ok: true, status: 200, body: { ok: true, statusUpdated: true } }
  }

  // 3. Message entrant du client (ou du propriétaire de l'entreprise !).
  if (!m?.id) return { ok: true, status: 200, body: { ok: true, ignored: true } }
  const rawFrom = String(m.from ?? data.conversation?.phone_number ?? "").replace(/\D/g, "")
  const text = (m.text?.body ?? m.kapso?.content ?? "").trim()
  if (!rawFrom || !text) return { ok: true, status: 200, body: { ok: true, ignored: true } }
  const phone = `+${rawFrom}`

  const [st] = await db.select({ ownerWhatsapp: agentSettings.ownerWhatsapp }).from(agentSettings).where(eq(agentSettings.organizationId, row.organizationId)).limit(1)
  if (st?.ownerWhatsapp && matchesOwnerNumber(phone, st.ownerWhatsapp)) {
    await handleOwnerWhatsAppMessage(row.organizationId, phone, text, m.id)
    return { ok: true, status: 200, body: { ok: true, owner: true } }
  }

  await receiveMessage(row.organizationId, { channel: "WhatsApp", phone, text, externalId: m.id })
  return { ok: true, status: 200, body: { ok: true, received: true } }
  }

  // Kapso, comme Meta, retransmet si le webhook ne répond pas rapidement.
  // La signature est vérifiée avant de lancer le traitement en arrière-plan ;
  // Qwen et les envois WhatsApp ne retardent donc plus l'accusé de réception.
  if (options.defer) {
    void processEvent().catch((e) => console.error("[kapso] traitement webhook", e))
    return { ok: true, status: 200, body: { ok: true, accepted: true } }
  }
  return processEvent()
}
