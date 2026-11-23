// Rattachement explicite d'une conversation « À rapprocher » à une fiche, choisi par un humain.
// Module sans accès base (testable seul) : les lectures et l'écriture atomique sont fournies par inbox-attach.ts.
//
// Garanties : la fiche doit appartenir au même espace que la conversation ; une conversation déjà rattachée n'est jamais réécrite ;
// aucune fiche n'est fusionnée ; RIEN n'est envoyé, aucun ancien message n'est retraité, l'Agent n'est pas appelé
// (ce module n'a d'ailleurs aucun moyen de le faire : ses seules dépendances lisent ou écrivent le rattachement).
// Une association durable n'est créée que si l'humain l'a demandée (case cochée) ET que la clé de l'expéditeur est exacte et structurée.
import { FOLLOWUP_TASK_TITLE, followUpDescription, isUnmatched, parseUnmatchedSubject, verificationTaskTitle } from "../lib/unmatched.ts"
import type { UnmatchedInfo } from "../lib/unmatched.ts"
import type { SenderKey } from "../lib/sender-key.ts"

export type AttachChange = {
  orgId: string
  convId: string
  contactId: string
  newSubject: string
  /** Tâche « Rapprocher un message » à rattacher à la fiche ET terminer ; null si elle n'est pas identifiée sans doute possible. */
  taskId: string | null
  /** Tâche de suivi à créer (d'autres fiches correspondent encore à l'expéditeur), ou null. */
  followUp: { title: string; description: string } | null
  /** Association durable à enregistrer (l'humain l'a demandée et la clé est sûre), ou null. */
  alias: SenderKey | null
  actorId: string
  auditNote: string
}

export type AttachDeps = {
  /** Conversation de CET espace (jamais d'un autre) ; senderKey = expéditeur structuré enregistré à la réception (jamais déduit du titre). */
  loadConversation: (orgId: string, convId: string) => Promise<{ id: string; contactId: string | null; subject: string; channel: string; senderKey: SenderKey | null } | null>
  /** Fiche de CET espace (jamais d'un autre). */
  loadContact: (orgId: string, contactId: string) => Promise<{ id: string; firstName: string; lastName: string; archived: boolean } | null>
  /** Tâches ouvertes sans contact portant exactement ce titre. */
  findVerificationTasks: (orgId: string, title: string) => Promise<{ id: string }[]>
  /** Autres fiches actives du même espace qui partagent encore les clés de l'expéditeur (hors la fiche choisie). */
  findOtherFiches: (orgId: string, keys: UnmatchedInfo["keys"], excludeContactId: string) => Promise<{ id: string; name: string }[]>
  /** Une tâche de suivi ouverte existe-t-elle déjà pour cette fiche et cet expéditeur ? */
  followUpExists: (orgId: string, contactId: string, who: string) => Promise<boolean>
  /** Nombre de fiches ACTIVES de l'espace qui portent exactement cette adresse e-mail. */
  countActiveWithEmail: (orgId: string, email: string) => Promise<number>
  /** Association durable ACTIVE existante pour cette clé exacte dans cet espace. */
  findActiveAlias: (orgId: string, key: SenderKey) => Promise<{ contactId: string } | null>
  /** Écriture atomique ; ok=false si la conversation a été rattachée entre-temps par quelqu'un d'autre ; aliasId = association créée. */
  commit: (change: AttachChange) => Promise<{ ok: boolean; aliasId: string | null }>
}

export type AliasOutcome = "not_requested" | "created" | "already_same" | "refused_no_key" | "refused_shared_email" | "refused_other_contact"
export type AttachResult = { contactName: string; taskCompleted: boolean; followUpCreated: boolean; alias: AliasOutcome; aliasId: string | null; aliasKey: SenderKey | null }

export async function attachConversation(
  deps: AttachDeps,
  input: { orgId: string; convId: string; contactId: string; actorId: string; actorName: string; remember?: boolean },
): Promise<AttachResult> {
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

  // Association durable : seulement si l'humain l'a demandée, avec la clé exacte enregistrée à la réception du message.
  let aliasKey: SenderKey | null = null
  let outcome: AliasOutcome = "not_requested"
  if (input.remember) {
    const key = conv.senderKey
    if (!key) outcome = "refused_no_key"
    // Même adresse e-mail sur plusieurs fiches actives : jamais d'association durable, il faut rattacher à la main chaque fois.
    else if (key.type === "email" && (await deps.countActiveWithEmail(input.orgId, key.value)) > 1) outcome = "refused_shared_email"
    else {
      const existing = await deps.findActiveAlias(input.orgId, key)
      if (existing && existing.contactId !== c.id) outcome = "refused_other_contact"
      else if (existing) outcome = "already_same"
      else {
        aliasKey = key
        outcome = "created"
      }
    }
  }

  const res = await deps.commit({
    orgId: input.orgId,
    convId: conv.id,
    contactId: c.id,
    newSubject: `${conv.channel} — ${name}`.slice(0, 200),
    taskId,
    followUp,
    alias: aliasKey,
    actorId: input.actorId,
    auditNote: `Conversation rattachée à la fiche « ${name} » par ${input.actorName || "un membre"}. Aucun message n'a été envoyé et aucun ancien message n'a été retraité.`,
  })
  if (!res.ok) throw new Error("Cette conversation vient d'être rattachée par quelqu'un d'autre. Rien n'a été modifié.")
  // Une association créée entre-temps par quelqu'un d'autre pour cette clé : rien n'est écrasé.
  if (outcome === "created" && !res.aliasId) outcome = "refused_other_contact"
  return { contactName: name, taskCompleted: taskId !== null, followUpCreated: followUp !== null, alias: outcome, aliasId: res.aliasId, aliasKey: outcome === "created" ? aliasKey : null }
}
