// Comportements DÉTERMINISTES de l'Agent, décidés par le logiciel AVANT le modèle :
// demande d'identité (« qui es-tu », « ton nom », « what is your name »…) et salutation seule.
// Ces cas sont prévisibles : les confier au modèle (surtout un petit modèle local) donnait
// des réponses génériques en boucle (« En quoi puis-je vous aider ? » à un client qui demande
// le nom). Le modèle garde tout le reste (vraies demandes, prix, objections…).
// Module pur (aucun accès base, aucun réseau) : testable seul. Aucun appel externe ici —
// compatible avec un moteur 100 % local (Qwen).

import type { DetectedLanguage } from "./agent-config.ts"

export type DeterministicKind = "identity" | "greeting"
export type DeterministicRole = "commercial" | "crm"

const cleanName = (s?: string | null) => (s ?? "").replace(/[<>\r\n]+/g, " ").replace(/\s+/g, " ").trim()

/** « Tu es un humain / une IA / un robot ? » : JAMAIS de réponse fixe — c'est le cas ask_owner existant (le propriétaire décide). */
const AI_QUESTION =
  /(humain|robot|bot|chatbot|intelligence artificielle|personne réelle|vraie personne|are you (a |an )?(human|ai|robot|real)|es-tu (un |une )?(humain|robot|ia)\b|tu es (un |une )?(humain|robot|ia)\b|\bia\b|\bai\b|ذكاء اصطناعي|روبوت|هل أنت (بشري|روبوت)|أنت (روبوت|بشري))/i

const IDENTITY_LATIN =
  /\bqui\s+(?:es|est|êtes|etes)[- ]?(?:tu|vous|toi)\b|\b(?:tu|vous)\s+(?:es|est|êtes|etes)\s+qui\b|\bcomment\s+(?:tu\s+)?t['’]app\w+\b|\bt['’]app\w+\s+comment\b|\bton\s+(?:nom|pr[ée]nom)\b|\bc['’]est\s+qui\b|\bqui\s+parle\b|\bwho\s+are\s+you\b|\bwhat(?:'s| is)\s+your\s+name\b|\byour\s+name\b|\bwho'?s\s+(?:this|speaking)\b|\b(chkoun|chismek|esmek|ismek)\b/i
// En lettres arabes, \b ne fonctionne pas comme en latin : recherche de formes, sans frontières.
const IDENTITY_ARABIC = /(شكون|اسمك|ما اسمك|من أنت|من انت|عرّف بنفسك|عرف بنفسك)/

/** Le client demande qui l'agent est / son nom (orthographes réelles incluses), sans demander humain/IA. */
export function isIdentityQuestion(text: string): boolean {
  if (AI_QUESTION.test(text)) return false
  return IDENTITY_LATIN.test(text) || IDENTITY_ARABIC.test(text)
}

const GREETING_TOKENS = new Set([
  "bonjour", "salut", "bonsoir", "coucou", "hello", "hi", "hey", "good", "morning", "afternoon", "evening",
  "aslema", "asslema", "salam", "salem", "marhba", "marhbe", "ahla",
  "مرحبا", "سلام", "عسلامة", "صباح", "مساء", "السلام", "عليكم", "اهلا", "أهلا",
])
const HOW_ARE_YOU_TOKENS = new Set([
  "comment", "ca", "va", "vas", "how", "are", "you", "labes", "lebess", "labsa", "kifech", "kifeh", "kifesh",
  "حالك", "شخبارك", "اخبارك", "أخبارك", "لاباس", "كيف", "كيفاش",
])

const normTokens = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}]+/gu) ?? []

/** Salutation seule (éventuellement « comment ça va ? »), sans aucune demande : réponse fixe, pas le modèle. */
export function isGreetingOnly(text: string): boolean {
  const tokens = normTokens(text)
  if (!tokens.length) return false
  const hasGreeting = tokens.some((t) => GREETING_TOKENS.has(t))
  const allAllowed = tokens.every((t) => GREETING_TOKENS.has(t) || HOW_ARE_YOU_TOKENS.has(t))
  const onlyHowAreYou = tokens.every((t) => HOW_ARE_YOU_TOKENS.has(t))
  return (hasGreeting && allAllowed) || onlyHowAreYou
}

/** Intention déterministe du message, ou null si le modèle doit traiter (vraie demande…). L'identité prime sur la salutation. */
export function detectDeterministicIntent(text: string): DeterministicKind | null {
  if (isIdentityQuestion(text)) return "identity"
  if (isGreetingOnly(text)) return "greeting"
  return null
}

