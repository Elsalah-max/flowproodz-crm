// RÔLE DE L'AGENT : c'est un COMMERCIAL, rien d'autre. Il ne génère ni images, ni vidéos, ne crée ni stratégie ni plan marketing, ne rédige pas de contenu marketing, ne code pas.
// Ce n'est pas une simple consigne : ce module reconnaît la demande et la réponse est FIXE (elle ne passe pas par le modèle, donc le modèle ne peut pas dire « oui je peux »).
// Module pur (aucun accès base ni réseau). Reconnaissance volontairement STRICTE : une vraie demande de production (« tu peux me générer des images »),
// jamais une simple mention (« une image de marque », « les photos du bien », « notre stratégie marketing » dans un message à un client).

import type { DetectedLanguage } from "./agent-config.ts"

export type OutOfRole = "image" | "video" | "strategy" | "content" | "code" | "launch_ads"

const IMG = "images?|photos?|illustrations?|visuels?|logos?|affiches?|banni[eè]res?|miniatures?|maquettes?|mockups?|flyers?|designs?|cartes? de visite|infographies?"
const VID = "vid[eé]os?|reels?|clips?|montages?|animations?|tiktoks?"
const GEN = "g[eé]n[eè]re[rz]?s?|g[eé]n[eé]rer|cr[eé]e[rz]?s?|cr[eé]er|dessine[rz]?s?|dessiner|produi\\w*|fabrique[rz]?|con[cç]oi\\w*|concevoir|imagine[rz]?"
const STRAT = "strat[eé]gies?|plans? (?:de )?(?:marketing|communication|contenu|m[eé]dia|publicitaire|lancement)|calendriers? [eé]ditorial"
const CONTENT = "articles?|posts?|publications?|l[eé]gendes?|slogans?|textes? publicitaires?|scripts?|newsletters?|calendriers? [eé]ditorial|contenus?"

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/\bimage de marque\b/g, "identite")
    .replace(/\s+/g, " ")
    .trim()
const R = (src: string) => new RegExp(src, "i")

const PATTERNS: { kind: OutOfRole; res: RegExp[] }[] = [
  {
    kind: "video",
    res: [R(`\\b(?:${GEN}|fai[st]?|faire|monte[rz]?|monter)\\b[^.?!]{0,35}\\b(?:${VID})\\b`)],
  },
  {
    kind: "image",
    res: [
      R(`\\b(?:${GEN})\\b[^.?!]{0,35}\\b(?:${IMG})\\b`),
      R(`\\bfai(?:s|tes)?[- ]?(?:moi|nous)\\b[^.?!]{0,15}\\b(?:${IMG})\\b`),
      R(`\\b(?:peux|peut|pouvez|sais|savez)[- ]?(?:tu|vous)?\\s+(?:me |nous )?faire\\s+(?:des |de |un |une )?(?:${IMG})\\b`),
    ],
  },
  {
    kind: "strategy",
    res: [
      R(`\\b(?:tu|vous)\\s+(?:peux|pouvez|sais|savez)\\s+(?:me |nous )?(?:faire|creer|etablir|donner|elaborer|preparer|rediger|proposer|construire)\\s+(?:une?|ta|des|un petit)?\\s*(?:${STRAT})`),
      R(`\\b(?:fais|cree|etablis|donne|elabore|prepare|redige|propose|construis)[- ](?:moi|nous)\\s+(?:une?|ta|des)?\\s*(?:${STRAT})`),
    ],
  },
  {
    kind: "content",
    res: [
      R(`\\b(?:tu|vous)\\s+(?:peux|pouvez)\\s+(?:me |nous )?(?:rediger|ecrire|faire|creer)\\s+(?:un |une |des )?(?:${CONTENT})`),
      R(`\\b(?:redige|ecris|fais|cree)[- ](?:moi|nous)\\s+(?:un |une |des )?(?:${CONTENT})`),
    ],
  },
  {
    kind: "code",
    res: [R(`\\b(?:ecris|genere|cree|fais|code)[- ](?:moi|nous)\\s+(?:du code|un script|un programme|une fonction)`), R(`\\b(?:tu|vous)\\s+(?:peux|pouvez)\\s+(?:me |nous )?(?:coder|programmer|developper du code)`)],
  },
  {
    kind: "launch_ads",
    res: [
      R(`\\b(?:lance|lancer|cree|creer|publie|publier|active|activer|coupe|couper|modifie|modifier|augmente|augmenter|baisse|baisser)\\b[^.?!]{0,30}\\b(?:campagnes?\\s+(?:pub|publicitaires?|meta|facebook|instagram|google)|pubs?\\s+(?:meta|facebook|instagram|google)|sponsoring)\\b`),
      R(`\\b(?:tu|vous)\\s+(?:peux|pouvez)\\s+(?:me |nous )?(?:lancer|creer|publier|sponsoriser)\\s+(?:une |des |ma |mes )?(?:campagnes?|pubs?|publicites?)\\b`),
    ],
  },
]

/** La demande est-elle hors du rôle d'un commercial ? Retourne le type, ou null. */
export function detectOutOfRole(text: string | null | undefined): OutOfRole | null {
  const t = fold(String(text ?? ""))
  if (!t) return null
  for (const p of PATTERNS) if (p.res.some((re) => re.test(t))) return p.kind
  return null
}

