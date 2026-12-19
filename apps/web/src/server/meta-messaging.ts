import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { agentProfile, agentSettings, contact, conversation, integrationMeta, message, organization } from "@/db/schema"
import { orgHasAgent, transcribeAudio } from "./agent-llm"
import { decryptSecret, hmacHex, safeEqual } from "./crypto"
import { receiveMessage } from "./inbound"
import { handleOwnerWhatsAppMessage, matchesOwnerNumber } from "./agent-owner-chat"
import { kapsoConnection, kapsoWhatsappProxyBase } from "./kapso-messaging"
import { UNHEARD_VOICE_PREFIX, markVoice } from "@/lib/understanding"

// Messagerie Meta côté serveur : réception (webhook) et envoi des messages WhatsApp (Cloud API),
// Messenger (Page Facebook) et Instagram (messages privés du compte professionnel relié à la Page).

const version = () => process.env.META_GRAPH_VERSION ?? "v21.0"
const graphBase = () => (process.env.META_GRAPH_BASE ?? `https://graph.facebook.com/${version()}`).replace(/\/$/, "")

/** Vérifie la signature de Meta (en-tête X-Hub-Signature-256) avec la clé secrète de l'application. */
export function validSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET
  if (!secret || !header?.startsWith("sha256=")) return false
  return safeEqual(header.slice(7), hmacHex(secret, raw))
}

/**
 * Connexion WhatsApp d'un espace :
 * 1. Priorité à la connexion Meta directe (compte propriétaire de la plateforme / Proodz).
 * 2. Sinon, connexion Kapso de l'espace client (multi-clients SaaS).
 */
export async function whatsappConnection(orgId: string): Promise<{ mode: "meta" | "kapso"; base: string; authHeaders: Record<string, string>; phoneNumberId: string; number: string; token: string } | null> {
  const [row] = await db.select().from(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, "whatsapp"))).limit(1)
  if (row) {
    try {
      const token = decryptSecret(row.tokenEnc)
      return { mode: "meta", base: graphBase(), authHeaders: { authorization: `Bearer ${token}` }, phoneNumberId: row.accountId, number: row.accountName, token }
    } catch {
      // jeton illisible
    }
  }
  const kapso = await kapsoConnection(orgId)
  if (kapso) {
    return { mode: "kapso", base: kapsoWhatsappProxyBase(), authHeaders: { "X-API-Key": kapso.apiKey }, phoneNumberId: kapso.phoneNumberId, number: kapso.number, token: kapso.apiKey }
  }
  return null
}

/** Numéro au format attendu par WhatsApp : chiffres seulement, avec l'indicatif (216 par défaut pour un numéro tunisien à 8 chiffres). */
export function waNumber(phone: string) {
  let d = phone.replace(/\D/g, "")
  if (d.startsWith("00")) d = d.slice(2)
  if (d.length === 8) d = `216${d}`
  return d
}

export class WhatsAppError extends Error {
  readonly rejected: boolean

  constructor(reason: string, rejected = false) {
    super(reason)
    this.rejected = rejected
  }
}

/** Envoie un message texte depuis le numéro WhatsApp Business de l'espace. Renvoie l'identifiant du message chez Meta. */
export async function sendWhatsAppText(orgId: string, toPhone: string, text: string) {
  const conn = await whatsappConnection(orgId)
  if (!conn) throw new WhatsAppError("WhatsApp n'est pas connecté : ouvrez Intégrations > WhatsApp.", true)
  const res = await fetch(`${conn.base}/${conn.phoneNumberId}/messages`, {
    method: "POST",
    headers: { ...conn.authHeaders, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: waNumber(toPhone), type: "text", text: { preview_url: true, body: text.slice(0, 4096) } }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } }
  if (!res.ok || !json.messages?.[0]?.id) {
    const code = json.error?.code
    // 131047 : plus de 24 h depuis le dernier message du client, WhatsApp exige un modèle approuvé.
    if (code === 131047 || code === 131026)
      throw new WhatsAppError("Plus de 24 h depuis le dernier message du client : WhatsApp n'autorise alors que des modèles de message approuvés. Utilisez « Ouvrir WhatsApp » ou attendez qu'il vous écrive.", true)
    if (code === 190) throw new WhatsAppError("La connexion WhatsApp a expiré : reconnectez WhatsApp dans Intégrations.", true)
    throw new WhatsAppError(`WhatsApp a refusé l'envoi${json.error?.message ? ` : ${json.error.message}` : ""}.`, res.status >= 400 && res.status < 500)
  }
  return json.messages[0].id
}

