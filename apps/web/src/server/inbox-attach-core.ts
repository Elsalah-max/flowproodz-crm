// Rattachement explicite d'une conversation « À rapprocher » à une fiche, choisi par un humain.
// Module sans accès base (testable seul) : les lectures et l'écriture atomique sont fournies par inbox-attach.ts.
//
// Garanties : la fiche doit appartenir au même espace que la conversation ; une conversation déjà rattachée n'est jamais réécrite ;
// aucune fiche n'est fusionnée ; RIEN n'est envoyé, aucun ancien message n'est retraité, l'Agent n'est pas appelé
// (ce module n'a d'ailleurs aucun moyen de le faire : ses seules dépendances lisent ou écrivent le rattachement).
import { FOLLOWUP_TASK_TITLE, followUpDescription, isUnmatched, parseUnmatchedSubject, verificationTaskTitle } from "../lib/unmatched.ts"
import type { UnmatchedInfo } from "../lib/unmatched.ts"

export type AttachChange = {
  orgId: string
  convId: string
  contactId: string
  newSubject: string
  /** Tâche « Rapprocher un message » à rattacher à la fiche ET terminer ; null si elle n'est pas identifiée sans doute possible. */
  taskId: string | null
  /** Tâche de suivi à créer (d'autres fiches correspondent encore à l'expéditeur), ou null. */
  followUp: { title: string; description: string } | null
  actorId: string
  auditNote: string
}

export type AttachDeps = {
  /** Conversation de CET espace (jamais d'un autre). */
  loadConversation: (orgId: string, convId: string) => Promise<{ id: string; contactId: string | null; subject: string; channel: string } | null>
  /** Fiche de CET espace (jamais d'un autre). */
  loadContact: (orgId: string, contactId: string) => Promise<{ id: string; firstName: string; lastName: string; archived: boolean } | null>
  /** Tâches ouvertes sans contact portant exactement ce titre. */
  findVerificationTasks: (orgId: string, title: string) => Promise<{ id: string }[]>
  /** Autres fiches actives du même espace qui partagent encore les clés de l'expéditeur (hors la fiche choisie). */
  findOtherFiches: (orgId: string, keys: UnmatchedInfo["keys"], excludeContactId: string) => Promise<{ id: string; name: string }[]>
  /** Une tâche de suivi ouverte existe-t-elle déjà pour cette fiche et cet expéditeur ? */
  followUpExists: (orgId: string, contactId: string, who: string) => Promise<boolean>
  /** Écriture atomique ; renvoie false si la conversation a été rattachée entre-temps par quelqu'un d'autre. */
  commit: (change: AttachChange) => Promise<boolean>
}

export type AttachResult = { contactName: string; taskCompleted: boolean; followUpCreated: boolean }

export async function attachConversation(deps: AttachDeps, input: { orgId: string; convId: string; contactId: string; actorId: string; actorName: string }): Promise<AttachResult> {
  const conv = await deps.loadConversation(input.orgId, input.convId)
  if (!conv) throw new Error("Conversation introuvable.")
  if (!isUnmatched(conv)) throw new Error("Cette conversation n'est pas à rapprocher (elle a déjà un contact, ou ce n'est pas une conversation à rapprocher).")

  const c = await deps.loadContact(input.orgId, input.contactId)
  if (!c) throw new Error("Fiche introuvable dans cet espace.")
  if (c.archived) throw new Error("Cette fiche est archivée : choisissez une fiche active.")
  const name = `${c.firstName} ${c.lastName}`.trim() || "Contact"

  const info = parseUnmatchedSubject(conv.subject)
  // La tâche de vérification n'est terminée que si elle est identifiée sans aucun doute : une seule tâche, au titre exact.
  const tasks = info ? await deps.findVerificationTasks(input.orgId, verificationTaskTitle(info.who, info.channel)) : []
  const taskId = tasks.length === 1 ? tasks[0]!.id : null

  // Rattacher la conversation ne règle pas les doublons : s'il reste d'autres fiches pour cet expéditeur, une tâche de suivi (unique) le rappelle.
  const others = info ? await deps.findOtherFiches(input.orgId, info.keys, c.id) : []
  const followUp =
    info && others.length > 0 && !(await deps.followUpExists(input.orgId, c.id, info.who))
      ? { title: FOLLOWUP_TASK_TITLE, description: followUpDescription(info.who, name, others.map((o) => `${o.name} (${o.id})`)) }
      : null

  const ok = await deps.commit({
    orgId: input.orgId,
    convId: conv.id,
    contactId: c.id,
    newSubject: `${conv.channel} — ${name}`.slice(0, 200),
    taskId,
    followUp,
    actorId: input.actorId,
    auditNote: `Conversation rattachée à la fiche « ${name} » par ${input.actorName || "un membre"}. Aucun message n'a été envoyé et aucun ancien message n'a été retraité.`,
  })
  if (!ok) throw new Error("Cette conversation vient d'être rattachée par quelqu'un d'autre. Rien n'a été modifié.")
  return { contactName: name, taskCompleted: taskId !== null, followUpCreated: followUp !== null }
}
