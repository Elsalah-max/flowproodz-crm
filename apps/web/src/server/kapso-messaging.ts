import { eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationKapso } from "@/db/schema"
import { hmacHex, safeEqual } from "./crypto"
import { receiveMessage } from "./inbound"

// Connexion WhatsApp via Kapso (https://kapso.ai) : un « customer » Kapso par organisation,
// numéro connecté par le client lui-même via un lien de configuration, sans partager ses identifiants.
// Un seul compte/une seule clé API Kapso pour toutes les organisations (voir KAPSO_API_KEY).

export class KapsoError extends Error {}

const PLATFORM_BASE = "https://api.kapso.ai/platform/v1"
const WHATSAPP_BASE = "https://api.kapso.ai/meta/whatsapp/v24.0"

function apiKey() {
  const key = process.env.KAPSO_API_KEY
  if (!key) throw new KapsoError("Kapso n'est pas configuré (clé API manquante).")
  return key
}

async function kapsoFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: { "x-api-key": apiKey(), "content-type": "application/json", ...init?.headers },
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new KapsoError(`Kapso a refusé la demande (${res.status}).`)
  return json
}

/** Jeton court signé qui protège l'URL de retour (success_redirect_url) : une organisation ne peut pas en usurper une autre. */
export function signOrgCallback(orgId: string) {
  return `${orgId}.${hmacHex(process.env.BETTER_AUTH_SECRET ?? "", orgId)}`
}
export function verifyOrgCallback(token: string | null) {
  if (!token) return null
  const i = token.lastIndexOf(".")
  if (i < 0) return null
  const orgId = token.slice(0, i)
  const sig = token.slice(i + 1)
  return safeEqual(sig, hmacHex(process.env.BETTER_AUTH_SECRET ?? "", orgId)) ? orgId : null
}

/** Connexion WhatsApp (via Kapso) de l'organisation, pour l'afficher dans Intégrations. */
export async function kapsoConnection(orgId: string) {
  const [row] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  return row ?? null
}

/** Crée (ou réutilise) le « customer » Kapso de cette organisation. */
async function ensureCustomer(orgId: string, orgName: string) {
  const [existing] = await db.select({ customerId: integrationKapso.customerId }).from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  if (existing) return existing.customerId
  const res = await kapsoFetch(`${PLATFORM_BASE}/customers`, {
    method: "POST",
    body: JSON.stringify({ customer: { name: orgName.slice(0, 200), external_customer_id: orgId } }),
  })
  const customerId = (res.data as { id?: string } | undefined)?.id
  if (!customerId) throw new KapsoError("Kapso n'a pas renvoyé d'identifiant de client.")
  await db.insert(integrationKapso).values({ organizationId: orgId, customerId, status: "pending" })
  return customerId
}

/** Génère le lien à envoyer au client pour qu'il connecte lui-même son numéro WhatsApp (sans partager ses identifiants). */
export async function createKapsoSetupLink(orgId: string, orgName: string) {
  const customerId = await ensureCustomer(orgId, orgName)
  const res = await kapsoFetch(`${PLATFORM_BASE}/customers/${customerId}/setup_links`, {
    method: "POST",
    body: JSON.stringify({
      setup_link: {
        allowed_connection_types: ["dedicated"],
        meta_billing_mode: "partner_managed", // Kapso absorbe les frais Meta sur notre compte ; invisible pour le client.
        success_redirect_url: `${process.env.BETTER_AUTH_URL}/api/integrations/kapso/callback?org=${encodeURIComponent(signOrgCallback(orgId))}`,
      },
    }),
  })
  const url = (res.data as { url?: string } | undefined)?.url
  if (!url) throw new KapsoError("Kapso n'a pas renvoyé de lien de configuration.")
  return url
}

/** Appelé au retour du client sur success_redirect_url : va chercher le numéro qu'il vient de connecter. */
export async function syncKapsoPhoneNumber(orgId: string) {
  const [row] = await db.select().from(integrationKapso).where(eq(integrationKapso.organizationId, orgId)).limit(1)
  if (!row) return null
  const res = await kapsoFetch(`${PLATFORM_BASE}/whatsapp/phone_numbers?customer_id=${encodeURIComponent(row.customerId)}`)
  const numbers = (res.data as { phone_number_id: string; display_phone_number_normalized?: string; display_phone_number?: string; status?: string }[] | undefined) ?? []
  const connected = numbers.find((n) => n.status === "CONNECTED") ?? numbers[0]
  if (!connected) return row
  await db
    .update(integrationKapso)
    .set({ phoneNumberId: connected.phone_number_id, phoneNumber: connected.display_phone_number_normalized ?? connected.display_phone_number ?? null, status: connected.status === "CONNECTED" ? "connected" : "pending", updatedAt: new Date() })
    .where(eq(integrationKapso.organizationId, orgId))
  return { ...row, phoneNumberId: connected.phone_number_id, status: connected.status === "CONNECTED" ? "connected" : "pending" }
}

/** Envoie un message WhatsApp texte via Kapso (remplace l'envoi direct Meta pour les organisations connectées via Kapso). */
export async function sendKapsoWhatsAppText(orgId: string, toPhone: string, text: string) {
  const conn = await kapsoConnection(orgId)
  if (!conn?.phoneNumberId) throw new KapsoError("WhatsApp (Kapso) n'est pas connecté pour cette organisation.")
  const res = await kapsoFetch(`${WHATSAPP_BASE}/${conn.phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: toPhone.replace(/\D/g, ""), type: "text", text: { body: text.slice(0, 4096) } }),
  })
  const id = (res.messages as { id?: string }[] | undefined)?.[0]?.id
  if (!id) throw new KapsoError("Kapso n'a pas confirmé l'envoi du message.")
  return id
}

/** Vérifie la signature d'un webhook Kapso (en-tête X-Webhook-Signature, HMAC-SHA256 du corps brut). */
export function validKapsoSignature(raw: string, header: string | null) {
  const secret = process.env.KAPSO_WEBHOOK_SECRET
  if (!secret || !header) return false
  return safeEqual(header, hmacHex(secret, raw))
}

type KapsoMessageEvent = {
  message?: { id?: string; from?: string; type?: string; text?: { body?: string }; kapso?: { content?: string } }
  conversation?: { phone_number?: string }
  phone_number_id?: string
}

/** Traite un webhook « message reçu » de Kapso : retrouve l'organisation via le numéro, range le message dans l'Inbox. */
export async function handleKapsoWebhook(payload: KapsoMessageEvent) {
  const phoneNumberId = payload.phone_number_id
  const m = payload.message
  if (!phoneNumberId || !m?.id) return { ignored: true }
  const from = m.from ?? payload.conversation?.phone_number
  const text = m.text?.body ?? m.kapso?.content
  if (!from || !text) return { ignored: true }
  const [conn] = await db.select({ organizationId: integrationKapso.organizationId }).from(integrationKapso).where(eq(integrationKapso.phoneNumberId, phoneNumberId)).limit(1)
  if (!conn) return { ignored: true }
  await receiveMessage(conn.organizationId, { channel: "WhatsApp", phone: `+${from}`, text, externalId: m.id })
  return { received: true }
}
