// Bibliothèque de l'Agent : photos et documents que l'Agent peut envoyer à un client qui les demande.
// Module pur (aucun accès base, aucun réseau) : catalogue lu par l'Agent, validation de ce qu'il choisit, ordre des envois.
// Principe de sécurité : l'Agent ne choisit QUE des fiches (par code) qui existent dans l'espace de l'entreprise ; le code revalide tout
// avant d'envoyer, et un fichier ne sort jamais d'un autre espace.

export type MediaItemLite = {
  id: string
  code: string
  title: string
  description: string
  /** Nombre de photos et de documents de la fiche. */
  images: number
  documents: number
}

export type MediaFileLite = { id: string; itemId: string; name: string; mime: string; caption: string; position: number }

export const MEDIA_LIMITS = {
  /** Fiches envoyées dans une même réponse. */
  itemsPerReply: 3,
  /** Fichiers envoyés dans une même réponse (WhatsApp : une série de photos raisonnable). */
  filesPerReply: 10,
  /** Légende d'un fichier WhatsApp : 1024 caractères au plus. */
  captionChars: 1000,
  /** Fiches montrées à l'Agent, et taille du catalogue dans son prompt. */
  catalogItems: 40,
  catalogChars: 3500,
  catalogDescriptionChars: 240,
} as const

export const ACCEPTED_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const
export const MAX_FILE_BYTES = 5 * 1024 * 1024

export const mediaKind = (mime: string): "image" | "document" => (mime === "application/pdf" ? "document" : "image")

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
/** Empêche une valeur saisie (titre, description) de refermer le bloc ou d'en ouvrir un autre. */
const safe = (s: string) => s.replace(/</g, "‹").replace(/>/g, "›")

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one)
const counts = (i: MediaItemLite) => {
  const parts: string[] = []
  if (i.images > 0) parts.push(`${i.images} ${plural(i.images, "photo", "photos")}`)
  if (i.documents > 0) parts.push(`${i.documents} ${plural(i.documents, "document", "documents")}`)
  return parts.join(", ")
}

/**
 * Bloc <bibliotheque> donné à l'Agent : une ligne par fiche qui a au moins un fichier. Vide s'il n'y a rien à envoyer.
 * Au-delà de 40 fiches ou de la taille maximale, les suivantes sont omises et l'Agent en est averti (il ne peut pas les envoyer).
 */
export function formatCatalog(items: MediaItemLite[]): string {
  const usable = items.filter((i) => i.images + i.documents > 0)
  if (!usable.length) return ""
  const lines: string[] = []
  let size = 0
  let shown = 0
  for (const i of usable.slice(0, MEDIA_LIMITS.catalogItems)) {
    const line = `${safe(i.code)} — ${safe(clip(i.title, 100))}${i.description ? ` : ${safe(clip(i.description, MEDIA_LIMITS.catalogDescriptionChars))}` : ""} (${counts(i)})`
    if (size + line.length > MEDIA_LIMITS.catalogChars) break
    lines.push(line)
    size += line.length + 1
    shown++
  }
  if (shown < usable.length) lines.push(`(${usable.length - shown} autre(s) fiche(s) non listées ici : tu ne peux pas les envoyer ; demande au client de préciser ce qu'il cherche ou dis que tu vérifies avec l'équipe.)`)
  return `<bibliotheque>\n${lines.join("\n")}\n</bibliotheque>`
}

/**
 * Valide ce que l'Agent a demandé d'envoyer. Seuls comptent les codes qui existent dans la bibliothèque de l'espace et qui ont des fichiers ;
 * doublons et casse ignorés ; au plus 3 fiches. Les codes refusés sont renvoyés (ils ne sont jamais envoyés).
 */
export function pickMedia(requested: unknown, items: MediaItemLite[]): { codes: string[]; rejected: string[] } {
  const asked = Array.isArray(requested) ? requested.filter((x): x is string => typeof x === "string") : []
  const byCode = new Map(items.filter((i) => i.images + i.documents > 0).map((i) => [i.code.toLowerCase(), i.code]))
  const codes: string[] = []
  const rejected: string[] = []
  for (const raw of asked) {
    const key = raw.trim().toLowerCase()
    if (!key) continue
    const real = byCode.get(key)
    if (!real) {
      if (!rejected.includes(raw.trim())) rejected.push(raw.trim())
    } else if (!codes.includes(real) && codes.length < MEDIA_LIMITS.itemsPerReply) codes.push(real)
  }
  return { codes, rejected }
}