/**
 * Affiche « en train d'écrire » pour le dernier message entrant WhatsApp.
 * L'appel est volontairement best-effort : une ancienne version de l'API ou
 * un fournisseur proxy qui ne connaît pas encore typing_indicator ne doit
 * jamais empêcher l'envoi de la réponse.
 */
export async function sendWhatsAppTyping(orgId: string, incomingMessageId: string | null | undefined) {
  if (!incomingMessageId) return false
  const conn = await whatsappConnection(orgId)
  if (!conn) return false
  try {
    const res = await fetch(`${conn.base}/${conn.phoneNumberId}/messages`, {
      method: "POST",
      headers: { ...conn.authHeaders, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: incomingMessageId,
        typing_indicator: { type: "text" },
      }),
      signal: AbortSignal.timeout(8_000),
    })
    return res.ok
  } catch {
    return false
  }
}

/** Erreur de l'API WhatsApp traduite en message clair (mêmes cas que l'envoi de texte). */
function whatsappFailure(json: { error?: { code?: number; message?: string } }, what: string) {
  const code = json.error?.code
  if (code === 131047 || code === 131026) return new WhatsAppError("Plus de 24 h depuis le dernier message du client : WhatsApp n'autorise alors que des modèles de message approuvés.")
  if (code === 190) return new WhatsAppError("La connexion WhatsApp a expiré : reconnectez WhatsApp dans Intégrations.")
  return new WhatsAppError(`WhatsApp a refusé ${what}${json.error?.message ? ` : ${json.error.message}` : ""}.`)
}

/**
 * Envoie une photo ou un document (PDF) depuis le numéro WhatsApp Business de l'espace : le fichier est d'abord déposé chez WhatsApp
 * (aucun hébergement public nécessaire), puis envoyé par son identifiant. La légende accompagne le fichier (1024 caractères au plus).
 * Renvoie l'identifiant du message chez Meta.
 */
export async function sendWhatsAppMedia(orgId: string, toPhone: string, file: { kind: "image" | "document"; data: Buffer; mime: string; filename: string; caption?: string }) {
  const conn = await whatsappConnection(orgId)
  if (!conn) throw new WhatsAppError("WhatsApp n'est pas connecté : ouvrez Intégrations > WhatsApp.")
  const form = new FormData()
  form.append("messaging_product", "whatsapp")
  form.append("type", file.mime)
  form.append("file", new Blob([new Uint8Array(file.data)], { type: file.mime }), file.filename)
  const up = await fetch(`${conn.base}/${conn.phoneNumberId}/media`, { method: "POST", headers: { ...conn.authHeaders }, body: form, signal: AbortSignal.timeout(30_000) })
  const upJson = (await up.json().catch(() => ({}))) as { id?: string; error?: { code?: number; message?: string } }
  if (!up.ok || !upJson.id) throw whatsappFailure(upJson, "le fichier")
  const caption = file.caption ? file.caption.slice(0, 1024) : undefined
  const media = file.kind === "document" ? { id: upJson.id, filename: file.filename, ...(caption ? { caption } : {}) } : { id: upJson.id, ...(caption ? { caption } : {}) }
  const res = await fetch(`${conn.base}/${conn.phoneNumberId}/messages`, {
    method: "POST",
    headers: { ...conn.authHeaders, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: waNumber(toPhone), type: file.kind, [file.kind]: media }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } }
  if (!res.ok || !json.messages?.[0]?.id) throw whatsappFailure(json, "l'envoi")
  return json.messages[0].id
}

type SocialKind = "messenger" | "instagram"

/** Connexion Messenger (Page Facebook) ou Instagram d'un espace : Page, compte et jeton de la Page. */
export async function socialConnection(orgId: string, kind: SocialKind) {
  const [row] = await db
    .select()
    .from(integrationMeta)
    .where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, kind === "messenger" ? "facebook" : "instagram")))
    .limit(1)
  if (!row) return null
  try {
    const extra = JSON.parse(row.extra ?? "{}") as { pageId?: string }
    return { accountId: row.accountId, pageId: extra.pageId ?? row.accountId, token: decryptSecret(row.tokenEnc) }
  } catch {
    return null
  }
}

