// Protocole de compréhension de l'Agent : il ne devine jamais un message qu'il n'a pas compris.
// Aucun code serveur ici (testable seul).
//
// Niveau 0 — message automatique (code de sécurité, notification d'une plateforme) : ce n'est pas un prospect, l'Agent ne répond pas.
// Niveau 1 — clair : réponse normale.
// Niveau 2 — un mot ou un passage n'a pas de sens pour CETTE entreprise (« 2V » chez une agence de marketing) :
//            une question ciblée, avec la piste la plus probable tirée du contexte ; jamais d'action sur une supposition.
// Niveau 3 — incompréhensible (vocal inaudible, phrase sans sens) : message fixe « je n'ai pas bien compris, pouvez-vous répéter ? ».
// Niveau 4 — toujours pas compris après une demande de précision : un humain reprend la main, le propriétaire est prévenu.
// Les messages des niveaux 3 et 4 sont écrits ICI, par le code : le modèle ne peut pas les remplacer par une supposition.

import type { DetectedLanguage } from "./agent-config.ts"

/** Début du texte rangé pour une note vocale transcrite automatiquement (visible dans l'Inbox, lu par l'Agent). */
export const VOICE_PREFIX = "🎤 Vocal transcrit : "
/** Texte rangé quand une note vocale n'a pas pu être transcrite (voir meta-messaging.ts). */
export const UNHEARD_VOICE_PREFIX = "[Message vocal reçu"

export const markVoice = (transcript: string) => `${VOICE_PREFIX}${transcript.trim()}`
export const isVoice = (content: string) => content.startsWith(VOICE_PREFIX)
/** Le texte sans la marque « vocal transcrit » (pour reconnaître un « ok », une commande REPONSE…). */
export const stripVoice = (content: string) => (isVoice(content) ? content.slice(VOICE_PREFIX.length) : content)
/** Une note vocale reçue mais jamais transcrite (transcription impossible) : l'Agent n'a RIEN entendu. */
export const isUnheardVoice = (content: string) => content.trim().startsWith(UNHEARD_VOICE_PREFIX)

export const hasArabic = (text: string) => /[؀-ۿ]/.test(text)

// ---------- Niveau 0 : messages automatiques ----------

