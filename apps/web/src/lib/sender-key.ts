// Clé EXACTE et structurée d'un expéditeur, utilisée pour une association durable (table contact_alias).
// Jamais les 8 derniers chiffres d'un numéro, jamais le titre d'une conversation. Module pur, partagé serveur et tests.

export type AliasChannel = "WhatsApp" | "E-mail" | "Messenger" | "Instagram"
export type AliasKeyType = "phone_e164" | "email" | "messenger_id" | "instagram_id"
export type SenderKey = { channel: AliasChannel; type: AliasKeyType; value: string }

const TYPE_OF_CHANNEL: Record<AliasChannel, AliasKeyType> = { WhatsApp: "phone_e164", "E-mail": "email", Messenger: "messenger_id", Instagram: "instagram_id" }
const CHANNEL_OF_TYPE: Record<AliasKeyType, AliasChannel> = { phone_e164: "WhatsApp", email: "E-mail", messenger_id: "Messenger", instagram_id: "Instagram" }

export const aliasKeyTypeOf = (channel: string): AliasKeyType | null => TYPE_OF_CHANNEL[channel as AliasChannel] ?? null
export const aliasChannelOf = (type: string): AliasChannel | null => CHANNEL_OF_TYPE[type as AliasKeyType] ?? null

/**
 * Numéro complet normalisé (E.164). Seul un numéro écrit avec son indicatif international (« + » ou « 00 ») est accepté :
 * « 98 123 456 » ne désigne aucune personne précise sans pays, donc aucune clé durable.
 */
export function normalizeE164(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim()
  let digits: string
  if (t.startsWith("+")) digits = t.slice(1).replace(/\D/g, "")
  else if (t.startsWith("00")) digits = t.slice(2).replace(/\D/g, "")
  else return null
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null
}

/** Adresse complète en minuscules. Aucune règle de réécriture (ni « +tag », ni points Gmail) : une adresse = une clé. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t : null
}

type Input = { phone?: string | null; email?: string | null; social?: { kind: "messenger" | "instagram"; id: string } | null }

/** Clé durable de l'expéditeur pour le canal du message, ou null s'il n'y en a pas de sûre. */
export function senderKeyOf(channel: string, input: Input): SenderKey | null {
  switch (channel) {
    case "WhatsApp": {
      const v = normalizeE164(input.phone)
      return v ? { channel, type: "phone_e164", value: v } : null
    }
    case "E-mail": {
      const v = normalizeEmail(input.email)
      return v ? { channel, type: "email", value: v } : null
    }
    case "Messenger":
    case "Instagram": {
      const kind = channel === "Messenger" ? "messenger" : "instagram"
      return input.social && input.social.kind === kind && input.social.id.trim() ? { channel, type: channel === "Messenger" ? "messenger_id" : "instagram_id", value: input.social.id.trim() } : null
    }
    default:
      return null
  }
}

/** Toutes les clés durables qu'un message permet de calculer (une par type), pour détecter une contradiction entre plusieurs associations. */
export function allSenderKeys(input: Input): SenderKey[] {
  const out: SenderKey[] = []
  const phone = normalizeE164(input.phone)
  if (phone) out.push({ channel: "WhatsApp", type: "phone_e164", value: phone })
  const email = normalizeEmail(input.email)
  if (email) out.push({ channel: "E-mail", type: "email", value: email })
  if (input.social) out.push({ channel: input.social.kind === "messenger" ? "Messenger" : "Instagram", type: input.social.kind === "messenger" ? "messenger_id" : "instagram_id", value: input.social.id.trim() })
  return out
}

/** Reconstruit une clé depuis les colonnes enregistrées sur la conversation (refuse tout ce qui n'est pas structuré et cohérent avec le canal). */
export function storedSenderKey(channel: string, type: string | null | undefined, value: string | null | undefined): SenderKey | null {
  if (!type || !value) return null
  const expected = aliasKeyTypeOf(channel)
  if (!expected || expected !== type) return null
  return { channel: channel as AliasChannel, type: expected, value }
}

export const sameKey = (a: SenderKey, b: SenderKey) => a.channel === b.channel && a.type === b.type && a.value === b.value

/** Version masquée d'une clé pour l'affichage et le journal (la clé complète reste en base). */
export function maskKey(k: { type: string; value: string }): string {
  if (k.type === "email") {
    const [name = "", domain = ""] = k.value.split("@")
    return `${name.slice(0, 1)}***@${domain}`
  }
  if (k.type === "phone_e164") return `${k.value.slice(0, 4)}***${k.value.slice(-3)}`
  return `${k.value.slice(0, 3)}***${k.value.slice(-2)}`
}
