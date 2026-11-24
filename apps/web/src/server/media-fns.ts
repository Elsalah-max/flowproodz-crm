import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { MAX_FILE_BYTES, MEDIA_LIMITS } from "./media-library-core"
import { addFile, createItem, deleteFile, deleteItem, listLibrary, updateItem } from "./media-library"
import { authed } from "./session"
import { idInput } from "./util"

// Bibliothèque de l'Agent (photos, PDF) : écrans du CRM. Réservée au pack Agent ; seul le propriétaire modifie.

type Ctx = { session: { organizationId: string; userId: string; role: string; plan: string; demo: boolean } }
const sessionOf = (context: unknown) => (context as Ctx).session

function assertAccess(s: Ctx["session"], edit: boolean) {
  if (s.plan !== "ia" && !s.demo) throw new Error("La bibliothèque fait partie du pack Agent.")
  if (edit) {
    if (s.demo) throw new Error("Indisponible dans la démo. Demandez votre accès pour utiliser cette fonction.")
    if (s.role !== "owner") throw new Error("Seul le propriétaire de l'espace peut modifier la bibliothèque.")
  }
}

const B64 = /^[A-Za-z0-9+/]*={0,2}$/

export const listMedia = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const s = sessionOf(context)
    if (s.plan !== "ia" && !s.demo) return { access: false as const, canEdit: false, items: [], limits: MEDIA_LIMITS, maxFileBytes: MAX_FILE_BYTES }
    return { access: true as const, canEdit: s.role === "owner" && !s.demo, items: await listLibrary(s.organizationId), limits: MEDIA_LIMITS, maxFileBytes: MAX_FILE_BYTES }
  })

export const createMediaItem = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ title: z.string().trim().min(1).max(120), description: z.string().max(2000).optional(), code: z.string().trim().max(20).optional() }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s, true)
    const it = await createItem(s.organizationId, s.userId, { title: data.title, description: data.description, code: data.code || undefined })
    return { id: it.id, code: it.code }
  })

export const updateMediaItem = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput.extend({ title: z.string().trim().min(1).max(120).optional(), description: z.string().max(2000).optional(), archived: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s, true)
    await updateItem(s.organizationId, data.id, { title: data.title, description: data.description, archived: data.archived })
    return { ok: true }
  })

export const deleteMediaItem = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s, true)
    await deleteItem(s.organizationId, data.id)
    return { ok: true }
  })

export const uploadMediaFile = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ itemId: z.string().max(64), name: z.string().trim().min(1).max(200), caption: z.string().max(200).optional(), base64: z.string().max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8) }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s, true)
    if (!B64.test(data.base64)) throw new Error("Fichier illisible")
    const f = await addFile(s.organizationId, data.itemId, { name: data.name, bytes: Buffer.from(data.base64, "base64"), caption: data.caption })
    return { id: f.id }
  })

export const deleteMediaFile = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s, true)
    await deleteFile(s.organizationId, data.id)
    return { ok: true }
  })