/** Répond à un client sur Messenger ou Instagram (dans les 24 h qui suivent son dernier message). */
export async function sendSocialText(orgId: string, kind: SocialKind, recipientId: string, text: string) {
  const conn = await socialConnection(orgId, kind)
  const name = kind === "messenger" ? "Messenger" : "Instagram"
  if (!conn) throw new WhatsAppError(`${kind === "messenger" ? "Facebook" : "Instagram"} n'est pas connecté : ouvrez Intégrations.`)
  const res = await fetch(`${graphBase()}/me/messages?${new URLSearchParams({ access_token: conn.token }).toString()}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text: text.slice(0, kind === "messenger" ? 2000 : 1000) } }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { message_id?: string; error?: { code?: number; error_subcode?: number; message?: string } }
  if (!res.ok || !json.message_id) {
    const e = json.error
    if (e?.error_subcode === 2018278 || e?.error_subcode === 2534022 || e?.code === 10)
      throw new WhatsAppError(`Plus de 24 h depuis le dernier message du client : ${name} ne permet plus de lui répondre d'ici. Répondez-lui depuis ${name} directement.`)
    if (e?.code === 190) throw new WhatsAppError(`La connexion ${name} a expiré : reconnectez-la dans Intégrations.`)
    throw new WhatsAppError(`${name} a refusé l'envoi${e?.message ? ` : ${e.message}` : ""}.`)
  }
  return json.message_id
}

/** Abonne l'application aux messages privés de la Page (Messenger et Instagram relié), à la connexion. */
export async function subscribePage(pageId: string, token: string) {
  try {
    await fetch(`${graphBase()}/${pageId}/subscribed_apps?${new URLSearchParams({ subscribed_fields: "messages", access_token: token }).toString()}`, { method: "POST", signal: AbortSignal.timeout(10_000) })
  } catch {
    /* peut aussi être fait depuis le tableau de bord de Meta */
  }
}

/** Nom affiché d'un client Messenger / Instagram (au mieux ; sinon un nom générique). */
async function socialName(kind: SocialKind, userId: string, token: string) {
  try {
    const fields = kind === "messenger" ? "first_name,last_name" : "name,username"
    const r = await fetch(`${graphBase()}/${userId}?${new URLSearchParams({ fields, access_token: token }).toString()}`, { signal: AbortSignal.timeout(8000) })
    const j = (await r.json()) as { first_name?: string; last_name?: string; name?: string; username?: string }
    const n = kind === "messenger" ? `${j.first_name ?? ""} ${j.last_name ?? ""}`.trim() : (j.name || j.username || "")
    if (n) return n
  } catch {
    /* nom générique */
  }
  return kind === "messenger" ? "Client Messenger" : "Client Instagram"
}

type SocialEvent = { sender?: { id?: string }; recipient?: { id?: string }; message?: { mid?: string; text?: string; is_echo?: boolean; attachments?: { type?: string }[] } }

/** Messages privés Messenger (object « page ») ou Instagram (object « instagram »). */
async function handleSocial(payload: { object?: string; entry?: { id?: string; messaging?: SocialEvent[] }[] }) {
  const kind: SocialKind = payload.object === "page" ? "messenger" : "instagram"
  const channel = kind === "messenger" ? "Messenger" : "Instagram"
  let received = 0
  for (const entry of payload.entry ?? []) {
    if (!entry.id) continue
    const [conn] = await db
      .select({ orgId: integrationMeta.organizationId })
      .from(integrationMeta)
      .where(and(eq(integrationMeta.kind, kind === "messenger" ? "facebook" : "instagram"), eq(integrationMeta.accountId, entry.id)))
      .limit(1)
    if (!conn) continue
    for (const ev of entry.messaging ?? []) {
      const m = ev.message
      const from = ev.sender?.id
      // Les « échos » sont les messages envoyés par l'entreprise elle-même : déjà rangés ou écrits hors du CRM.
      if (!m?.mid || !from || m.is_echo || from === entry.id) continue
      try {
        const [dup] = await db.select({ id: message.id }).from(message).where(eq(message.externalId, m.mid)).limit(1)
        if (dup) continue
        const att = m.attachments?.[0]?.type
        const text = (m.text ?? "").trim() || (att ? `[${LABELS[att] ?? "Pièce jointe"} reçu — à ouvrir dans ${channel}]` : "[Message vide]")
        const c = await socialConnection(conn.orgId, kind)
        const name = c ? await socialName(kind, from, c.token) : undefined
        await receiveMessage(conn.orgId, { channel, name, text, externalId: m.mid, social: { kind, id: from } })
        received++
      } catch (e) {
        console.error(`[${kind}] message`, e)
      }
    }
  }
  return { received, statuses: 0 }
}

