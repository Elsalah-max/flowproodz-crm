import { createServerFn } from "@tanstack/react-start"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { contact } from "@/db/schema"
import { BRIEF_LIMITS } from "./contact-brief-core"
import { clearBrief, loadBrief, ownerEditBrief } from "./contact-brief"
import { authed } from "./session"

// « Mémoire de l'Agent » sur la fiche d'un contact : lecture pour l'équipe, correction et effacement par le propriétaire. Pack Agent.

type Ctx = { session: { organizationId: string; role: string; plan: string; demo: boolean } }
const sessionOf = (context: unknown) => (context as Ctx).session

async function assertContact(orgId: string, contactId: string) {
  const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  if (!c) throw new Error("Contact introuvable")
}
function assertEdit(s: Ctx["session"]) {
  if (s.plan !== "ia" && !s.demo) throw new Error("L'Agent est inclus dans le pack Agent.")
  if (s.demo) throw new Error("Indisponible dans la démo. Demandez votre accès pour utiliser cette fonction.")
  if (s.role !== "owner") throw new Error("Seul le propriétaire de l'espace peut corriger la mémoire de l'Agent.")
}

const idIn = z.object({ contactId: z.string().min(1).max(64) })

export const getContactBrief = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(idIn)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    if (s.plan !== "ia" && !s.demo) return { access: false as const, canEdit: false, brief: null, updatedAt: null as string | null }
    await assertContact(s.organizationId, data.contactId)
    const r = await loadBrief(s.organizationId, data.contactId)
    return { access: true as const, canEdit: s.role === "owner" && !s.demo, brief: r?.brief ?? null, updatedAt: r?.updatedAt.toISOString() ?? null }
  })

const L = BRIEF_LIMITS
export const saveContactBrief = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(
    idIn.extend({
      wants: z.string().max(L.wants),
      known: z.array(z.string().max(L.knownChars)).max(L.known),
      promises: z.array(z.object({ text: z.string().max(L.promiseChars), done: z.boolean() })).max(L.promises),
      pending: z.array(z.string().max(L.pendingChars)).max(L.pending),
      nextAction: z.string().max(L.nextAction),
    }),
  )
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertEdit(s)
    await ownerEditBrief(s.organizationId, data.contactId, { wants: data.wants, known: data.known, promises: data.promises, pending: data.pending, nextAction: data.nextAction })
    return { ok: true }
  })

export const clearContactBrief = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idIn)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertEdit(s)
    await assertContact(s.organizationId, data.contactId)
    await clearBrief(s.organizationId, data.contactId)
    return { ok: true }
  })
