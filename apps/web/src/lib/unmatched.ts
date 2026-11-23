// Conversations « À rapprocher » : messages reçus d'un expéditeur que plusieurs fiches pourraient désigner (voir server/inbound.ts).
// Sans nouvelle colonne : ces conversations n'ont pas de contact et portent un objet reconnaissable. Module pur, partagé serveur et navigateur.

export const UNMATCHED_PREFIX = "À rapprocher — "

/** Objet de la conversation créée pour un expéditeur ambigu. */
export const unmatchedSubject = (channel: string, who: string) => `${UNMATCHED_PREFIX}${channel} — ${who}`.slice(0, 200)

/** Titre de la tâche de vérification créée en même temps que la conversation. */
export const verificationTaskTitle = (who: string, channel: string) => `Rapprocher un message : ${who} (${channel})`.slice(0, 200)

/** Une conversation est « à rapprocher » seulement si elle n'a pas de contact ET porte l'objet réservé (une conversation interne sans contact n'en est pas une). */
export const isUnmatched = (c: { contactId: string | null; subject: string }) => c.contactId === null && c.subject.startsWith(UNMATCHED_PREFIX)

export type UnmatchedInfo = { channel: string; who: string; keys: { phone?: string; email?: string; social?: { kind: "messenger" | "instagram"; id: string } } }

/** Retrouve le canal et l'expéditeur (numéro, e-mail ou identifiant social) depuis l'objet, pour proposer les fiches possibles. */
export function parseUnmatchedSubject(subject: string): UnmatchedInfo | null {
  if (!subject.startsWith(UNMATCHED_PREFIX)) return null
  const rest = subject.slice(UNMATCHED_PREFIX.length)
  const i = rest.indexOf(" — ")
  if (i < 0) return null
  const channel = rest.slice(0, i)
  const who = rest.slice(i + 3).trim()
  if (!channel || !who) return null
  const social = /^(messenger|instagram) (.+)$/.exec(who)
  if (social) return { channel, who, keys: { social: { kind: social[1] as "messenger" | "instagram", id: social[2]! } } }
  if (who.includes("@")) return { channel, who, keys: { email: who } }
  return { channel, who, keys: { phone: who } }
}

/** Tâche de suivi créée après un rattachement quand d'autres fiches correspondent encore à l'expéditeur (aucune fusion automatique). */
export const FOLLOWUP_TASK_TITLE = "Vérifier les fiches correspondant à cet expéditeur"

/** Première ligne de la description du suivi : sert à ne jamais créer deux fois la même tâche pour la même fiche et le même expéditeur. */
export const followUpHeader = (who: string) => `Expéditeur : ${who}\n`

export const followUpDescription = (who: string, chosenName: string, others: string[]) =>
  `${followUpHeader(who)}Conversation rattachée à « ${chosenName} ». D'autres fiches correspondent encore à cet expéditeur : ${others.join(" ; ")}. À vérifier par un humain, puis fusionner ou archiver le doublon (rien n'est fusionné automatiquement).`
