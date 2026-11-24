import { db } from "@/db"
import { message } from "@/db/schema"
import { filesForCodes, catalogOf } from "./media-library"
import { MEDIA_LIMITS, mediaKind, mediaMessageText, pickMedia, planFiles } from "./media-library-core"
import { sendWhatsAppMedia, sendWhatsAppText } from "./meta-messaging"
import { newId } from "./util"

// Envoi d'une réponse avec des photos et des documents de la bibliothèque, par WhatsApp. Aucun appel à l'IA ici.

export type MediaSendResult = {
  /** Fichiers réellement partis. */
  sent: number
  /** Fichiers prévus. */
  planned: number
  /** Fiches dont au moins un fichier est parti. */
  codes: string[]
  /** Raison du premier échec (le reste n'est pas envoyé). */
  error?: string
}

/**
 * Envoie la réponse avec les fiches demandées (codes validés contre la bibliothèque de L'ESPACE : un code inventé ou d'une autre entreprise est ignoré).
 * Le texte de la réponse accompagne le premier fichier (légende) : si ce premier envoi échoue, RIEN n'est parti, et la réponse ne peut donc
 * pas annoncer des photos qui n'arrivent pas. Un texte trop long pour une légende part avant les fichiers.
 * Enregistre un message dans la conversation avec les fichiers envoyés.
 */
export async function sendMediaReply(orgId: string, convId: string, toPhone: string, text: string, requestedCodes: unknown): Promise<MediaSendResult> {
  const { codes } = pickMedia(requestedCodes, await catalogOf(orgId))
  if (!codes.length) return { sent: 0, planned: 0, codes: [] }
  const { items, files } = await filesForCodes(orgId, codes)
  const order = codes.map((c) => items.find((i) => i.code === c)?.id).filter((x): x is string => !!x)
  const plan = planFiles(files, order)
  if (!plan.length) return { sent: 0, planned: 0, codes: [] }
  const byId = new Map(files.map((f) => [f.id, f]))

  const caption = text.trim()
  const textGoesFirst = caption.length > MEDIA_LIMITS.captionChars
  const sentFiles: typeof plan = []
  let error: string | undefined
  try {
    if (textGoesFirst) await sendWhatsAppText(orgId, toPhone, caption)
    for (const [i, f] of plan.entries()) {
      const file = byId.get(f.id)!
      const kind = mediaKind(file.mime)
      await sendWhatsAppMedia(orgId, toPhone, { kind, data: file.data, mime: file.mime, filename: file.name, caption: i === 0 && !textGoesFirst ? caption || undefined : file.caption || undefined })
      sentFiles.push(f)
    }
  } catch (e) {
    error = e instanceof Error ? e.message : "envoi impossible"
  }

  if (sentFiles.length) {
    const sentItems = items
      .map((it) => ({ it, fs: sentFiles.filter((f) => f.itemId === it.id) }))
      .filter((x) => x.fs.length > 0)
      .map(({ it, fs }) => ({ itemId: it.id, code: it.code, title: it.title, files: fs.map((f) => ({ id: f.id, kind: mediaKind(f.mime), name: f.name })) }))
    const summary = mediaMessageText(sentItems.map((s) => ({ code: s.code, title: s.title, images: s.files.filter((f) => f.kind === "image").length, documents: s.files.filter((f) => f.kind === "document").length })))
    await db.insert(message).values({
      id: newId(),
      conversationId: convId,
      content: caption ? `${caption}\n\n${summary}` : summary,
      authorName: "Agent",
      byAgent: true,
      delivery: "whatsapp",
      sentTo: toPhone,
      deliveryStatus: "sent",
      media: sentItems,
    })
    return { sent: sentFiles.length, planned: plan.length, codes: sentItems.map((s) => s.code), error }
  }
  return { sent: 0, planned: plan.length, codes: [], error }
}