const WHAT_I_DO = "Je peux répondre à tes clients, analyser tes prospects, préparer un devis, un rendez-vous ou un message à valider."
const NOT: Record<OutOfRole, string> = {
  image: "je ne génère ni images ni vidéos",
  video: "je ne génère ni images ni vidéos",
  strategy: "je ne crée ni stratégie ni plan marketing",
  content: "je ne rédige ni articles, ni posts, ni contenu marketing",
  code: "je ne code pas",
  launch_ads: "je ne lance ni ne modifie aucune campagne publicitaire (par contre je peux analyser tes campagnes Meta Ads / Google Ads et te donner leur rapport)",
}

/** Réponse FIXE au propriétaire (WhatsApp et chat du CRM) : jamais « oui je peux ». */
export const ownerRefusal = (kind: OutOfRole) => `Moi je suis un commercial : ${NOT[kind]}, ce n'est pas mon rôle. ${WHAT_I_DO} Que veux-tu que je fasse ?`

/**
 * Réponse FIXE à un client qui demande à l'Agent de générer des images ou des vidéos : sans fermer la porte à la vente.
 * Suit la langue résolue du client ; sans langue fournie (ou français), texte historique inchangé.
 */
export const clientRefusal = (orgName: string, language?: DetectedLanguage) => {
  const org = orgName.trim()
  switch (language) {
    case "en":
      return `I am the sales rep ${org ? `for ${org}` : "for the company"}: I do not generate images or videos myself. Tell me what you need and I will explain what our team can do for you.`
    case "ar":
      return `أنا مسؤول المبيعات ${org ? `لدى ${org}` : "لدى الشركة"}: لا أُنشئ الصور أو مقاطع الفيديو بنفسي. أخبرني بما تحتاجه وسأشرح لك ما يمكن لفريقنا فعله من أجلك.`
    case "tn-arab":
      return `أنا الكومرسيال متاع ${org || "الشركة"} : ما نولّدش التصاور والفيديوات بيدي. قولي شنوّة تحتاج ونفسرلك شنوّة ينجم يعاونك الفريق متاعنا.`
    case "tn-latn":
      return `Ena el commercial mte3 ${org || "el entreprise"} : ma nwalledch la tsawer la videos b yeddi. 9olli chnoua t7eb w nfasserlek chnoua yanjem ya3mello el equipe mte3na.`
    default:
      return `Moi je suis le commercial de ${org || "l'entreprise"} : je ne génère ni images ni vidéos moi-même. Dites-moi ce dont vous avez besoin et je vous explique ce que notre équipe peut faire pour vous.`
  }
}

/** Ce que l'Agent interne sait faire, pour que sa liste de capacités soit exacte (jamais plus). */
export const OWNER_CAPABILITIES =
  "chercher un contact, une opportunité, une tâche, une facture, un devis ou une conversation dans le CRM ; analyser les prospects (qui relancer) ; donner des rapports et analyses de tes campagnes publicitaires (Meta Ads, Google Ads — lecture seule, sans jamais lancer ni modifier de pub), des visiteurs de ton site web (Google Analytics + prospects web), de tes résultats financiers (chiffre d'affaires, dépenses, bénéfice) et ton rapport quotidien du matin ; proposer (après ton OUI) une tâche, une note, un contact, une opportunité, un devis préparé ou envoyé directement au client (WhatsApp / e-mail), un e-mail ou un WhatsApp à un client"

/**
 * « Réponds OUI pour confirmer, ou NON pour annuler » n'a de sens QUE pour une action que l'Agent vient d'enregistrer.
 * Collé à une simple question, il pousse le propriétaire à répondre « non » (qui annule une autre action en attente) : on le retire.
 */
export function stripUnneededConfirm(answer: string): string {
  const parts = answer.split(/(?<=[.!?])\s+/)
  const kept = parts.filter((p) => !(/\boui\b/i.test(p) && /\bnon\b/i.test(p) && /(r[eé]pon|confirm|annul)/i.test(p)))
  const out = kept.join(" ").trim()
  return out || answer.trim()
}

/** Le propriétaire demande si l'Agent le connaît (« tu sais qui je suis ? », « tu me connais ? », « qui suis-je ? »). */
const IDENTITY = /\b(?:tu|vous)\s+(?:sais|savez|connais|connaissez)\s+(?:qui\s+(?:je\s+suis|c'est\s+moi|est\s+(?:ton|votre)\s+(?:patron|propri[eé]taire))|(?:qui\s+)?(?:je\s+suis|moi))\b|\bqui\s+suis[- ]je\b|\btu\s+me\s+connais\b|\bvous\s+me\s+connaissez\b|\bc'est\s+qui\s+(?:ton|le)\s+patron\b/i
export const detectIdentityQuestion = (text: string | null | undefined) => IDENTITY.test(String(text ?? "").normalize("NFC").replace(/[’`]/g, "'"))

/** Réponse FIXE : l'Agent connaît toujours son propriétaire (nom, entreprise) et ne lui demande ni CRM ni numéro. */
export const ownerIdentityReply = (ownerName: string, agentName: string, orgName: string) =>
  `Oui, bien sûr : tu es ${ownerName}, le propriétaire de ${orgName}. Moi je suis ${agentName ? `${agentName}, ` : ""}ton commercial chez ${orgName} : je réponds à tes clients, je note tout dans le CRM, je prépare les devis et les rendez-vous. Je ne fais ni images, ni vidéos, ni stratégie. Que veux-tu que je fasse ?`
