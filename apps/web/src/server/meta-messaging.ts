import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationMeta, message } from "@/db/schema"
import { decryptSecret, hmacHex, safeEqual } from "./crypto"
import { receiveMessage } from "./inbound"

// Messagerie Meta côté serveur : réception (webhook) et envoi des messages WhatsApp par l'API officielle (Cloud API).

const version = () => process.env.META_GRAPH_VERSION ?? "v21.0"
const graphBase = () => (process.env.META_GRAPH_BASE ?? `https://graph.facebook.com/${version()}`).replace(/\/$/, "")

/** Vérifie la signature de Meta (en-tête X-Hub-Signature-256) avec la clé secrète de l'application. */
export function validSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET
  if (!secret || !header?.startsWith("sha256=")) return false
  return safeEqual(header.slice(7), hmacHex(secret, raw))
}

/** Connexion WhatsApp d'un espace : identifiant du numéro et jeton. */
export async function whatsappConnection(orgId: string) {
  const [row] = await db.select().from(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, "whatsapp"))).limit(1)
  if (!row) return null
  try {
    return { phoneNumberId: row.accountId, number: row.accountName, token: decryptSecret(row.tokenEnc) }
  } catch {
    return null
  }
}

/** Numéro au format attendu par WhatsApp : chiffres seulement, avec l'indicatif (216 par défaut pour un numéro tunisien à 8 chiffres). */
export function waNumber(phone: string) {
  let d = phone.replace(/\D/g, "")
  if (d.startsWith("00")) d = d.slice(2)
  if (d.length === 8) d = `216${d}`
  return d
}

export class WhatsAppError extends Error {}

/** Envoie un message texte depuis le numéro WhatsApp Business de l'espace. Renvoie l'identifiant du message chez Meta. */
export async function sendWhatsAppText(orgId: string, toPhone: string, text: string) {
  const conn = await whatsappConnection(orgId)
  if (!conn) throw new WhatsAppError("WhatsApp n'est pas connecté : ouvrez Intégrations > WhatsApp.")
  const res = await fetch(`${graphBase()}/${conn.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${conn.token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: waNumber(toPhone), type: "text", text: { preview_url: true, body: text.slice(0, 4096) } }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } }
  if (!res.ok || !json.messages?.[0]?.id) {
    const code = json.error?.code
    // 131047 : plus de 24 h depuis le dernier message du client, WhatsApp exige un modèle approuvé.
    if (code === 131047 || code === 131026)
      throw new WhatsAppError("Plus de 24 h depuis le dernier message du client : WhatsApp n'autorise alors que des modèles de message approuvés. Utilisez « Ouvrir WhatsApp » ou attendez qu'il vous écrive.")
    if (code === 190) throw new WhatsAppError("La connexion WhatsApp a expiré : reconnectez WhatsApp dans Intégrations.")
    throw new WhatsAppError(`WhatsApp a refusé l'envoi${json.error?.message ? ` : ${json.error.message}` : ""}.`)
  }
  return json.messages[0].id
}

/** Abonne l'application aux messages du compte WhatsApp Business (à la connexion). */
export async function subscribeWaba(wabaId: string, token: string) {
  try {
    await fetch(`${graphBase()}/${wabaId}/subscribed_apps`, { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
  } catch {
    /* l'abonnement peut aussi être fait depuis le tableau de bord de Meta */
  }
}

type WaMessage = { id: string; from: string; type: string; text?: { body?: string }; button?: { text?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } }; image?: { caption?: string }; document?: { filename?: string; caption?: string }; location?: { latitude?: number; longitude?: number; name?: string } }
type WaValue = { metadata?: { phone_number_id?: string }; contacts?: { wa_id?: string; profile?: { name?: string } }[]; messages?: WaMessage[]; statuses?: { id: string; status: string }[] }
type Payload = { object?: string; entry?: { id?: string; changes?: { field?: string; value?: WaValue }[] }[] }

const LABELS: Record<string, string> = { image: "Photo", video: "Vidéo", audio: "Message vocal", voice: "Message vocal", document: "Document", sticker: "Autocollant", location: "Position", contacts: "Contact partagé" }

/** Texte rangé dans l'Inbox pour un message WhatsApp (les médias sont signalés : à ouvrir dans WhatsApp). */
function waText(m: WaMessage) {
  if (m.type === "text") return m.text?.body ?? ""
  if (m.type === "button") return m.button?.text ?? ""
  if (m.type === "interactive") return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? ""
  if (m.type === "location" && m.location) return `[Position] ${m.location.name ?? ""} https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}`.trim()
  const label = LABELS[m.type] ?? "Message"
  const extra = m.image?.caption ?? m.document?.caption ?? m.document?.filename ?? ""
  return `[${label} reçu — à ouvrir dans WhatsApp]${extra ? ` ${extra}` : ""}`
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 }

/** Traite une alerte de Meta. Ne lève pas d'erreur : Meta doit toujours recevoir une réponse 200. */
export async function handleMetaWebhook(payload: Payload) {
  let received = 0
  let statuses = 0
  if (payload.object !== "whatsapp_business_account") return { received, statuses, ignored: payload.object ?? "?" }
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value
      const phoneId = v?.metadata?.phone_number_id
      if (!v || !phoneId) continue
      const [conn] = await db
        .select({ orgId: integrationMeta.organizationId })
        .from(integrationMeta)
        .where(and(eq(integrationMeta.kind, "whatsapp"), eq(integrationMeta.accountId, phoneId)))
        .limit(1)
      if (!conn) continue
      for (const m of v.messages ?? []) {
        try {
          const [dup] = await db.select({ id: message.id }).from(message).where(eq(message.externalId, m.id)).limit(1)
          if (dup) continue
          const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name
          const text = waText(m).trim() || "[Message vide]"
          await receiveMessage(conn.orgId, { channel: "WhatsApp", phone: `+${m.from}`, name, text, externalId: m.id })
          received++
        } catch (e) {
          console.error("[whatsapp] message", e)
        }
      }
      for (const s of v.statuses ?? []) {
        if (!STATUS_RANK[s.status]) continue
        const [row] = await db.select({ id: message.id, status: message.deliveryStatus }).from(message).where(eq(message.externalId, s.id)).limit(1)
        // Les alertes peuvent arriver dans le désordre : on ne revient jamais en arrière (sauf échec).
        if (!row || (STATUS_RANK[row.status ?? ""] ?? 0) >= STATUS_RANK[s.status]!) continue
        await db.update(message).set({ deliveryStatus: s.status }).where(eq(message.id, row.id))
        statuses++
      }
    }
  }
  return { received, statuses }
}
