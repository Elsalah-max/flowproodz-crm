import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { mediaFile, mediaItem } from "@/db/schema"
import { MAX_FILE_BYTES, detectMime, mediaKind, safeFileName } from "./media-library-core"
import type { MediaFileLite, MediaItemLite } from "./media-library-core"
import { newId } from "./util"

// Accès base de la bibliothèque de l'Agent. TOUT est limité à l'espace de l'entreprise : un fichier ne sort jamais d'un autre espace.

/** Limites par entreprise, pour protéger la base (les fichiers sont stockés dans PostgreSQL). */
export const LIBRARY_LIMITS = { items: 500, filesPerItem: 40, totalBytes: 200 * 1024 * 1024 } as const

/** Fiches non archivées, avec le nombre de photos et de documents : ce que l'Agent lit. */
export async function catalogOf(orgId: string): Promise<MediaItemLite[]> {
  const rows = await db.execute(sql`
    select i.id, i.code, i.title, i.description,
      count(f.id) filter (where f.mime <> 'application/pdf')::int as images,
      count(f.id) filter (where f.mime = 'application/pdf')::int as documents
    from media_item i left join media_file f on f.item_id = i.id
    where i.organization_id = ${orgId} and not i.archived
    group by i.id order by i.created_at asc, i.code asc`)
  return (rows.rows as { id: string; code: string; title: string; description: string; images: number; documents: number }[]).map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    description: r.description,
    images: Number(r.images),
    documents: Number(r.documents),
  }))
}

/** Fichiers (avec leur contenu) des fiches dont on donne les codes, dans l'espace de l'entreprise seulement. */
export async function filesForCodes(orgId: string, codes: string[]) {
  if (!codes.length) return { items: [] as MediaItemLite[], files: [] as (MediaFileLite & { data: Buffer })[] }
  const items = (await catalogOf(orgId)).filter((i) => codes.includes(i.code))
  if (!items.length) return { items, files: [] }
  const rows = await db
    .select({ id: mediaFile.id, itemId: mediaFile.itemId, name: mediaFile.name, mime: mediaFile.mime, caption: mediaFile.caption, position: mediaFile.position, data: mediaFile.data })
    .from(mediaFile)
    .where(and(eq(mediaFile.organizationId, orgId), inArray(mediaFile.itemId, items.map((i) => i.id))))
    .orderBy(asc(mediaFile.position), asc(mediaFile.createdAt))
  return { items, files: rows }
}

/** Liste pour l'écran « Bibliothèque » : fiches (même archivées) et leurs fichiers, sans le contenu. */
export async function listLibrary(orgId: string) {
  const items = await db.select().from(mediaItem).where(eq(mediaItem.organizationId, orgId)).orderBy(desc(mediaItem.createdAt))
  const files = await db
    .select({ id: mediaFile.id, itemId: mediaFile.itemId, name: mediaFile.name, mime: mediaFile.mime, size: mediaFile.size, caption: mediaFile.caption, position: mediaFile.position })
    .from(mediaFile)
    .where(eq(mediaFile.organizationId, orgId))
    .orderBy(asc(mediaFile.position), asc(mediaFile.createdAt))
  return items.map((i) => ({ id: i.id, code: i.code, title: i.title, description: i.description, archived: i.archived, files: files.filter((f) => f.itemId === i.id).map((f) => ({ ...f, kind: mediaKind(f.mime) })) }))
}

/** Code court suivant (B1, B2…) libre dans l'espace. */
export async function nextCode(orgId: string): Promise<string> {
  const rows = await db.select({ code: mediaItem.code }).from(mediaItem).where(eq(mediaItem.organizationId, orgId))
  const max = rows.reduce((m, r) => {
    const n = /^B(\d+)$/i.exec(r.code)
    return n ? Math.max(m, Number(n[1])) : m
  }, 0)
  return `B${max + 1}`
}

const CODE_RE = /^[A-Za-z0-9-]{1,12}$/

export async function createItem(orgId: string, userId: string | null, input: { title: string; description?: string; code?: string }) {
  const title = input.title.trim()
  if (!title || title.length > 120) throw new Error("Le titre est obligatoire (120 caractères au plus).")
  const description = (input.description ?? "").trim()
  if (description.length > 1500) throw new Error("La description est trop longue (1 500 caractères au plus).")
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(mediaItem).where(eq(mediaItem.organizationId, orgId))
  if (n >= LIBRARY_LIMITS.items) throw new Error(`${LIBRARY_LIMITS.items} fiches au plus : archivez ou supprimez-en une d'abord.`)
  const code = (input.code ?? "").trim() || (await nextCode(orgId))
  if (!CODE_RE.test(code)) throw new Error("Le code doit faire 1 à 12 caractères : lettres, chiffres ou tiret.")
  const [clash] = await db.select({ id: mediaItem.id }).from(mediaItem).where(and(eq(mediaItem.organizationId, orgId), sql`lower(${mediaItem.code}) = ${code.toLowerCase()}`)).limit(1)
  if (clash) throw new Error(`Le code ${code} est déjà utilisé.`)
  const id = newId()
  await db.insert(mediaItem).values({ id, organizationId: orgId, code, title, description, createdBy: userId })
  return { id, code }
}