/** Ordre d'envoi : photos d'abord (dans l'ordre de la fiche), puis documents ; au plus 10 fichiers au total, fiche après fiche. */
export function planFiles(files: MediaFileLite[], itemOrder: string[]): MediaFileLite[] {
  const rank = new Map(itemOrder.map((id, i) => [id, i]))
  const sorted = [...files].sort((a, b) => (rank.get(a.itemId) ?? 99) - (rank.get(b.itemId) ?? 99) || Number(mediaKind(a.mime) === "document") - Number(mediaKind(b.mime) === "document") || a.position - b.position)
  // Photos de toutes les fiches d'abord, puis les documents : un client veut voir avant de lire.
  const images = sorted.filter((f) => mediaKind(f.mime) === "image")
  const docs = sorted.filter((f) => mediaKind(f.mime) === "document")
  return [...images, ...docs].slice(0, MEDIA_LIMITS.filesPerReply)
}

/** Texte de l'enregistrement dans la conversation : « 📷 B1 — S+2 La Soukra : 6 photos, 1 document ». */
export const mediaMessageText = (items: { code: string; title: string; images: number; documents: number }[]) =>
  items.map((i) => `📎 ${i.code} — ${clip(i.title, 100)} : ${counts({ ...i, id: "", description: "" })}`).join("\n")


/**
 * La réponse ANNONCE des photos ou des documents (« voici les photos », « je vous envoie le plan », « ci-joint »).
 * Les limites de mots utilisent les lettres Unicode : « voilà » (avec son accent) est bien reconnu.
 */
const NOT_LETTER_BEFORE = "(?<![\\p{L}])"
const NOT_LETTER_AFTER = "(?![\\p{L}])"
const FILE_WORDS = "photos?|images?|plans?|brochures?|documents?|pdf|vid[ée]os?"
const ANNOUNCE_HERE = new RegExp(`${NOT_LETTER_BEFORE}(?:voici|voila|voilà)${NOT_LETTER_AFTER}[^.?!]{0,40}${NOT_LETTER_BEFORE}(?:${FILE_WORDS})${NOT_LETTER_AFTER}`, "iu")
const ANNOUNCE_SEND = new RegExp(`${NOT_LETTER_BEFORE}(?:je vous (?:envoie|joins?|transmets)|en pi[eè]ce jointe|je t'envoie)${NOT_LETTER_AFTER}[^.?!]{0,40}${NOT_LETTER_BEFORE}(?:${FILE_WORDS})${NOT_LETTER_AFTER}`, "iu")
const ANNOUNCE_ATTACHED = new RegExp(`${NOT_LETTER_BEFORE}ci-joint${NOT_LETTER_AFTER}`, "iu")
export const announcesFiles = (reply: string) => ANNOUNCE_HERE.test(reply) || ANNOUNCE_SEND.test(reply) || ANNOUNCE_ATTACHED.test(reply)

/**
 * Type RÉEL d'un fichier, lu dans ses premiers octets (jamais l'extension ni le type annoncé par le navigateur) : un exécutable
 * renommé en « photo.jpg » est refusé. Renvoie null si ce n'est ni une image JPEG/PNG/WebP ni un PDF.
 */
export function detectMime(bytes: Uint8Array): (typeof ACCEPTED_MIME)[number] | null {
  const at = (i: number) => bytes[i] ?? -1
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg"
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) return "image/png"
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return "image/webp"
  if (at(0) === 0x25 && at(1) === 0x50 && at(2) === 0x44 && at(3) === 0x46 && at(4) === 0x2d) return "application/pdf"
  return null
}

/** Nom de fichier sûr pour WhatsApp et le téléchargement (pas de chemin, pas de caractères de contrôle). */
export const safeFileName = (name: string) => {
  const base = name.split(/[\\/]/).pop() ?? "fichier"
  return base.replace(/[^\w.\- ()À-ÿ]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "fichier"
}
