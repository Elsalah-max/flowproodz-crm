// Rattachement explicite d'une conversation « À rapprocher » à une fiche, choisi par un humain.
// Module sans accès base (testable seul) : les lectures et l'écriture atomique sont fournies par inbox-attach.ts.
//
// Garanties : la fiche doit appartenir au même espace que la conversation ; une conversation déjà rattachée n'est jamais réécrite ;
// aucune fiche n'est fusionnée ; RIEN n'est envoyé, aucun ancien message n'est retraité, l'Agent n'est pas appelé
// (ce module n'a d'ailleurs aucun moyen de le faire : ses seules dépendances lisent ou écrivent le rattachement).
import { isUnmatched, parseUnmatchedSubject, verificationTaskTitle } from "../lib/unmatched.ts"

export type AttachDeps = {
  /** Conversation de CET espace (jamais d'un autre). */
  loadConversation: (orgId: string, convId: string) => Promise<{ id: string; contactId: string | null; subject: string; channel: string } | null>
  /** Fiche de CET espace (jamais d'un autre). */
  loadContact: (orgId: string, contactId: string) => Promise<{ id: string; firstName: string; lastName: string; archived: boolean } | null>
  /** Tâches ouvertes sans contact portant exactement ce titre. */
  findVerificationTasks: (orgId: string, title: string) => Promise<{ id: string }[]>
  /** Écriture atomique ; renvoie false si la conversation a été rattachée entre-temps par quelqu'un d'autre. */
  commit: (change: { orgId: string; convId: string; contactId: string; newSubject: string; taskId: string | null; auditNote: string }) => Promise<boolean>
}

export type AttachResult = { contactName: string; taskLinked: boolean }

export async function attachConversation(deps: AttachDeps, input: { orgId: string; convId: string; contactId: string; actorName: string }): Promise<AttachResult> {
  const conv = await deps.loadConversation(input.orgId, input.convId)
  if (!conv) throw new Error("Conversation introuvable.")
  if (!isUnmatched(conv)) throw new Error("Cette conversation n'est pas à rapprocher (elle a déjà un contact, ou ce n'est pas une conversation à rapprocher).")

  const c = await deps.loadContact(input.orgId, input.contactId)
  if (!c) throw new Error("Fiche introuvable dans cet espace.")
  if (c.archived) throw new Error("Cette fiche est archivée : choisissez une fiche active.")
  const name = `${c.firstName} ${c.lastName}`.trim() || "Contact"

  // La tâche de vérification n'est rattachée que si elle est identifiée sans aucun doute : une seule tâche, au titre exact.
  const info = parseUnmatchedSubject(conv.subject)
  const tasks = info ? await deps.findVerificationTasks(input.orgId, verificationTaskTitle(info.who, info.channel)) : []
  const taskId = tasks.length === 1 ? tasks[0]!.id : null

  const ok = await deps.commit({
    orgId: input.orgId,
    convId: conv.id,
    contactId: c.id,
    newSubject: `${conv.channel} — ${name}`.slice(0, 200),
    taskId,
    auditNote: `Conversation rattachée à la fiche « ${name} » par ${input.actorName || "un membre"}. Aucun message n'a été envoyé et aucun ancien message n'a été retraité.`,
  })
  if (!ok) throw new Error("Cette conversation vient d'être rattachée par quelqu'un d'autre. Rien n'a été modifié.")
  return { contactName: name, taskLinked: taskId !== null }
}