export async function updateItem(orgId: string, itemId: string, input: { title?: string; description?: string; archived?: boolean }) {
  const set: Partial<typeof mediaItem.$inferInsert> = { updatedAt: new Date() }
  if (input.title !== undefined) {
    const t = input.title.trim()
    if (!t || t.length > 120) throw new Error("Le titre est obligatoire (120 caractères au plus).")
    set.title = t
  }
  if (input.description !== undefined) {
    const d = input.description.trim()
    if (d.length > 1500) throw new Error("La description est trop longue (1 500 caractères au plus).")
    set.description = d
  }
  if (input.archived !== undefined) set.archived = input.archived
  const r = await db.update(mediaItem).set(set).where(and(eq(mediaItem.id, itemId), eq(mediaItem.organizationId, orgId))).returning({ id: mediaItem.id })
  if (!r.length) throw new Error("Fiche introuvable.")
}

export async function deleteItem(orgId: string, itemId: string) {
  const r = await db.delete(mediaItem).where(and(eq(mediaItem.id, itemId), eq(mediaItem.organizationId, orgId))).returning({ id: mediaItem.id })
  if (!r.length) throw new Error("Fiche introuvable.")
}

/**
 * Ajoute un fichier à une fiche. Le type est lu dans le CONTENU du fichier (jamais l'extension ni le type annoncé) :
 * images JPEG/PNG/WebP et PDF seulement, 5 Mo au plus.
 */
export async function addFile(orgId: string, itemId: string, input: { name: string; bytes: Buffer; caption?: string }) {
  const [item] = await db.select({ id: mediaItem.id }).from(mediaItem).where(and(eq(mediaItem.id, itemId), eq(mediaItem.organizationId, orgId))).limit(1)
  if (!item) throw new Error("Fiche introuvable.")
  if (input.bytes.length === 0) throw new Error("Fichier vide.")
  if (input.bytes.length > MAX_FILE_BYTES) throw new Error(`Fichier trop lourd : ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} Mo au plus.`)
  const mime = detectMime(input.bytes)
  if (!mime) throw new Error("Format refusé : seules les photos (JPEG, PNG, WebP) et les PDF sont acceptés.")
  const [stats] = await db
    .select({ files: sql<number>`count(*) filter (where ${mediaFile.itemId} = ${itemId})::int`, bytes: sql<number>`coalesce(sum(${mediaFile.size}), 0)::bigint` })
    .from(mediaFile)
    .where(eq(mediaFile.organizationId, orgId))
  if (Number(stats?.files ?? 0) >= LIBRARY_LIMITS.filesPerItem) throw new Error(`${LIBRARY_LIMITS.filesPerItem} fichiers au plus par fiche.`)
  if (Number(stats?.bytes ?? 0) + input.bytes.length > LIBRARY_LIMITS.totalBytes) throw new Error(`Espace de la bibliothèque plein (${Math.round(LIBRARY_LIMITS.totalBytes / (1024 * 1024))} Mo) : supprimez des fichiers d'abord.`)
  const caption = (input.caption ?? "").trim().slice(0, 300)
  const [{ next } = { next: 0 }] = await db.select({ next: sql<number>`coalesce(max(${mediaFile.position}) + 1, 0)::int` }).from(mediaFile).where(eq(mediaFile.itemId, itemId))
  const id = newId()
  await db.insert(mediaFile).values({ id, organizationId: orgId, itemId, name: safeFileName(input.name), mime, size: input.bytes.length, data: input.bytes, caption, position: Number(next) })
  return { id, mime, kind: mediaKind(mime) }
}

export async function deleteFile(orgId: string, fileId: string) {
  const r = await db.delete(mediaFile).where(and(eq(mediaFile.id, fileId), eq(mediaFile.organizationId, orgId))).returning({ id: mediaFile.id })
  if (!r.length) throw new Error("Fichier introuvable.")
}

/** Un fichier (avec son contenu), seulement s'il appartient à l'espace : sert à l'aperçu dans le CRM. */
export async function getFile(orgId: string, fileId: string) {
  const [f] = await db.select().from(mediaFile).where(and(eq(mediaFile.id, fileId), eq(mediaFile.organizationId, orgId))).limit(1)
  return f ?? null
}
