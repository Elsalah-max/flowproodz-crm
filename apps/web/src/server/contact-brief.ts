import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { contact, contactBrief } from "@/db/schema"
import { applyOwnerEdit, briefFromRow, emptyBrief, isEmptyBrief } from "./contact-brief-core"
import type { Brief, OwnerEdit } from "./contact-brief-core"

// Accès base du dossier commercial vivant. TOUJOURS limité à l'espace de l'entreprise : un contact d'un autre espace n'existe pas ici.

/** Dossier d'un contact (ou null s'il n'en a pas encore, ou si le contact n'appartient pas à cet espace). */
export async function loadBrief(orgId: string, contactId: string): Promise<{ brief: Brief; updatedAt: Date } | null> {
  const [r] = await db
    .select()
    .from(contactBrief)
    .where(and(eq(contactBrief.organizationId, orgId), eq(contactBrief.contactId, contactId)))
    .limit(1)
  if (!r) return null
  return { brief: briefFromRow({ wants: r.wants, known: r.known, promises: r.promises, pending: r.pending, nextAction: r.nextAction, editedByOwner: r.editedByOwner, budget: r.budget, timeline: r.timeline, decisionMaker: r.decisionMaker }), updatedAt: r.updatedAt }
}

/** Enregistre le dossier mis à jour par l'Agent (jamais un dossier vide : on n'écrase rien avec du vide). */
export async function saveBrief(orgId: string, contactId: string, brief: Brief) {
  if (isEmptyBrief(brief)) return
  // Le contact doit appartenir à cet espace.
  const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  if (!c) return
  const values = { wants: brief.wants, known: brief.known, promises: brief.promises, pending: brief.pending, nextAction: brief.nextAction, editedByOwner: brief.editedByOwner, budget: brief.budget, timeline: brief.timeline, decisionMaker: brief.decisionMaker, updatedAt: new Date() }
  await db.insert(contactBrief).values({ organizationId: orgId, contactId, ...values }).onConflictDoUpdate({ target: [contactBrief.organizationId, contactBrief.contactId], set: values })
}

/** Correction à la main par le propriétaire : prime sur l'Agent (le dossier est marqué « corrigé par le propriétaire »). */
export async function ownerEditBrief(orgId: string, contactId: string, edit: OwnerEdit) {
  const [c] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  if (!c) throw new Error("Contact introuvable")
  const cur = (await loadBrief(orgId, contactId))?.brief ?? emptyBrief()
  const brief = applyOwnerEdit(cur, edit, new Date())
  const values = { wants: brief.wants, known: brief.known, promises: brief.promises, pending: brief.pending, nextAction: brief.nextAction, editedByOwner: true, budget: brief.budget, timeline: brief.timeline, decisionMaker: brief.decisionMaker, updatedAt: new Date() }
  await db.insert(contactBrief).values({ organizationId: orgId, contactId, ...values }).onConflictDoUpdate({ target: [contactBrief.organizationId, contactBrief.contactId], set: values })
  return brief
}

/** Efface le dossier d'un contact (le propriétaire repart d'une page blanche). */
export async function clearBrief(orgId: string, contactId: string) {
  await db.delete(contactBrief).where(and(eq(contactBrief.organizationId, orgId), eq(contactBrief.contactId, contactId)))
}