/** Abonne l'application aux messages du compte WhatsApp Business (à la connexion). */
export async function subscribeWaba(wabaId: string, token: string) {
  try {
    await fetch(`${graphBase()}/${wabaId}/subscribed_apps`, { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
  } catch {
    /* l'abonnement peut aussi être fait depuis le tableau de bord de Meta */
  }
}

type WaMessage = {
  id: string
  from: string
  type: string
  text?: { body?: string }
  button?: { text?: string }
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } }
  image?: { caption?: string }
  document?: { filename?: string; caption?: string }
  location?: { latitude?: number; longitude?: number; name?: string }
  audio?: { id: string; mime_type?: string }
}
type WaValue = { metadata?: { phone_number_id?: string }; contacts?: { wa_id?: string; profile?: { name?: string } }[]; messages?: WaMessage[]; statuses?: { id: string; status: string }[] }
type Payload = { object?: string; entry?: { id?: string; changes?: { field?: string; value?: WaValue }[] }[] }

const LABELS: Record<string, string> = { image: "Photo", video: "Vidéo", audio: "Message vocal", voice: "Message vocal", document: "Document", file: "Fichier", sticker: "Autocollant", location: "Position", contacts: "Contact partagé", story_mention: "Mention en story", share: "Partage" }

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

/** Prévient le propriétaire qu'un message envoyé par l'Agent n'est en fait jamais arrivé. Ne lève jamais d'erreur. */
async function notifyFailedAgentSend(orgId: string, conversationId: string) {
  try {
    const [st] = await db.select({ ownerWhatsapp: agentSettings.ownerWhatsapp }).from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
    if (!st?.ownerWhatsapp) return
    const [conv] = await db.select({ contactId: conversation.contactId }).from(conversation).where(eq(conversation.id, conversationId)).limit(1)
    let name = "un contact"
    if (conv?.contactId) {
      const [c] = await db.select({ firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(eq(contact.id, conv.contactId)).limit(1)
      if (c) name = `${c.firstName} ${c.lastName}`.trim() || name
    }
    await sendWhatsAppText(orgId, st.ownerWhatsapp, `⚠️ Le message WhatsApp envoyé à ${name} n'est en fait jamais arrivé (refusé par WhatsApp après coup). Vérifie dans l'Inbox et recontacte-le autrement si besoin.`)
  } catch (e) {
    console.error("[whatsapp] notification échec de remise", e)
  }
}

const MAX_AUDIO_BYTES = 24 * 1024 * 1024 // limite de l'API audio d'OpenAI (25 Mo)

/**
 * Mots donnés à l'avance au service de transcription : le nom de l'entreprise, ses offres, et le vocabulaire courant d'une vente
 * en Tunisie (français, darija). Sans eux, « devis » prononcé à la tunisienne peut être écrit « 2V ».
 */
async function transcriptionVocabulary(orgId: string): Promise<string> {
  try {
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
    const [p] = await db.select({ offers: agentProfile.offers }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
    const offers = (p?.offers ?? []).map((o) => o.name).filter(Boolean).slice(0, 8).join(", ")
    return `Message WhatsApp à ${org?.name ?? "l'entreprise"}, en français, en tunisien ou en arabe. Mots fréquents : devis, facture, prix, dinars, alf, remise, rendez-vous, paiement, abonnement, commande${offers ? `, ${offers}` : ""}.`
  } catch {
    return ""
  }
}

/** Télécharge puis transcrit une note vocale WhatsApp. Ne lève jamais d'erreur : null si indisponible (pack sans Agent, échec réseau, fichier trop lourd…). */
async function transcribeIncomingAudio(orgId: string, mediaId: string): Promise<string | null> {
  try {
    if (!(await orgHasAgent(orgId))) return null
    const conn = await whatsappConnection(orgId)
    if (!conn) return null
    const metaRes = await fetch(`${graphBase()}/${mediaId}`, { headers: { authorization: `Bearer ${conn.token}` }, signal: AbortSignal.timeout(10_000) })
    const meta = (await metaRes.json().catch(() => ({}))) as { url?: string; mime_type?: string; file_size?: number }
    if (!metaRes.ok || !meta.url) return null
    if (meta.file_size && meta.file_size > MAX_AUDIO_BYTES) return null
    const fileRes = await fetch(meta.url, { headers: { authorization: `Bearer ${conn.token}` }, signal: AbortSignal.timeout(20_000) })
    if (!fileRes.ok) return null
    const buffer = await fileRes.arrayBuffer()
    if (buffer.byteLength > MAX_AUDIO_BYTES) return null
    const text = await transcribeAudio(buffer, meta.mime_type ?? "audio/ogg", await transcriptionVocabulary(orgId))
    return text || null
  } catch (e) {
    console.error("[whatsapp] transcription audio", e)
    return null
  }
}

/** Traite une alerte de Meta. Ne lève pas d'erreur : Meta doit toujours recevoir une réponse 200. */
export async function handleMetaWebhook(payload: Payload) {
  let received = 0
  let statuses = 0
  if (payload.object === "page" || payload.object === "instagram") return handleSocial(payload as Parameters<typeof handleSocial>[0])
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
          const transcribed = m.type === "audio" && m.audio?.id ? await transcribeIncomingAudio(conn.orgId, m.audio.id) : null
          // Une note vocale transcrite est marquée comme telle : l'Agent sait que des mots peuvent être faux (protocole de compréhension).
          const text = transcribed
            ? markVoice(transcribed)
            : m.type === "audio"
              ? `${UNHEARD_VOICE_PREFIX} — transcription indisponible]`
              : waText(m).trim() || "[Message vide]"
          // Message venant du numéro WhatsApp du propriétaire : discussion avec l'Agent (CRM), jamais traité comme un prospect.
          const [st] = await db.select({ ownerWhatsapp: agentSettings.ownerWhatsapp }).from(agentSettings).where(eq(agentSettings.organizationId, conn.orgId)).limit(1)
          if (matchesOwnerNumber(st?.ownerWhatsapp, m.from)) {
            await handleOwnerWhatsAppMessage(conn.orgId, `+${m.from}`, text, m.id)
            received++
            continue
          }
          const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name
          await receiveMessage(conn.orgId, { channel: "WhatsApp", phone: `+${m.from}`, name, text, externalId: m.id })
          received++
        } catch (e) {
          console.error("[whatsapp] message", e)
        }
      }
      for (const s of v.statuses ?? []) {
        if (!STATUS_RANK[s.status]) continue
        const [row] = await db
          .select({ id: message.id, status: message.deliveryStatus, byAgent: message.byAgent, authorName: message.authorName, conversationId: message.conversationId })
          .from(message)
          .where(eq(message.externalId, s.id))
          .limit(1)
        // Les alertes peuvent arriver dans le désordre : on ne revient jamais en arrière (sauf échec).
        if (!row || (STATUS_RANK[row.status ?? ""] ?? 0) >= STATUS_RANK[s.status]!) continue
        await db.update(message).set({ deliveryStatus: s.status }).where(eq(message.id, row.id))
        statuses++
        // L'Agent (ou une automatisation sans supervision humaine) avait annoncé « message envoyé » en se fiant à
        // l'acceptation initiale de Meta : si la remise échoue ensuite, le propriétaire doit le savoir, plutôt que
        // de croire à tort que le client a bien reçu le message.
        if (s.status === "failed" && (row.byAgent || row.authorName === "Réponse automatique")) await notifyFailedAgentSend(conn.orgId, row.conversationId)
      }
    }
  }
  return { received, statuses }
}