const CODE_WORDS =
  /(code (de |d['’])?(v[ée]rification|confirmation|s[ée]curit[ée]|connexion|validation|activation|acc[eè]s)|verification code|security code|confirmation code|login code|access code|one[- ]time (code|password|pin)|\bOTP\b|\b2FA\b|mot de passe (temporaire|à usage unique)|رمز (التحقق|التأكيد|الأمان|الدخول)|كود (التحقق|التأكيد))/i
const SHARE_WARNING = /(ne (le |la )?(partagez|communiquez|transmettez) (pas|jamais)|do not share|don['’]t share|never share|لا تشارك|لا تشاركه)/i
const NO_REPLY =
  /(ne r[ée]pondez pas [àa] ce (message|mail|e-mail|courriel|sms)|merci de ne pas r[ée]pondre [àa] ce (message|mail|e-mail|courriel|sms)|(do not|don['’]t|please do not) reply to this (message|email|e-mail|sms)|ceci est un (message|e-mail|mail) (g[ée]n[ée]r[ée] )?automatique|(message|e-mail|mail) (g[ée]n[ée]r[ée]|envoy[ée]) automatiquement|this is an automated (message|email|e-mail|notification))/i
// « 123456 is your Facebook code », « G-123456 est votre code de validation », « Votre code WhatsApp : 123-456 ». Jamais « votre code postal ».
const IS_YOUR_CODE =
  /\d{4,8}\s+(is your|est votre)\b.{0,40}\bcode\b|\b(your|votre) ((facebook|whatsapp|google|instagram|meta|microsoft|apple|tiktok|linkedin|paypal)( business)? )?code\s*(is|est)?\s*:?\s*[A-Z]{0,3}-?\d{3}/i
const PLATFORM_CODE = /\b(G|FB|WA|IG)-\d{4,8}\b/

/**
 * Message envoyé par une machine, pas par un prospect : code de sécurité (Facebook, Google, WhatsApp, banque…),
 * notification « ne répondez pas à ce message ». Volontairement strict : un client qui parle de son « code promo » ou d'un
 * « code postal » n'est jamais concerné (il faut un vrai code chiffré ET un mot de sécurité, ou une mention « ne pas répondre »).
 */
export function isAutomatedMessage(text: string) {
  const t = stripVoice(text).trim()
  if (!t || isVoice(text)) return false // une machine n'envoie pas de vocal
  if (NO_REPLY.test(t)) return true
  if (PLATFORM_CODE.test(t)) return true
  // Un code de 4 à 8 chiffres (pas un montant décimal « 1.500 ») ou en deux blocs « 482-913 ».
  const hasCode = /(?<!\d[.,]?)\d{4,8}(?![.,]?\d)|\b\d{3}[ -]\d{3}\b/.test(t)
  if (!hasCode) return false
  return CODE_WORDS.test(t) || SHARE_WARNING.test(t) || IS_YOUR_CODE.test(t)
}

export const AUTOMATED_NOTE =
  "🤖 Message automatique (code de sécurité ou notification d'une plateforme) : ce n'est pas un prospect, l'Agent ne répond pas et aucune fiche contact n'est créée."

// ---------- Niveaux 1 à 4 ----------

export const UNDERSTANDING_LEVELS = ["clair", "mot_douteux", "incomprehensible"] as const
export type UnderstandingLevel = (typeof UNDERSTANDING_LEVELS)[number]
export type Understanding = { level: UnderstandingLevel; doubt: string; question: string }

export const CLEAR: Understanding = { level: "clair", doubt: "", question: "" }

/** Lit le champ « understanding » renvoyé par le modèle ; tout ce qui est absent ou mal formé vaut « clair » (comportement d'avant). */
export function parseUnderstanding(raw: unknown): Understanding {
  if (!raw || typeof raw !== "object") return CLEAR
  const r = raw as Record<string, unknown>
  const level = (UNDERSTANDING_LEVELS as readonly string[]).includes(String(r.level)) ? (r.level as UnderstandingLevel) : "clair"
  return { level, doubt: String(r.doubt ?? "").trim().slice(0, 80), question: String(r.question ?? "").trim() }
}

/** Champ à ajouter aux formats de réponse du modèle (client et propriétaire). */
export const UNDERSTANDING_SCHEMA = {
  type: "object",
  description:
    "À remplir AVANT tout le reste. As-tu VRAIMENT compris le dernier message, pour CETTE entreprise ? « clair » : le sens est clair et a un rapport avec l'entreprise ou la conversation (un petit défaut d'orthographe ne compte pas). « mot_douteux » : un mot ou un passage n'a pas de sens ici (ex. « 2V » chez une agence de marketing, alors qu'un devis est en cours : c'est sans doute « devis » mal transcrit) — doubt = ce mot ou ce passage, recopié tel quel ; question = UNE question courte, dans la langue et l'alphabet du message, qui demande ce qu'il veut dire en proposant la piste la plus probable tirée du contexte (« Quand vous dites 2V, vous parlez du devis ? »). « incomprehensible » : tu ne comprends pas le message (vocal mal transcrit, phrase sans sens, sujet sans aucun rapport). Ne devine JAMAIS : dans le doute, ce n'est pas « clair ».",
  properties: {
    level: { type: "string", enum: [...UNDERSTANDING_LEVELS] },
    doubt: { type: "string" },
    question: { type: "string" },
  },
  required: ["level", "doubt", "question"],
  additionalProperties: false,
} as const

/** Consigne commune (client et propriétaire) : ce qu'est un vocal transcrit et comment se comporter quand on n'a pas compris. */
export const UNDERSTANDING_RULES = [
  "=== QUAND TU N'AS PAS COMPRIS (règle absolue) ===",
  `- Un message qui commence par « ${VOICE_PREFIX.trim()} » est un message VOCAL transcrit automatiquement : la transcription peut contenir des mots faux (ex. « devis » entendu « 2V », un nom de client déformé). Ne prends jamais un mot bizarre au pied de la lettre.`,
  "- Avant de répondre, confronte le message à ce que fait l'entreprise et à la conversation en cours. Un mot ou un sujet qui n'a aucun rapport (une voiture, une batterie, un voyage chez une agence de marketing) n'est PAS une nouvelle demande : c'est un malentendu probable.",
  "- Tu ne réponds JAMAIS à côté et tu n'inventes jamais un contexte. Si tu n'es pas sûr d'avoir compris, dis-le et demande une précision en une question courte (dans le champ understanding quand ton format de réponse en a un).",
].join("\n")

const QUESTION_MARK = /[?؟]/

/** Une question de précision acceptable : courte, posée comme une question. */
export const clarifyQuestionOk = (q: string) => q.length >= 8 && q.length <= 300 && QUESTION_MARK.test(q)

const quoteDoubt = (doubt: string) => doubt.replace(/[«»"]/g, "").trim()

/**
 * Langue d'un message FIXE au client. « ar » = les textes arabes historiques
 * (tunisien en lettres arabes, comportement d'avant) ; « arstd » = arabe clair
 * pour un client détecté en arabe standard. Sans langue résolue fournie,
 * repli historique : arabe si le texte contient des lettres arabes, sinon français.
 */
export type FixedClientLanguage = "fr" | "en" | "ar" | "tnlatn" | "arstd"
export const fixedClientLanguage = (language: DetectedLanguage | undefined, arabicText: boolean): FixedClientLanguage => {
  switch (language) {
    case "en":
      return "en"
    case "tn-latn":
      return "tnlatn"
    case "tn-arab":
      return "ar"
    case "ar":
      return "arstd"
    case "fr":
      return "fr"
    default:
      return arabicText ? "ar" : "fr"
  }
}

/** Messages fixes envoyés AU CLIENT (vouvoiement). */
export const CLIENT_TEXTS = {
  repeatVoice: {
    fr: "Désolé, je n'ai pas bien entendu le message. Pouvez-vous le répéter ou me l'écrire ?",
    ar: "سامحني، ما سمعتش مليح الميساج تنجم تعاودو ولا تكتبهولي؟",
    en: "Sorry, I did not hear the message properly. Could you repeat it or write it instead?",
    tnlatn: "Samahni, ma sma3tech el message mlih. Tnajjem ta3awdou wala tektbou ?",
    arstd: "عذرًا، لم أسمع الرسالة جيدًا. هل يمكنك إعادة إرسالها أو كتابتها؟",
  },
  repeatText: {
    fr: "Désolé, je n'ai pas bien compris ce que vous voulez dire ?",
    ar: "سامحني، ما فهمتش مليح شنوّة تقصد؟",
    en: "Sorry, I did not quite understand what you mean. Could you say it in another way?",
    tnlatn: "Samahni, ma fhemtech mlih chnoua ta9sed. Tnajjem ta9oulha b tari9a okhra ?",
    arstd: "عذرًا، لم أفهم تمامًا ما تقصده. هل يمكنك إعادة الصياغة؟",
  },
  doubt: {
    fr: (w: string) => `Pour être sûr de bien vous comprendre : que voulez-vous dire par « ${w} » ?`,
    ar: (w: string) => `باش نفهمك مليح: شنوّة تقصد بـ« ${w} »؟`,
    en: (w: string) => `Just to make sure I understand you correctly: what do you mean by "${w}"?`,
    tnlatn: (w: string) => `Bech nefhemek mlih : chnoua ta9sed b « ${w} » ?`,
    arstd: (w: string) => `لأفهمك جيدًا: ماذا تقصد بـ«${w}»؟`,
  },
  handoff: {
    fr: "Je transmets votre message à un membre de l'équipe, qui revient vers vous au plus vite.",
    ar: "باش نبعث الميساج متاعك لواحد من الفريق، ويرجعلك في أقرب وقت",
    en: "I will pass your message to a member of the team, who will get back to you as soon as possible.",
    tnlatn: "Bech nab3ath message mte3ek le membre mel equipe, w yerja3lek fi a9reb wa9t.",
    arstd: "سأمرّر رسالتك إلى أحد أعضاء الفريق، وسيعود إليك في أقرب وقت.",
  },
} as const

/** Messages fixes envoyés AU PROPRIÉTAIRE sur son WhatsApp (tutoiement). Commencent par 🤔 : sert aussi à reconnaître une demande de précision. */
export const OWNER_CLARIFY_MARK = "🤔"
export const OWNER_TEXTS = {
  repeatVoice: { fr: `${OWNER_CLARIFY_MARK} Je n'ai pas bien compris ton vocal. Tu peux le répéter ou me l'écrire ?`, ar: `${OWNER_CLARIFY_MARK} ما فهمتش مليح الفوكال متاعك. تنجم تعاودو ولا تكتبهولي؟` },
  repeatText: { fr: `${OWNER_CLARIFY_MARK} Je n'ai pas bien compris. Tu peux reformuler ?`, ar: `${OWNER_CLARIFY_MARK} ما فهمتش مليح. تنجم تعاود تقولها بطريقة أخرى؟` },
  doubt: {
    fr: (w: string) => `${OWNER_CLARIFY_MARK} Quand tu dis « ${w} », tu veux dire quoi exactement ?`,
    ar: (w: string) => `${OWNER_CLARIFY_MARK} كي تقول « ${w} »، شنوّة تقصد بالضبط؟`,
  },
  stillLost: {
    fr: `${OWNER_CLARIFY_MARK} Je n'arrive toujours pas à te comprendre. Écris-moi ta demande en une phrase, par exemple « envoie le devis à [client] » ou « où en est [client] ? ».`,
    ar: `${OWNER_CLARIFY_MARK} مازلت ما فهمتكش. اكتبلي شنوّة تحب في جملة وحدة، مثلاً « ابعث الدوفي لـ[الكليان] ».`,
  },
} as const

export type Decision = { action: "answer" } | { action: "clarify"; reply: string; why: string } | { action: "handoff"; reply: string; why: string }

/**
 * Décision du LOGICIEL à partir de ce que le modèle déclare avoir compris.
 * previousWasClarification : l'Agent avait déjà demandé une précision au tour précédent (→ niveau 4).
 * Le propriétaire n'a personne à qui passer la main : au niveau 4 il reçoit un message qui lui montre comment formuler sa demande.
 */
export function decideUnderstanding(i: {
  u: Understanding
  previousWasClarification: boolean
  voice: boolean
  arabic: boolean
  audience: "client" | "owner"
  /** Langue résolue du client (dernier message clair, sinon historique) : les messages fixes la suivent. Absente : repli historique fr/ar. */
  language?: DetectedLanguage
}): Decision {
  if (i.u.level === "clair") return { action: "answer" }
  // Le propriétaire garde ses textes fr/ar ; le client reçoit la langue résolue
  // (anglais et arabizi compris — jamais le français par défaut faute de mieux).
  const ownerLang: "fr" | "ar" = i.arabic ? "ar" : "fr"
  const lang = fixedClientLanguage(i.language, i.arabic)
  const why = i.u.level === "mot_douteux" && i.u.doubt ? `mot ou passage douteux « ${quoteDoubt(i.u.doubt)} »` : i.voice ? "vocal incompréhensible" : "message incompréhensible"
  if (i.previousWasClarification) {
    if (i.audience === "owner") return { action: "clarify", reply: OWNER_TEXTS.stillLost[ownerLang], why: `toujours pas compris (${why})` }
    return { action: "handoff", reply: CLIENT_TEXTS.handoff[lang], why: `toujours pas compris après une demande de précision (${why})` }
  }
  if (i.u.level === "mot_douteux") {
    const q = i.u.question.replace(/^🤔\s*/, "").trim()
    if (clarifyQuestionOk(q)) return { action: "clarify", reply: i.audience === "owner" ? `${OWNER_CLARIFY_MARK} ${q}` : q, why }
    const w = quoteDoubt(i.u.doubt)
    if (w) return { action: "clarify", reply: i.audience === "owner" ? OWNER_TEXTS.doubt[ownerLang](w) : CLIENT_TEXTS.doubt[lang](w), why }
  }
  return {
    action: "clarify",
    reply: i.audience === "owner" ? (i.voice ? OWNER_TEXTS.repeatVoice[ownerLang] : OWNER_TEXTS.repeatText[ownerLang]) : i.voice ? CLIENT_TEXTS.repeatVoice[lang] : CLIENT_TEXTS.repeatText[lang],
    why,
  }
}

/** Note interne laissée dans la conversation quand l'Agent demande une précision au client (sert aussi à reconnaître le tour suivant). */
export const CLARIFY_NOTE_PREFIX = "❓ L'Agent n'a pas compris"
export const clarifyNote = (why: string) => `${CLARIFY_NOTE_PREFIX} (${why}) : il demande une précision au client au lieu de deviner.`

// ---------- Question 3 : le sujet a-t-il un lien avec ce que vend l'entreprise ? Où est la preuve ? ----------
//
// L'Agent ne juge pas « à l'impression » : il RECOPIE la ligne de sa mémoire (offre, FAQ, document, dossier, conversation)
// qui relie le message à l'entreprise, et le CODE vérifie que cette ligne existe vraiment. Pas de preuve → il ne répond pas
// sur ce sujet comme s'il le connaissait : « je vérifie » et question au propriétaire.
// Dans le doute, le client est servi (« general ») : rater un vrai acheteur coûte plus cher que répondre à un curieux.

export const TOPIC_CATEGORIES = ["general", "perimetre", "lie_au_metier", "produit_non_vendu", "non_commercial"] as const
export type TopicCategory = (typeof TOPIC_CATEGORIES)[number]
export const NON_COMMERCIAL_KINDS = ["candidature", "fournisseur", "erreur_numero", "personnel", "spam"] as const
export type NonCommercialKind = (typeof NON_COMMERCIAL_KINDS)[number]
export type Topic = { category: TopicCategory; kind: NonCommercialKind | ""; evidence: string; subject: string }

export const GENERAL_TOPIC: Topic = { category: "general", kind: "", evidence: "", subject: "" }

export const TOPIC_SCHEMA = {
  type: "object",
  description: [
    "À remplir juste après understanding. Le sujet du dernier message a-t-il un lien avec ce que vend CETTE entreprise (sa fiche, ses offres, sa FAQ, ses documents, la conversation en cours) ?",
    "« general » : salutation, question générale sur l'entreprise (qui, où, horaires, « infos svp »), simple suite de conversation, ou DOUTE.",
    "« perimetre » : le sujet est couvert par la mémoire de l'entreprise — evidence = la phrase EXACTE recopiée mot pour mot de la fiche, d'une offre, de la FAQ, d'un document, du dossier ou de la conversation, qui le prouve (jamais une phrase inventée ou reformulée).",
    "« lie_au_metier » : c'est bien le métier de l'entreprise, mais rien dans sa mémoire ne dit si elle le fait (ex. « vous faites les visas ? » à une agence de voyage dont la fiche n'en parle pas).",
    "« produit_non_vendu » : un acheteur demande un produit ou un service SANS aucun rapport avec ce que vend l'entreprise (ex. des tapis à une parfumerie) — subject = ce produit, en 1 à 4 mots.",
    "« non_commercial » : SEULEMENT si c'est évident que ce n'est pas un client pour CETTE entreprise — kind = candidature (cherche un emploi ; mais pour une agence de recrutement c'est un client, donc PAS non_commercial), fournisseur (veut vendre quelque chose à l'entreprise), erreur_numero (parle d'un autre commerce, s'est trompé de numéro), personnel (message privé d'un proche : café, famille), spam (arnaque, lien douteux, chaîne). Sinon kind vide.",
  ].join(" "),
  properties: {
    category: { type: "string", enum: [...TOPIC_CATEGORIES] },
    kind: { type: "string", enum: ["", ...NON_COMMERCIAL_KINDS] },
    evidence: { type: "string" },
    subject: { type: "string" },
  },
  required: ["category", "kind", "evidence", "subject"],
  additionalProperties: false,
} as const

/** Lit le champ « topic » ; absent ou mal formé → « general » (comportement d'avant, jamais de blocage). */
export function parseTopic(raw: unknown): Topic {
  if (!raw || typeof raw !== "object") return GENERAL_TOPIC
  const r = raw as Record<string, unknown>
  const category = (TOPIC_CATEGORIES as readonly string[]).includes(String(r.category)) ? (r.category as TopicCategory) : "general"
  const kind = (NON_COMMERCIAL_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as NonCommercialKind) : ""
  // Non commercial sans type précis : on ne se tait pas sur une impression vague.
  if (category === "non_commercial" && !kind) return GENERAL_TOPIC
  return { category, kind, evidence: String(r.evidence ?? "").trim().slice(0, 400), subject: String(r.subject ?? "").trim().slice(0, 60) }
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

/**
 * La preuve citée par l'Agent existe-t-elle vraiment dans la mémoire de l'entreprise ?
 * Recopie exacte (sans tenir compte des accents ni de la ponctuation), ou au moins 80 % de ses mots significatifs présents.
 */
export function evidenceFound(evidence: string, knowledge: string) {
  const e = normalize(evidence)
  if (e.length < 4) return false
  const k = normalize(knowledge)
  if (k.includes(e)) return true
  const words = e.split(" ").filter((w) => w.length >= 4)
  if (words.length < 2) return false
  const known = new Set(k.split(" "))
  return words.filter((w) => known.has(w)).length / words.length >= 0.8
}

/** « Je cherche du travail », « vous recrutez ? », « mon CV », en français, en tunisien ou en arabe. */
export const isJobSeeking = (text: string) =>
  /\b(?:je\s+)?(?:cherche|recherche)\s+(?:du\s+|un\s+|une\s+)?(?:travail|emploi|boulot|job)\b|\b(?:vous\s+)?recrutez(?:-vous)?\s*\?|\brecrutement\s+en\s+cours\b|\b(?:mon|ma)\s+(?:cv|c\.v|candidature)\b|\bcandidature\s+spontan|\bpostuler\b|\boffre\s+d['’]emploi\b|\b(?:nlawej|nlawwej|n9alleb|nfarrej)\s+3?a?la?\s+(?:5edma|khedma|kheddma)\b|نلوّج\s+على\s+خدمة|نحب\s+نخدم\s+عندكم|تطلبو\s+في\s+(?:خدامة|عمال)/i.test(text)

/** Le secteur de l'entreprise est-il le recrutement (là, quelqu'un qui cherche du travail est un client) ? */
export const isRecruitmentBusiness = (text: string) => /recrut|int[ée]rim|placement de personnel|ressources humaines|cabinet rh|chasseur de t[êe]tes/i.test(text)

/** Message d'attente quand le sujet est lié au métier mais absent de la mémoire (une question part au propriétaire). */
export const CHECK_TEXTS = {
  fr: "Je vérifie ce point et je reviens vers vous très vite.",
  ar: "نثبّت ونرجعلك في أقرب وقت.",
  en: "Let me check that point and I will get back to you very soon.",
  tnlatn: "Nthabbet mel point hedha w nraj3oullek fi a9reb wa9t.",
  arstd: "سأتحقق من هذه النقطة وأعود إليك في أقرب وقت.",
} as const

/** Réponse polie à un acheteur qui demande ce que l'entreprise ne vend pas ; `activity` = ses offres (ou son secteur), tirées de la fiche. */
export const NOT_SOLD_TEXTS = {
  fr: (subject: string, org: string, activity: string) => `Désolé, nous ne proposons pas ${subject ? `« ${subject} »` : "cela"}.${activity ? ` Chez ${org}, nous proposons : ${activity}.` : ""}`,
  ar: (subject: string, org: string, activity: string) => `سامحنا، ما نوفّروش ${subject ? `« ${subject} »` : "هالحاجة"}.${activity ? ` في ${org} نوفّرو: ${activity}.` : ""}`,
  en: (subject: string, org: string, activity: string) => `Sorry, we do not offer ${subject ? `"${subject}"` : "that"}.${activity ? ` At ${org}, we offer: ${activity}.` : ""}`,
  tnlatn: (subject: string, org: string, activity: string) => `Samahna, ma na3mlouch ${subject ? `« ${subject} »` : "el haja hedhi"}.${activity ? ` Fi ${org} na3mlou : ${activity}.` : ""}`,
  arstd: (subject: string, org: string, activity: string) => `عذرًا، نحن لا نقدّم ${subject ? `«${subject}»` : "هذا"}.${activity ? ` في ${org} نقدّم: ${activity}.` : ""}`,
} as const

/** Ce que vend l'entreprise, en une ligne : ses offres (4 au plus), sinon son secteur. */
export const activityLine = (offers: string[], sector: string | null | undefined) => offers.filter(Boolean).slice(0, 4).join(", ") || (sector ?? "").trim()

/** Note interne quand l'Agent se tait devant un message non commercial. */
export const NON_COMMERCIAL_LABELS: Record<NonCommercialKind, string> = {
  candidature: "candidature (cherche un emploi)",
  fournisseur: "démarchage d'un fournisseur",
  erreur_numero: "erreur de numéro probable (parle d'un autre commerce)",
  personnel: "message personnel",
  spam: "spam ou arnaque probable",
}
export const NON_COMMERCIAL_NOTE_PREFIX = "🚫 Message non commercial"
export const nonCommercialNote = (kind: NonCommercialKind) =>
  `${NON_COMMERCIAL_NOTE_PREFIX} : ${NON_COMMERCIAL_LABELS[kind]}. L'Agent ne répond pas. Si c'est un client, répondez-lui ici ou cliquez « Relancer l'Agent ici ».`

export type TopicDecision =
  | { action: "answer" }
  | { action: "check_owner"; reply: string; question: string }
  | { action: "not_sold"; reply: string }
  | { action: "silent"; note: string }

/** Sujet méta/technique inventé par un modèle local (« prochain_msg », « commande client », « Demande initiale : … ») : jamais un vrai produit. */
export const isMetaNotSoldSubject = (subject: string) => {
  const s = subject.trim()
  if (!s) return false
  if (/[_:]/.test(s)) return true
  if (s.split(/\s+/).length > 5) return true
  return /\b(demande|client|commande|livraison|colis|message|msg|prochain|initiale?|info|informations?|prix|tarifs?|devis|offres?|catalogue|catalog|besoin|validation|associ[eé]|conjoint|femme|mari|patron|refus[eé]?e?|crm|interne|question|sujet|statut|budget|reclamation)\b/i.test(
    normalize(s),
  )
}

/** Message après-vente / suivi (commande, livraison, retour, paiement, devis) : jamais « produit non vendu ». */
export const isAfterSalesMessage = (customerText: string) =>
  /\b(commande|command[eé]|livraison|livr[eé]|colis|suivi|remboursement|rembourser|retour|[eé]change|retard|facture|devis|paiement|re[cç]u)\b/i.test(normalize(customerText))

/** Question liée au métier du voyage/tourisme mais souvent hors fiche (visa, passeport, assurance voyage) → vérifier auprès du propriétaire plutôt que refuser. */
const isTravelAdjacentQuestion = (customerText: string, activity: string) =>
  /\b(voyage|sejour|circuit|hotel|billet|tourisme|omra)\b/i.test(normalize(activity)) && /\b(visas?|passeports?| formalites?|invitation|consulat|ambassade)\b/i.test(normalize(customerText))

/** Le message du client parle manifestement d'une offre ou d'un synonyme direct de l'activité de l'entreprise. */
export function customerMatchesActivity(customerText: string, activity: string): boolean {
  const c = normalize(customerText)
  const a = normalize(activity)
  if (!c || !a) return false
  // Synonymes réseaux sociaux ↔ Facebook / Instagram / TikTok / LinkedIn / Community management
  if (/\b(reseaux sociaux|social media|meta ads|community)\b/.test(a) && /\b(facebook|instagram|tiktok|linkedin|reseaux|page fb|pubs?|publicite|sponsoring)\b/.test(c)) return true
  const stop = new Set(["avec", "pour", "dans", "sans", "plus", "moins", "chez", "votre", "notre", "vous", "nous", "jours", "mois", "annee", "individuelle", "mesure"])
  const actWords = new Set(a.split(" ").filter((w) => w.length >= 4 && !stop.has(w)))
  for (const w of c.split(" ")) {
    if (w.length >= 4 && !stop.has(w) && actWords.has(w)) return true
  }
  return false
}

/**
 * Décision du LOGICIEL sur le lien entre le message et l'entreprise.
 * knownClient : client existant (statut actif, opportunité, devis ou facture) → jamais de silence, jamais « pas pour nous ».
 * modelDeferred : l'Agent a déjà choisi de demander au propriétaire ou de passer la main → on respecte son choix.
 */
export function decideTopic(i: {
  topic: Topic
  evidenceOk: boolean
  knownClient: boolean
  modelDeferred: boolean
  arabic: boolean
  /** Langue résolue du client : les réponses fixes (« je vérifie », « nous ne proposons pas ») la suivent. Absente : repli historique fr/ar. */
  language?: DetectedLanguage
  customerText: string
  org: string
  activity: string
  subjectInFiche?: boolean
  recruitment?: boolean
  ongoingConversation?: boolean
}): TopicDecision {
  const lang = fixedClientLanguage(i.language, i.arabic)
  const t = i.topic
  if (i.knownClient && (t.category === "non_commercial" || t.category === "produit_non_vendu")) return { action: "answer" }
  // Une candidature se reconnaît aussi par le CODE, quel que soit le classement du modèle (vu au banc local : « nous ne proposons pas
  // « Recherche de travail » »). Jamais pour une agence de recrutement (ce sont ses clients) ni pour un client existant.
  if (!i.knownClient && !i.recruitment && isJobSeeking(i.customerText)) return { action: "silent", note: nonCommercialNote("candidature") }
  // Le modèle dit « produit non vendu » alors que ce produit figure dans la fiche, ou que la conversation est déjà engagée,
  // ou qu'il s'agit de SAV / d'un sujet méta inventé par un modèle local (« prochain_msg », « commande client »…) : l'Agent répond en commercial.
  if (t.category === "produit_non_vendu") {
    if (/^(?:prospect|client|contact|lead)(?: (?:non )?qualifi[eé])?$/iu.test(t.subject.trim())) {
      return { action: "check_owner", reply: CHECK_TEXTS[lang], question: "Je ne peux pas identifier le produit demandé. Peux-tu vérifier ce message ? « " + i.customerText.slice(0, 240) + " »" }
    }
    if (i.subjectInFiche || i.ongoingConversation || isAfterSalesMessage(i.customerText) || isMetaNotSoldSubject(t.subject)) return { action: "answer" }
    if (!i.modelDeferred && isTravelAdjacentQuestion(i.customerText, i.activity)) {
      return {
        action: "check_owner",
        reply: CHECK_TEXTS[lang],
        question: `Un client demande : « ${i.customerText.replace(/\s+/g, " ").slice(0, 240)} ». Ce point n'est pas précisé dans la fiche : que dois-je lui répondre ?`,
      }
    }
    if (customerMatchesActivity(i.customerText, i.activity)) return { action: "answer" }
    // Ne jamais renvoyer au prospect un titre de conversation ou une étiquette CRM comme nom de produit.
    const subject = normalize(t.subject)
    if (subject.length < 2 || !normalize(i.customerText).includes(subject)) {
      return { action: "check_owner", reply: CHECK_TEXTS[lang], question: "L’offre demandée reste à préciser. Peux-tu vérifier ce message ? « " + i.customerText.slice(0, 240) + " »" }
    }
  }
  if (t.category === "non_commercial" && t.kind === "erreur_numero" && /(?:العرض متاعكم|عروضكم|خدماتكم|تنجموا تعاونو|tnajmou t3awnouni|offre mte3kom|vos (?:offres|tarifs|services)|votre (?:offre|tarif)|your (?:offer|services|pricing))/iu.test(i.customerText)) {
    return { action: "check_owner", reply: CHECK_TEXTS[lang], question: "Ce message semble concerner vos services. Comment y répondre ? « " + i.customerText.slice(0, 240) + " »" }
  }
  if (t.category === "non_commercial" && t.kind) return { action: "silent", note: nonCommercialNote(t.kind) }
  if (t.category === "produit_non_vendu") return { action: "not_sold", reply: NOT_SOLD_TEXTS[lang](t.subject, i.org, i.activity) }
  const unproven = t.category === "lie_au_metier" || (t.category === "perimetre" && !i.evidenceOk)
  if (unproven && !i.modelDeferred) {
    const why = t.category === "perimetre" ? "le lien cité est introuvable dans la fiche" : "ce n'est pas écrit dans la fiche de l'entreprise"
    return { action: "check_owner", reply: CHECK_TEXTS[lang], question: `Un client demande : « ${i.customerText.replace(/\s+/g, " ").slice(0, 240)} ». Je ne lui réponds pas sans être sûr (${why}). Que dois-je lui répondre ?` }
  }
  return { action: "answer" }
}
