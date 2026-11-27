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

/** Messages fixes envoyés AU CLIENT (vouvoiement). */
export const CLIENT_TEXTS = {
  repeatVoice: {
    fr: "Désolé, je n'ai pas bien entendu votre message vocal. Pouvez-vous le répéter ou me l'écrire ?",
    ar: "سامحني، ما سمعتش مليح الميساج الصوتي متاعك. تنجم تعاودو ولا تكتبهولي؟",
  },
  repeatText: {
    fr: "Désolé, je n'ai pas bien compris votre message. Pouvez-vous me l'expliquer autrement ?",
    ar: "سامحني، ما فهمتش مليح شنوّة تقصد. تنجم تفسّرلي بطريقة أخرى؟",
  },
  doubt: {
    fr: (w: string) => `Pour être sûr de bien vous comprendre : que voulez-vous dire par « ${w} » ?`,
    ar: (w: string) => `باش نفهمك مليح: شنوّة تقصد بـ« ${w} »؟`,
  },
  handoff: {
    fr: "Je préfère ne pas vous répondre à côté : je transmets votre message à un conseiller, qui revient vers vous très vite.",
    ar: "ما نحبش نجاوبك غالط: باش نبعث الميساج متاعك لواحد من الفريق، ويرجعلك في أقرب وقت.",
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
export function decideUnderstanding(i: { u: Understanding; previousWasClarification: boolean; voice: boolean; arabic: boolean; audience: "client" | "owner" }): Decision {
  if (i.u.level === "clair") return { action: "answer" }
  const lang = i.arabic ? "ar" : "fr"
  const T = i.audience === "client" ? CLIENT_TEXTS : OWNER_TEXTS
  const why = i.u.level === "mot_douteux" && i.u.doubt ? `mot ou passage douteux « ${quoteDoubt(i.u.doubt)} »` : i.voice ? "vocal incompréhensible" : "message incompréhensible"
  if (i.previousWasClarification) {
    if (i.audience === "owner") return { action: "clarify", reply: OWNER_TEXTS.stillLost[lang], why: `toujours pas compris (${why})` }
    return { action: "handoff", reply: CLIENT_TEXTS.handoff[lang], why: `toujours pas compris après une demande de précision (${why})` }
  }
  if (i.u.level === "mot_douteux") {
    const q = i.u.question.replace(/^🤔\s*/, "").trim()
    if (clarifyQuestionOk(q)) return { action: "clarify", reply: i.audience === "owner" ? `${OWNER_CLARIFY_MARK} ${q}` : q, why }
    const w = quoteDoubt(i.u.doubt)
    if (w) return { action: "clarify", reply: T.doubt[lang](w), why }
  }
  return { action: "clarify", reply: i.voice ? T.repeatVoice[lang] : T.repeatText[lang], why }
}

/** Note interne laissée dans la conversation quand l'Agent demande une précision au client (sert aussi à reconnaître le tour suivant). */
export const CLARIFY_NOTE_PREFIX = "❓ L'Agent n'a pas compris"
export const clarifyNote = (why: string) => `${CLARIFY_NOTE_PREFIX} (${why}) : il demande une précision au client au lieu de deviner.`
