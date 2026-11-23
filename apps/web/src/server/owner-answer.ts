// Réponse du propriétaire à une question de l'Agent Inbox (ask_owner).
// Module volontairement sans accès base ni réseau : tout passe par des fonctions injectées, ce qui permet de le tester seul.
//
// Règle : un message du propriétaire n'est transmis à un client QUE s'il est de la forme « REPONSE <identifiant> : <réponse> »
// (ex. « REPONSE A3F9 : oui, 10 % c'est ok »). Tout autre message reste une conversation interne et ne part jamais au client.

export type PendingQuestion = { id: string; conversationId: string; question: string }

/** Référence courte (4 caractères) d'une question, donnée au propriétaire dans l'alerte WhatsApp. */
export const questionRef = (id: string) => id.replace(/-/g, "").slice(0, 4).toUpperCase()

export type OwnerMessageRoute =
  | { kind: "internal" } // pas de référence : discussion interne, rien ne part au client
  | { kind: "answer"; question: PendingQuestion; answer: string }
  | { kind: "clarify"; message: string } // référence présente mais impossible de trancher avec certitude

const ANSWER_PREFIX = /^r[ée]ponse\s+#?([0-9a-f]{4})(?![0-9a-z])\s*[:：-]?\s*([\s\S]*)$/i
const ANSWER_WORD = /^r[ée]ponses?\b/i

/** Rappel à ajouter aux réponses internes tant que des questions clients attendent. */
export const answerHowTo = (pending: PendingQuestion[]) =>
  pending.length
    ? `

ℹ️ ${pending.length} question(s) client en attente. Pour y répondre, écris : REPONSE <identifiant> : <ta réponse> (${pending.map((q) => questionRef(q.id)).join(", ")}). Sinon rien n'est transmis au client.`
    : ""

/** Décide si un message du propriétaire répond clairement à une question en attente. Ne devine jamais. */
export function routeOwnerMessage(text: string, pending: PendingQuestion[]): OwnerMessageRoute {
  const m = ANSWER_PREFIX.exec(text.trim())
  if (!m) {
    if (pending.length && ANSWER_WORD.test(text.trim())) {
      return { kind: "clarify", message: `Je ne sais pas à quelle question tu réponds. Écris : REPONSE <identifiant> : <ta réponse> (en attente : ${pending.map((q) => questionRef(q.id)).join(", ")}). Rien n'a été envoyé au client.` }
    }
    return { kind: "internal" }
  }
  const ref = m[1]!.toUpperCase()
  const answer = m[2]!.trim()
  const matches = pending.filter((q) => questionRef(q.id) === ref)
  if (matches.length === 0) {
    return { kind: "clarify", message: `Je ne trouve aucune question en attente avec l'identifiant ${ref} (déjà traitée, ou identifiant erroné). Rien n'a été envoyé au client.` }
  }
  if (matches.length > 1) {
    return { kind: "clarify", message: `Deux questions en attente portent la identifiant ${ref}. Je ne sais pas laquelle tu traites : rien n'a été envoyé au client. Réponds depuis la CRM.` }
  }
  if (!answer) {
    return { kind: "clarify", message: `Tu as indiqué ${ref} mais pas ta réponse. Écris : REPONSE ${ref} : <ta réponse>. Rien n'a été envoyé au client.` }
  }
  return { kind: "answer", question: matches[0]!, answer }
}

/** Le texte renvoyé par le modèle de reformulation est-il utilisable tel quel pour le client ? */
export function usableRewrite(text: string | null | undefined): string | null {
  const t = (text ?? "").trim()
  if (!t || /A_CLARIFIER/i.test(t)) return null
  return t
}

export type RelayDeps = {
  /** Marque la question « répondue » ; false si quelqu'un d'autre l'a déjà prise. */
  claim: (questionId: string) => Promise<boolean>
  /** Remet la question en attente (elle reste à traiter). */
  release: (questionId: string) => Promise<void>
  /** Reformule la réponse du propriétaire pour le client ; peut lever une erreur. */
  rewrite: (q: PendingQuestion, answer: string) => Promise<string | null | undefined>
  /** Envoie au client ; false si le canal est indisponible. */
  send: (conversationId: string, text: string) => Promise<boolean>
  /** Laisse une note interne visible dans la conversation de l'Inbox. */
  noteInternal: (conversationId: string, text: string) => Promise<void>
  contactName: (conversationId: string) => Promise<string | null>
}

/** Transmet la réponse du propriétaire au client. Ne renvoie jamais le texte brut du propriétaire au client. Renvoie le message à dire au propriétaire. */
export async function relayAnswer(deps: RelayDeps, q: PendingQuestion, answer: string): Promise<string> {
  const name = (await deps.contactName(q.conversationId)) ?? "le client"
  if (!(await deps.claim(q.id))) return "Cette question a déjà été traitée."
  let text: string | null = null
  try {
    text = usableRewrite(await deps.rewrite(q, answer))
  } catch {
    text = null
  }
  if (!text) {
    await deps.release(q.id)
    await deps.noteInternal(q.conversationId, `Réponse du propriétaire non transmise : la reformulation a échoué ou n'était pas claire. Question à traiter : ${q.question}`)
    return `Je n'ai pas pu rédiger un message fiable pour ${name}. Rien n'a été envoyé. La question reste en attente (${questionRef(q.id)}) : reformule ta réponse, ou réponds-lui depuis la CRM.`
  }
  let sent = false
  try {
    sent = await deps.send(q.conversationId, text)
  } catch {
    sent = false
  }
  if (!sent) {
    await deps.release(q.id)
    await deps.noteInternal(q.conversationId, `Réponse du propriétaire non envoyée (canal indisponible). Question à traiter : ${q.question}`)
    return `Je n'ai pas pu transmettre à ${name} (canal indisponible). La question reste en attente (${questionRef(q.id)}). Message prévu : « ${text} »`
  }
  return `Transmis à ${name}.`
}