/** Présentation courte dans la langue demandée : « Je suis X, le commercial de Y » (sans la phrase d'offre d'aide). */
function whoPhrase(language: DetectedLanguage, name: string, org: string, role: DeterministicRole): string {
  if (role === "crm") {
    switch (language) {
      case "en":
        return name && org ? `I'm ${name}, your CRM agent at ${org}` : name ? `I'm ${name}, your CRM agent` : org ? `I'm your CRM agent at ${org}` : "I'm your CRM agent"
      case "tn-latn":
        return name && org ? `Ena ${name}, el agent CRM mte3 ${org}` : name ? `Ena ${name}, el agent CRM mte3na` : org ? `Ena el agent CRM mte3 ${org}` : "Ena el agent CRM mte3na"
      case "tn-arab":
        return name && org ? `أنا ${name}، وكيل الـCRM متاع ${org}` : name ? `أنا ${name}، وكيل الـCRM متاعنا` : org ? `أنا وكيل الـCRM متاع ${org}` : "أنا وكيل الـCRM متاعنا"
      case "ar":
        return name && org ? `أنا ${name}، وكيل إدارة علاقات العملاء في ${org}` : name ? `أنا ${name}، وكيل إدارة علاقات العملاء` : org ? `أنا وكيل إدارة علاقات العملاء في ${org}` : "أنا وكيل إدارة علاقات العملاء"
      default:
        return name && org ? `Je suis ${name}, votre agent CRM chez ${org}` : name ? `Je suis ${name}, votre agent CRM` : org ? `Je suis votre agent CRM chez ${org}` : "Je suis votre agent CRM"
    }
  }
  switch (language) {
    case "en":
      return name && org ? `I'm ${name}, the sales rep at ${org}` : name ? `I'm ${name}, the sales rep` : org ? `I'm the sales rep at ${org}` : "I'm the sales rep"
    case "tn-latn":
      return name && org ? `Ena ${name}, el commercial mte3 ${org}` : name ? `Ena ${name}, el commercial mte3na` : org ? `Ena el commercial mte3 ${org}` : "Ena el commercial mte3na"
    case "tn-arab":
      return name && org ? `أنا ${name}، الكومرسيال متاع ${org}` : name ? `أنا ${name}، الكومرسيال متاعنا` : org ? `أنا الكومرسيال متاع ${org}` : "أنا الكومرسيال متاعنا"
    case "ar":
      return name && org ? `أنا ${name}، مسؤول المبيعات في ${org}` : name ? `أنا ${name}، مسؤول المبيعات` : org ? `أنا مسؤول المبيعات في ${org}` : "أنا مسؤول المبيعات"
    default:
      return name && org ? `Je suis ${name}, le commercial de ${org}` : name ? `Je suis ${name}, votre commercial` : org ? `Je suis le commercial de ${org}` : "Je suis votre commercial"
  }
}

const helpOffer = (language: DetectedLanguage): string => {
  switch (language) {
    case "en":
      return "How can I help you?"
    case "tn-latn":
      return "Kifech najjem n3awnek ?"
    case "tn-arab":
      return "كيفاش نجم نعاونك؟"
    case "ar":
      return "كيف يمكنني مساعدتك؟"
    default:
      return "En quoi puis-je vous aider ?"
  }
}

const greetingWord = (language: DetectedLanguage): string => {
  switch (language) {
    case "en":
      return "Hello 👋"
    case "tn-latn":
      return "Aslema 👋"
    case "tn-arab":
      return "عسلامة 👋"
    case "ar":
      return "مرحبًا 👋"
    default:
      return "Bonjour 👋"
  }
}

/**
 * Réponse fixe pour une intention déterministe, dans la langue résolue du client.
 * « und » → français (aucun signal : comportement historique, la détection d'intention
 * reste alors portée par la forme même du message, ex. « ton nom »).
 */
export function deterministicReply(
  kind: DeterministicKind,
  language: DetectedLanguage,
  opts: { agentName?: string | null; orgName?: string; firstReply?: boolean; role?: DeterministicRole } = {},
): string {
  const lang: DetectedLanguage = language === "und" ? "fr" : language
  const name = cleanName(opts.agentName)
  const org = cleanName(opts.orgName)
  const role = opts.role ?? "commercial"
  if (kind === "identity") return `${whoPhrase(lang, name, org, role)}. ${helpOffer(lang)}`
  // greeting
  const opening = lang === "en" ? "How can I help you?" : lang === "tn-latn" ? "Kifech najjem n3awnek ?" : lang === "tn-arab" ? "كيفاش نجم نعاونك؟" : lang === "ar" ? "كيف يمكنني مساعدتك؟" : "Comment puis-je vous aider ?"
  if (!opts.firstReply || (!name && !org)) return `${greetingWord(lang)} ${opening}`
  const who = whoPhrase(lang, name, org, role)
  const whoAfterGreeting = lang === "fr" ? who.charAt(0).toLowerCase() + who.slice(1) : who
  return `${greetingWord(lang)} ${whoAfterGreeting}. ${opening}`
}
