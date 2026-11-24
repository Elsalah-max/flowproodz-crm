// Dossier CRM d'un contact, présenté à l'Agent Inbox : mise en forme, limites et garde-fou d'identité.
// Module volontairement sans accès base ni réseau (testable seul) : les lectures sont dans contact-file.ts.

export type ContactFile = {
  notes: { at: Date; content: string; author: string | null }[]
  deals: { id: string; name: string; stage: string; amount: string }[]
  tasks: { title: string; type: string; due: Date | null; done: boolean }[]
  quotes: { number: string; status: string; total: string; currency: string; issueDate: string }[]
  /** Derniers échanges sur d'autres canaux (ou tous les canaux pour l'outil get_contact). */
  messages: { at: Date; channel: string; fromCustomer: boolean; byAgent: boolean; content: string }[]
}

/** Limites du dossier montré à l'Agent Inbox. */
export const FILE_LIMITS = {
  notes: 6,
  deals: 5,
  tasks: 5,
  quotes: 5,
  messages: 8,
  noteChars: 300,
  dealNameChars: 80,
  taskTitleChars: 100,
  messageChars: 200,
  /** Plafond du bloc entier : au-delà, il est coupé. */
  totalChars: 3000,
} as const

const clip = (v: string, n: number) => {
  const t = v.replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n)}…` : t
}

/** Empêche une valeur du CRM (note, titre…) de refermer le bloc ou d'en ouvrir un autre. */
const safe = (v: string) => v.replace(/</g, "‹").replace(/>/g, "›")

const day = (d: Date) => d.toISOString().slice(0, 10)
const minute = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ")

const EMPTY_BLOCK = "<dossier_crm>\n</dossier_crm>"

/** Bloc <dossier_crm> ; vide (mais présent) si le contact n'a pas de fiche ou rien à montrer. Ne lève jamais d'erreur. */
export function formatDossier(file: ContactFile | null | undefined): string {
  if (!file) return EMPTY_BLOCK
  const L = FILE_LIMITS
  const lines: string[] = []
  if (file.notes.length) {
    lines.push("Notes (les plus récentes d'abord) :")
    for (const n of file.notes.slice(0, L.notes)) lines.push(`- ${day(n.at)}${n.author === "Agent" ? " [Agent]" : ""} : ${safe(clip(n.content, L.noteChars))}`)
  }
  if (file.deals.length) {
    lines.push("Opportunités ouvertes :")
    for (const d of file.deals.slice(0, L.deals)) lines.push(`- ${safe(clip(d.name, L.dealNameChars))} — étape ${safe(d.stage)}`)
  }
  if (file.tasks.length) {
    lines.push("Tâches ouvertes :")
    for (const t of file.tasks.slice(0, L.tasks)) lines.push(`- ${safe(clip(t.title, L.taskTitleChars))} (${safe(t.type)}${t.due ? `, échéance ${day(t.due)}` : ""})`)
  }
  if (file.quotes.length) {
    lines.push("Devis :")
    for (const q of file.quotes.slice(0, L.quotes)) lines.push(`- ${safe(q.number)} — ${safe(q.status)} — ${safe(q.total)} ${safe(q.currency)} — ${safe(q.issueDate)}`)
  }
  if (file.messages.length) {
    lines.push("Derniers échanges sur d'autres canaux :")
    for (const m of file.messages.slice(0, L.messages)) lines.push(`- ${minute(m.at)} ${safe(m.channel)} ${m.fromCustomer ? "client" : m.byAgent ? "Agent" : "équipe"} : ${safe(clip(m.content, L.messageChars))}`)
  }
  if (!lines.length) return EMPTY_BLOCK
  let body = lines.join("\n")
  if (body.length > L.totalChars) body = `${body.slice(0, L.totalChars)}…`
  return `<dossier_crm>\n${body}\n</dossier_crm>`
}

export type IdentityCheck = { certain: true } | { certain: false; reason: string }

/**
 * Garde-fou d'identité : le dossier d'une personne ne doit jamais servir à répondre à une autre.
 * `keys` = les moyens par lesquels le contact a pu être retrouvé (numéro de 8 chiffres ou plus, e-mail, identifiants Messenger/Instagram).
 * `others` = les AUTRES contacts non archivés de l'espace qui partagent l'une de ces clés.
 */
export function checkIdentity(keys: { phone: boolean; email: boolean; messenger: boolean; instagram: boolean }, others: { id: string }[]): IdentityCheck {
  if (!keys.phone && !keys.email && !keys.messenger && !keys.instagram) return { certain: false, reason: "le contact n'a ni numéro exploitable, ni e-mail, ni identifiant Messenger/Instagram" }
  if (others.length > 0) return { certain: false, reason: `${others.length + 1} contacts de l'espace partagent le même numéro (8 derniers chiffres), e-mail ou identifiant` }
  return { certain: true }
}

export const identityNote = (reason: string) => `Dossier CRM non utilisé par l'Agent pour cette réponse : rapprochement du contact non certain (${reason}). Vérifier et fusionner les fiches si besoin.`

/** « Premier message » se juge sur toute la conversation, pas sur la fenêtre des 20 derniers messages. */
export const isFirstReply = (agentMessagesInConversation: number) => agentMessagesInConversation === 0

/** Opportunité à lier à une tâche : seulement s'il n'y en a qu'une d'ouverte. */
export const singleOpenDealId = (openDeals: { id: string }[]): string | null => (openDeals.length === 1 ? openDeals[0]!.id : null)

/** Valeurs de la tâche créée quand l'Agent passe la main : liée au contact (et à l'opportunité ouverte s'il n'y en a qu'une). */
export function handoffTaskValues(p: { id: string; organizationId: string; contactName: string; contactId: string | null; reason: string; openDeals: { id: string }[]; now: Date }) {
  return {
    id: p.id,
    organizationId: p.organizationId,
    type: "Tâche" as const,
    title: `Répondre à ${p.contactName} : ${p.reason || "conversation à reprendre"}`.slice(0, 200),
    dueDate: p.now,
    contactId: p.contactId,
    dealId: singleOpenDealId(p.openDeals),
  }
}

/** Message utilisateur envoyé au modèle : le dossier est dans son propre bloc, séparé de la conversation. */
export function inboxUserMessage(p: { contactName: string; status: string; subject: string; dossier: string; transcript: string; facts?: string }) {
  // Les faits datés (appels, derniers échanges, devis…) viennent après le dossier ; absents si l'identité du contact n'est pas certaine.
  const facts = p.facts ? `${p.facts}\n` : ""
  return `<client nom="${p.contactName}" statut="${p.status}" />\n${p.dossier}\n${facts}<sujet>${p.subject}</sujet>\n<conversation>\n${p.transcript}\n</conversation>\n\nRédige la prochaine réponse au client.`
}
