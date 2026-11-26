import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, notInArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { contact, deal } from "@/db/schema"
import { BRIEF_LIMITS, leadTemperature } from "./contact-brief-core"
import { clearBrief, loadBrief, ownerEditBrief } from "./contact-brief"
import { authed } from "./session"

/** Étape la plus avancée parmi les opportunités actives du contact (Gagnée/Perdue exclues : la qualification ne les concerne plus). */
async function activeDealStage(orgId: string, contactId: string): Promise<string | null> {
  const rows = await db
    .select({ stage: deal.stage })
    .from(deal)
    .where(and(eq(deal.organizationId, orgId), eq(deal.contactId, contactId), eq(deal.archived, false), notInArray(deal.stage, ["Gagnée", "Perdue"])))
    .orderBy(desc(deal.updatedAt))
    .limit(5)
  const rank: Record<string, number> = { Prospect: 0, Qualification: 1, Proposition: 2, Négociation: 2 }
  let best: string | null = null
  for (const r of rows) if (best === null || (rank[r.stage] ?? 0) > (rank[best] ?? 0)) best = r.stage
  return best
}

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
    if (s.plan !== "ia" && !s.demo) return { access: false as const, canEdit: false, brief: null, updatedAt: null as string | null, temperature: null }
    await assertContact(s.organizationId, data.contactId)
    const r = await loadBrief(s.organizationId, data.contactId)
    // Température calculée par le logiciel (jamais par le modèle) : signaux BANT + étape de l'opportunité + fraîcheur du dossier.
    const temperature = r
      ? leadTemperature({
          budget: r.brief.budget,
          timeline: r.brief.timeline,
          decisionMaker: r.brief.decisionMaker,
          dealStage: await activeDealStage(s.organizationId, data.contactId),
          daysSinceLastContact: Math.floor((Date.now() - r.updatedAt.getTime()) / 86_400_000),
        })
      : null
    return { access: true as const, canEdit: s.role === "owner" && !s.demo, brief: r?.brief ?? null, updatedAt: r?.updatedAt.toISOString() ?? null, temperature }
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
      budget: z.string().max(L.budget).optional(),
      timeline: z.string().max(L.timeline).optional(),
      decisionMaker: z.enum(["oui", "non", ""]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertEdit(s)
    await ownerEditBrief(s.organizationId, data.contactId, { wants: data.wants, known: data.known, promises: data.promises, pending: data.pending, nextAction: data.nextAction, budget: data.budget, timeline: data.timeline, decisionMaker: data.decisionMaker })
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
