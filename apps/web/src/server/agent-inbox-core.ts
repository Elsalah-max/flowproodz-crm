import { readReplyEnvelope, RESPONSE_GUIDE } from "./reply-envelope"
import { simplePriceAnswer } from "./owner-price-core"
import { and, desc, eq, gt, lt, notInArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, agentAction, agentOwnerQuestion, agentProfile, agentSettings, contact, contactNote, conversation, deal, invoice, member, message, organization, quote, user } from "@/db/schema"
import { DETECTED_LANGUAGE_LABELS, MODEL_FAST, MODEL_SMART, isDialectMessage, resolveConversationLanguage, shouldStaySilent } from "@/lib/agent-config"
import type { DetectedLanguage } from "@/lib/agent-config"
import { detectDeterministicIntent, deterministicReply } from "@/lib/agent-intent"
import { selectVerifiedInfo } from "@/lib/verified-info"
import { AgentUnavailable, agentQuota, businessContext, callModel, isAgentConfigured } from "./agent-llm"
import type { ChatMessage } from "./agent-llm"
import { sendConversationEmail } from "./inbox-mail"
import { sendSocialText, sendWhatsAppText, sendWhatsAppTyping, socialConnection, whatsappConnection } from "./meta-messaging"
import { newId } from "./util"
import { questionRef } from "./owner-answer"
import { instructions } from "./agent-inbox-instructions"
import { checkReply, normalizeForClient, stripRepeatedIntro } from "./reply-guard"
import { factsBlock } from "./contact-facts"
import { OPT_OUT_PREFIX } from "./contact-facts-core"
import { catalogOf } from "./media-library"
import { formatCatalog, pickMedia } from "./media-library-core"
import { sendMediaReply } from "./media-send"
import { clientRefusal, detectOutOfRole } from "@/lib/role-scope"
import { BRIEF_SCHEMA, applyBriefUpdate, conversationContextBlock, emptyBrief as emptyBriefValue, extractAmountFacts, formatBrief, mergeCodeFacts } from "./contact-brief-core"
import type { Brief } from "./contact-brief-core"
import { loadBrief, saveBrief } from "./contact-brief"
import { availabilityBlock, prepareAppointment } from "./agent-appointments"
import type { AppointmentRequest } from "./agent-appointments"
import { prepareGridQuote } from "./grid-quote"
import type { QuoteRequest } from "./grid-quote"
import { dossierForInbox } from "./contact-file"
import { handoffTaskValues, identityNote, inboxUserMessage, isFirstReply } from "./contact-file-format"
import { AUTOMATED_NOTE, CLARIFY_NOTE_PREFIX, CLEAR, GENERAL_TOPIC, TOPIC_SCHEMA, UNDERSTANDING_SCHEMA, activityLine, clarifyNote, decideTopic, decideUnderstanding, evidenceFound, hasArabic, isAutomatedMessage, isRecruitmentBusiness, isUnheardVoice, isVoice, parseTopic, parseUnderstanding, stripVoice } from "@/lib/understanding"
import type { Topic, Understanding } from "@/lib/understanding"

// Logique serveur de l'Agent dans l'Inbox (aucune fonction appelée par le navigateur ici).
// L'Agent lit le message du client et, selon le réglage choisi,
// prépare une réponse à valider, l'envoie seul (mode automatique, e-mail), ou passe la main à un humain.

export const REPLY_SCHEMA = {
  type: "object",
  properties: {
    // Protocole de compréhension (lib/understanding.ts) : déclaré AVANT tout le reste ; si ce n'est pas « clair », le logiciel pose la question lui-même.
    understanding: UNDERSTANDING_SCHEMA,
    // Le sujet a-t-il un lien avec ce que vend l'entreprise ? Avec la PREUVE recopiée de sa mémoire, vérifiée par le logiciel.
    topic: TOPIC_SCHEMA,
    // Écrite EN PREMIER : l'Agent réfléchit avant de répondre. Jamais envoyée au client.
    analysis: {
      type: "string",
      description:
        "Ta réflexion interne, en 2 à 4 phrases courtes, jamais montrée au client : (1) la relation (nouveau contact, discussion en cours, ou client qui REVIENT après un silence : depuis quand, d'après les faits datés et le dossier) ; (2) ce que le client veut vraiment ; (3) ce qui manque ou ce qui bloque ; (4) la meilleure prochaine action. N'invente jamais un fait du passé : appuie-toi seulement sur les faits datés, le dossier et la conversation.",
    },
    reply: { type: "string", description: "Réponse à envoyer au client. Si handoff est true : un court message poli disant que tu transmets sa demande à ton responsable qui reviendra vers lui (vide seulement pour une insulte ou une menace). Si ask_owner n'est pas vide, c'est le message d'attente envoyé en attendant la décision du propriétaire." },
    handoff: { type: "boolean", description: "true si un humain doit reprendre entièrement la conversation" },
    reason: { type: "string", description: "Pourquoi passer la main (vide sinon)" },
    ask_owner: {
      type: "string",
      description:
        "Non vide si le client demande quelque chose qui nécessite une décision rapide et précise du propriétaire (remise, prix spécial, exception) qu'il peut trancher en une ligne sur WhatsApp : écris ici la question exacte à lui poser, avec le contexte utile. Dans ce cas handoff reste false, et reply doit contenir un message d'attente honnête pour le client (ex. « je vérifie et je reviens vers vous très vite »).",
    },
    note: {
      type: "string",
      description:
        "Une ligne courte à ajouter au dossier du contact, qui résume ce que le client vient de dire d'utile pour comprendre qui il est ou où en est la discussion (secteur, besoin, budget évoqué, objection, signal d'achat, mais aussi toute information concrète sur sa situation même si elle n'est pas un signal de vente direct). Laisse vide si le message ne contient rien de concret : simple salutation, remerciement, réponse déjà entièrement notée, ou simple question générale qui ne dit rien de nouveau sur lui (« prix ? », « vous êtes qui ? », « vous livrez ? »). Une note n'est jamais un résumé de ce que le client vient de demander. Ne répète jamais une info déjà notée ou déjà dans la fiche entreprise — résume, ne recopie pas le message mot à mot.",
    },
    important: {
      type: "boolean",
      description:
        "true UNIQUEMENT pour un signal fort que le propriétaire doit connaître tout de suite : le client est prêt à acheter ou à démarrer, demande un devis ou un rendez-vous, donne un budget ou un délai précis, une urgence, ou une grosse commande. false pour tout le reste : salutation, simple question de prix ou d'information, présentation, objection légère, discussion en cours. En cas de doute : false.",
    },
    media: {
      type: "array",
      items: { type: "string" },
      description:
        "Codes des fiches de la <bibliotheque> dont tu envoies les photos et les documents avec ta réponse (ex. [\"B1\"]), 3 au plus. [] si le client n'en demande pas ou si tu n'as rien à envoyer. N'écris JAMAIS un code qui n'est pas dans <bibliotheque>.",
    },
    opt_out: {
      type: "boolean",
      description:
        "true UNIQUEMENT si le client dit clairement qu'il ne veut plus être contacté ou qu'il n'est plus intéressé (« j'ai plus besoin », « pas intéressé », « arrêtez de m'écrire », « j'ai déjà acheté ailleurs »). Dans ce cas : remercie poliment, ne vends rien, ne pose aucune question de vente, n'insiste pas. false pour une simple hésitation (« je dois réfléchir », « c'est cher »).",
    },
    quote_request: {
      type: "object",
      description:
        "Uniquement si une offre de la fiche a une GRILLE DE PRIX et que le client veut un devis : le nom exact de l'offre, ses réponses aux questions de la grille (par clé) et ready = true SEULEMENT quand tu as TOUTES les réponses. Sinon offer = \"\", answers = [] et ready = false. Tu n'écris JAMAIS un prix ni un total : le logiciel calcule.",
      properties: {
        offer: { type: "string" },
        ready: { type: "boolean" },
        answers: { type: "array", items: { type: "object", properties: { key: { type: "string" }, value: { type: "string" } }, required: ["key", "value"], additionalProperties: false } },
      },
      required: ["offer", "ready", "answers"],
      additionalProperties: false,
    },
    appointment_request: {
      type: "object",
      description:
        "Uniquement quand le client a CHOISI un créneau de la liste <creneaux_disponibles> ET un mode : slot = l'identifiant exact du créneau, mode = visio, telephone ou sur_place, ready = true. Sinon slot = \"\", mode = \"\" et ready = false. Tu ne confirmes jamais un rendez-vous toi-même.",
      properties: { slot: { type: "string" }, mode: { type: "string" }, ready: { type: "boolean" } },
      required: ["slot", "mode", "ready"],
      additionalProperties: false,
    },
    brief: { ...BRIEF_SCHEMA, description: "Le dossier commercial de cette personne, MIS À JOUR après son dernier message et ta réponse (jamais montré au client). Repars du <dossier_commercial> fourni s'il existe : garde ce qui reste vrai, corrige ce qui a changé, ajoute ce qui est nouveau." },
  },
  required: ["understanding", "topic", "analysis", "reply", "handoff", "reason", "ask_owner", "note", "important", "media", "opt_out", "brief", "quote_request", "appointment_request"],
  additionalProperties: false,
}

type Draft = { understanding: Understanding; topic: Topic; analysis: string; reply: string; handoff: boolean; reason: string; askOwner: string; note: string; important: boolean; media: string[]; optOut: boolean; briefRaw?: unknown; quoteRequest?: unknown; appointmentRequest?: unknown }

/** Rédige la prochaine réponse de la conversation (sans rien envoyer). */
/** Question déjà posée au propriétaire, sans réponse : l'Agent continue la conversation sans jamais répondre à sa place. */
export const waitingOwnerBlock = (question: string) =>
  `\n\n=== TA QUESTION AU RESPONSABLE EST EN ATTENTE ===\nTu as déjà demandé à ton responsable : « ${question.replace(/[<>]/g, "").slice(0, 300)} ». Il n'a pas encore répondu. Tu ne réponds JAMAIS à sa place sur ce point : si le client y revient, dis-lui simplement que tu attends la confirmation de ton responsable et que tu reviens vers lui au plus tôt. Pour tout le reste, continue la conversation normalement, avec chaleur, sans silence : ne repose PAS la même question au responsable (ask_owner vide).`

export async function draftReply(
  orgId: string,
  convId: string,
  kind = "inbox",
  opts: { aliasConfirmed?: boolean; pendingOwnerQuestion?: string } = {},
): Promise<Draft & { firstReply: boolean; briefNext: Brief | null; problems: string[]; channel: string; contactId: string | null; contactEmail: string | null; contactPhone: string | null; contactSocial: { messenger: string | null; instagram: string | null }; contactName: string; lastCustomerRaw: string; evidenceOk: boolean; subjectInFiche: boolean; knownClient: boolean; recruitment: boolean; activity: string; language: DetectedLanguage }> {
  const [conv] = await db
    .select({ id: conversation.id, channel: conversation.channel, subject: conversation.subject, contactId: conversation.contactId })
    .from(conversation)
    .where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId)))
    .limit(1)
  if (!conv) throw new Error("Conversation introuvable")
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [c] = conv.contactId
    ? await db.select({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, status: contact.status, messengerId: contact.messengerId, instagramId: contact.instagramId }).from(contact).where(eq(contact.id, conv.contactId)).limit(1)
    : []
  const msgs = (await db.select({ content: message.content, fromCustomer: message.fromCustomer, byAgent: message.byAgent, delivery: message.delivery, at: message.createdAt }).from(message).where(eq(message.conversationId, conv.id)).orderBy(desc(message.createdAt)).limit(20)).reverse()
  const contactName = c ? `${c.firstName} ${c.lastName}`.trim() : "Client"
  const transcript = msgs
    .filter((m) => m.fromCustomer || m.delivery) // les notes internes ne sont pas montrées comme échange
    .map((m) => `[${m.at.toISOString().slice(0, 16).replace("T", " ")}] ${m.fromCustomer ? "CLIENT" : m.byAgent ? "AGENT" : "ÉQUIPE"} : ${m.content.slice(0, 2000)}`)
    .join("\n")
  const biz = await businessContext(orgId, org?.name ?? "")
  const st = await settingsOf(orgId)
  // « Premier message » se juge sur toute la conversation, pas sur les 20 derniers messages.
  const [agentCount] = await db.select({ n: sql<number>`count(*)::int` }).from(message).where(and(eq(message.conversationId, conv.id), eq(message.byAgent, true)))
  const firstReply = isFirstReply(agentCount?.n ?? 0)
  // Dossier CRM du contact (lecture seule). Si l'identité n'est pas certaine, aucun dossier n'est chargé et une note interne est laissée (une seule fois).
  const dossier = await dossierForInbox(orgId, conv.id, conv.contactId, { aliasConfirmed: opts.aliasConfirmed })
  if (dossier.uncertain) {
    const text = identityNote(dossier.uncertain)
    const [already] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, conv.id), eq(message.content, text))).limit(1)
    if (!already) await note(conv.id, text)
  }
  // Modèle des réponses aux clients. Message en dialecte (tunisien en lettres latines, ou lettres arabes) : le modèle le plus puissant, qui l'écrit
  // et le comprend bien mieux. AGENT_INBOX_MODEL impose un modèle (comparaisons, changement sans toucher au code) ;
  // AGENT_DIALECT_MODEL=off désactive le choix automatique.
  const lastCustomerRaw = [...msgs].reverse().find((m) => m.fromCustomer)?.content ?? ""
  // Texte réellement dit par le client (sans la marque « vocal transcrit ») : sert aux règles par mots-clés et au choix du modèle.
  const lastCustomer = stripVoice(lastCustomerRaw)
  // Langue du client, résolue par le logiciel : celle du dernier message si elle est
  // claire (bascule suivie immédiatement), sinon celle des messages précédents
  // (« ok » après une conversation en anglais reste anglais). « und » seulement si
  // aucun signal nulle part — jamais de français imposé par défaut. Cette langue
  // pilote la consigne donnée au modèle et le contrôle avant envoi ci-dessous.
  const customerHistory = msgs.filter((m) => m.fromCustomer).map((m) => stripVoice(m.content))
  const lastHistoryIdx = customerHistory.lastIndexOf(lastCustomer)
  const previousCustomerTexts = lastHistoryIdx >= 0 ? customerHistory.slice(0, lastHistoryIdx) : customerHistory
  const customerLanguage = resolveConversationLanguage(lastCustomer, previousCustomerTexts).language
  const customerLanguageLabel = customerLanguage === "und" ? "du client" : DETECTED_LANGUAGE_LABELS[customerLanguage]
  const holdText = holdTextForLanguage(customerLanguage)
  // Réponse décidée par le LOGICIEL, sans modèle.
  const fixed = (reply: string, understanding: Understanding = CLEAR) => ({
    firstReply,
    understanding,
    topic: GENERAL_TOPIC,
    evidenceOk: false,
    subjectInFiche: false,
    recruitment: false,
    knownClient: false,
    activity: "",
    analysis: "",
    reply,
    handoff: false,
    reason: "",
    askOwner: "",
    note: "",
    important: false,
    media: [],
    optOut: false,
    briefNext: null,
    problems: [],
    channel: conv.channel,
    contactId: conv.contactId,
    contactEmail: c?.email ?? null,
    contactPhone: c?.phone ?? null,
    contactSocial: { messenger: c?.messengerId ?? null, instagram: c?.instagramId ?? null },
    contactName,
    lastCustomerRaw,
    language: customerLanguage,
  })
  // Note vocale reçue mais jamais transcrite : l'Agent n'a RIEN entendu. Il ne devine pas (protocole de compréhension, niveau 3).
  if (isUnheardVoice(lastCustomerRaw)) return fixed("", { level: "incomprehensible", doubt: "", question: "" })
  // Un client demande à l'Agent de générer des images ou des vidéos : réponse FIXE (un commercial n'en génère pas), sans modèle.
  const outOfRole = detectOutOfRole(lastCustomer)
  if (outOfRole === "image" || outOfRole === "video")
    return {
      firstReply,
      understanding: CLEAR,
      topic: GENERAL_TOPIC,
      evidenceOk: false,
      subjectInFiche: false,
      recruitment: false,
      knownClient: false,
      activity: "",
      analysis: "",
      reply: clientRefusal(org?.name ?? "", customerLanguage),
      handoff: false,
      reason: "",
      askOwner: "",
      note: "",
      important: false,
      media: [],
      optOut: false,
      briefNext: null,
      problems: [],
      channel: conv.channel,
      contactId: conv.contactId,
      contactEmail: c?.email ?? null,
      contactPhone: c?.phone ?? null,
      contactSocial: { messenger: c?.messengerId ?? null, instagram: c?.instagramId ?? null },
      contactName,
      lastCustomerRaw,
      language: customerLanguage,
    }
  // Identité / salutation seule : réponse FIXE du logiciel, sans modèle. Ces cas prévisibles ne
  // doivent pas dépendre de l'humeur du modèle local (vu en production : « En quoi puis-je vous
  // aider ? » en boucle à un client qui demandait le nom de l'agent).
  const intent = detectDeterministicIntent(lastCustomer)
  if (intent) return fixed(deterministicReply(intent, customerLanguage, { agentName: st.agentName, orgName: org?.name ?? "", firstReply }))
  // Actes simples à fort risque de mauvaise interprétation. Une question isolée ne vaut ni refus, ni accord.
  if (firstReply && customerHistory.length === 1 && !opts.pendingOwnerQuestion && !biz.forbidden.length) {
    const request = lastCustomer.trim().replace(/[.!?؟]+$/u, "").trim()
    if (/^(?:هوكا|هاكا|هاذا|هاذي|هذيك|هذاكا|هي هاذي|هوكا هذيك|هاكا هو)$/u.test(request)) {
      return fixed("تنجم توضّحلي أكثر شنوة تقصد؟")
    }
    if (/^(?:تنجم |تنجملي )?(?:تأكّ?دلي|تاكّ?دلي|نحب|نحب نحجز|نحب ناخذ|فمّ?ا)? ?موعد (?:غدوة|اليوم) (?:مع|على) (?:ال)?(?:واحد[ةه]|ثنين|زوز|ثلاث[ةه]|أربع[ةه]|اربع[ةه]|خمس[ةه]|ست[ةه]|سبع[ةه]|ثماني[ةه]|تسع[ةه]|عشر[ةه]|[1-9])$/u.test(request)) {
      return fixed("تقصد الصباح ولّا بعد الظهر؟ نتثبّت من الرزنامة ونستنى موافقة المسؤول قبل ما نأكّدلك الموعد.")
    }
    if (/^(?:bonjour[, !]+)?(?:envoyez[- ]moi|je voudrais|je veux|puis-je avoir|je souhaite recevoir) (?:un|le) devis(?: tout de suite| svp| s'il vous plaît)?$/iu.test(request)) {
      return { ...fixed("Pour quelle prestation souhaitez-vous un devis ? Précisez-moi le besoin et la quantité pour que je prépare une proposition à faire valider."), note: "Demande de devis à préciser.", important: true }
    }
    if (/^(?:can i|can we|may i|is it possible to) pay (?:in|with) (?:euros?|eur|dollars?|usd|gbp)$/iu.test(request) && !/\b(?:eur|euros?|usd|dollars?|gbp)\b/i.test(biz.text)) {
      return { ...fixed("I’ll check which currencies we can accept and get back to you."), askOwner: "Devise à vérifier. Le client demande « " + request + " »." }
    }
    if (/(?:التوصيل|الليفريزون|توصيل)/u.test(request) && /(?:قدّ?اش|بكم|السوم)/u.test(request) && !/(?:livraison|delivery|توصيل|livrer|شحن)/iu.test(biz.text) && request.length < 100 && !/(?:ما نحبش|مانحبش|ما عادش|وقف|فسّخ)/u.test(request)) {
      return { ...fixed("نتثبّتلك من إمكانية التوصيل والسوم ونرجعلك."), askOwner: "Livraison à vérifier. Le client demande « " + request + " »." }
    }
  }
  const priceAnswer = firstReply && !opts.pendingOwnerQuestion && !biz.forbidden.length ? simplePriceAnswer(lastCustomer, biz.directOffers) : null
  if (priceAnswer) return fixed(priceAnswer)
  const model = process.env.AGENT_INBOX_MODEL || (process.env.AGENT_DIALECT_MODEL !== "off" && isDialectMessage(lastCustomer) ? MODEL_SMART : MODEL_FAST)
  // Faits datés (appels passés, derniers échanges, devis, refus…) : mêmes garde-fous que le dossier — jamais si l'identité du contact n'est pas certaine.
  const facts = conv.contactId && !dossier.uncertain ? await factsBlock(orgId, conv.contactId, "inbox") : ""
  // Dossier commercial vivant (ce qu'il cherche, ce qu'il a dit, ce qui a été promis…) : jamais si l'identité du contact n'est pas certaine.
  const prevBrief = conv.contactId && !dossier.uncertain ? await loadBrief(orgId, conv.contactId) : null
  const briefBlock = prevBrief ? formatBrief(prevBrief.brief, new Date(), prevBrief.updatedAt) : ""
  // Faits calculés par le logiciel (question répétée, retour après silence) : le modèle n'a pas à « se souvenir » tout seul.
  const lastExchangeAt = msgs.length >= 2 ? msgs[msgs.length - 2]!.at : null
  const contextBlock = conversationContextBlock({ lastCustomerText: lastCustomer, previousCustomerTexts, lastExchangeAt, now: new Date() })
  // Extraits de la fiche qui correspondent à CE message : le modèle répond à partir d'eux (vérification par le logiciel, pas par récitation).
  const verifiedBlock = selectVerifiedInfo(`${lastCustomer} ${prevBrief?.brief.wants ?? ""}`, biz.text)
  const userMessage: ChatMessage = { role: "user", content: inboxUserMessage({ contactName, status: c?.status ?? "inconnu", subject: conv.subject, dossier: dossier.block, transcript, facts: [verifiedBlock, facts, briefBlock, contextBlock].filter(Boolean).join("\n") }) }
  // Bibliothèque de l'entreprise (photos, plans, brochures) : seulement sur WhatsApp, où l'envoi de fichiers est géré.
  const catalogItems = conv.channel === "WhatsApp" ? await catalogOf(orgId) : []
  const catalog = formatCatalog(catalogItems)
  // Créneaux de rendez-vous libres, calculés depuis l'agenda (vide si le propriétaire n'a pas renseigné ses horaires).
  const apptBlock = await availabilityBlock(orgId).catch(() => "")
  const system = `${biz.text}\n\n${catalog ? `${catalog}\n\n` : ""}${instructions(org?.name ?? "", conv.channel, st.agentName, firstReply, !!catalog, { customerText: lastCustomer, previousCustomerTexts, language: customerLanguage })}${opts.pendingOwnerQuestion ? waitingOwnerBlock(opts.pendingOwnerQuestion) : ""}${apptBlock}`
  const generate = (extra: ChatMessage[] = []) =>
    callModel({
      orgId,
      kind,
      model,
      effort: "low",
      // Plus de marge que la réponse elle-même n'en demande : l'arabe et le darija consomment davantage de jetons
      // pour le même sens, et le raisonnement du modèle est compté dans ce budget même en effort « low ».
      // WhatsApp replies are intentionally short; a smaller JSON budget keeps
      // local Qwen below the public tunnel timeout on CPU-only machines.
      maxTokens: 1200,
      system: system + RESPONSE_GUIDE,
      format: REPLY_SCHEMA,
      messages: [userMessage, ...extra],
    })
  const parseDraft = (text: string): Draft => {
    let d: Draft
    try {
      const parsed = readReplyEnvelope(text) as Partial<Draft> & { ask_owner?: string }
      d = { understanding: parseUnderstanding((parsed as { understanding?: unknown }).understanding), topic: parseTopic((parsed as { topic?: unknown }).topic), analysis: String(parsed.analysis ?? "").trim(), reply: String(parsed.reply ?? "").trim(), handoff: !!parsed.handoff, reason: String(parsed.reason ?? "").trim(), askOwner: String(parsed.ask_owner ?? "").trim(), note: String(parsed.note ?? "").trim(), important: parsed.important === true, media: pickMedia((parsed as { media?: unknown }).media, catalogItems).codes, optOut: (parsed as { opt_out?: unknown }).opt_out === true, briefRaw: (parsed as { brief?: unknown }).brief, quoteRequest: (parsed as { quote_request?: unknown }).quote_request, appointmentRequest: (parsed as { appointment_request?: unknown }).appointment_request }
    } catch {
      d = { understanding: CLEAR, topic: GENERAL_TOPIC, analysis: "", reply: holdText, handoff: true, reason: "réponse du modèle incomplète ou illisible", askOwner: "", note: "", important: false, media: [], optOut: false }
    }
    // Une « question au propriétaire » vide de sens (« false », « null », « aucune »…) n'en est pas une (vu au banc local : « ❓ … : false »).
    if (/^(false|true|null|none|undefined|non|no|لا|لا شيء|aucune?|rien|n\/a|-)?$/i.test(d.askOwner.trim())) d = { ...d, askOwner: "" }
    if (d.askOwner && !d.reply) d = { ...d, reply: holdText }
    if (!d.handoff && !d.askOwner && !d.reply) d = { ...d, reply: holdText, handoff: true, reason: "Réponse impossible à préparer" }
    return { ...d, reply: stripRepeatedIntro(normalizeForClient(d.reply, customerText), msgs.some((m) => !m.fromCustomer && m.byAgent && m.delivery), lastCustomer) }
  }
  // Contrôle avant envoi : prix, promesses, délais, identité, alphabet. Les messages d'attente (ask_owner) et les passages de main ne sont pas concernés.
  const customerText = msgs.filter((m) => m.fromCustomer).map((m) => stripVoice(m.content)).join("\n")
  // Ce que l'Agent est en droit de citer : la fiche de l'entreprise ET ce que le CRM sait de CE contact (devis, dates, appels) — sinon un devis rappelé à un client serait pris pour un prix inventé.
  // Une question au propriétaire (ou un passage de main) n'exempte pas la réponse de tout contrôle : un délai inventé ou un mot interdit y est aussi bloqué.
  // Même un message d'attente ne contient jamais un chiffre, un prix, un délai, un témoignage ou un état de commande inventés
  // (vu au banc local : « à partir de 2000 TND » parti dans un message d'attente, alors que la fiche dit 1 500).
  const askSafe = (p: string) => /^(promesse|mot interdit|remise de|répond (?:en|dans)|chiffre absent|pourcentage non présent|prix d'une offre vendue uniquement sur devis|annonce un prix|témoignage|affirme l'état|annonce des photos|annonce l'envoi d'une facture|prétend)/.test(p)
  const fullCheck = (x: Draft) =>
    checkReply({ reply: x.reply, knowledge: `${biz.text}\n${catalog}\n${dossier.block}\n${facts}\n${briefBlock}`, clientText: customerText, mediaCount: x.media.length, quoteNumbers: biz.quoteNumbers, discountCapPct: biz.discountCap, forbiddenWords: biz.forbidden, language: customerLanguage })
  const check = (x: Draft) => (x.handoff || (x.askOwner && !opts.pendingOwnerQuestion) ? [] : fullCheck(x))
  const res = await generate()
  let d = parseDraft(res.text)
  // Message pas compris : la réponse du modèle ne sera pas utilisée (le logiciel pose la question de précision) — inutile de la contrôler ou de la réécrire.
  let problems = d.understanding.level === "clair" ? check(d) : []
  if (problems.length) {
    // Une seule réécriture : on dit à l'Agent ce qui ne va pas et on lui demande de corriger. Si c'est encore mauvais, la réponse sera retenue.
    try {
      const retry = await generate([
        { role: "assistant", content: res.text },
        { role: "user", content: `Ta réponse ne peut pas être envoyée telle quelle : ${problems.join(" ; ")}. Réécris-la en corrigeant ces points : ${problems.some((p) => /prix que le client n'a pas demandé|chiffre absent/.test(p)) ? "supprime TOUS les montants et les prix de ta réponse (le client ne les a pas demandés) et pose à la place une question sur son besoin ; " : ""}${problems.some((p) => /délai/.test(p)) ? "n'annonce AUCUN délai chiffré : dis « dès que possible » ; " : ""}${problems.some((p) => /remise/.test(p)) ? "ne parle d'aucune remise tant que le client n'en parle pas ; " : ""}${problems.some((p) => /répond (?:en|dans)/.test(p)) ? `réécris ENTIÈREMENT dans la langue du client (${customerLanguageLabel}) et dans son alphabet — jamais dans une autre langue, même si la fiche de l'entreprise est rédigée dans une autre langue ; ` : ""}n'utilise que les informations de la fiche de l'entreprise, ne promets rien qui n'y figure pas, et écris dans l'alphabet du client. Même format de réponse.` },
      ])
      const d2 = parseDraft(retry.text)
      const p2 = d2.understanding.level === "clair" ? check(d2) : []
      if (p2.length <= problems.length) {
        d = d2
        problems = p2
      }
    } catch (e) {
      if (!(e instanceof AgentUnavailable)) console.error("[agent] réécriture", e)
    }
  }
  // Réponse « je demande au propriétaire » ou passage de main : seuls les contrôles de sécurité s'appliquent (délai inventé, mot interdit, remise hors plafond, alphabet) ;
  // s'ils échouent, le message d'attente standard remplace la réponse. Jamais de délai promis au client dans un message d'attente.
  if ((d.askOwner || d.handoff) && d.reply && !opts.pendingOwnerQuestion && fullCheck(d).some(askSafe)) d = { ...d, reply: holdText }
  // Dossier mis à jour (validé et borné par le logiciel) ; jamais pour un contact dont l'identité n'est pas certaine.
  // Question 3 : la preuve citée par l'Agent existe-t-elle vraiment dans la mémoire de l'entreprise (fiche, dossier, conversation) ?
  const memory = `${biz.text}\n${catalog}\n${dossier.block}\n${facts}\n${briefBlock}\n${transcript}`
  const evidenceOk = d.topic.category === "perimetre" && evidenceFound(d.topic.evidence, memory)
  // « Produit non vendu » : le logiciel vérifie que ce produit n'est PAS dans la fiche de l'entreprise avant de dire « nous ne proposons pas ».
  const subjectInFiche = d.topic.category === "produit_non_vendu" && !!d.topic.subject && evidenceFound(d.topic.subject, `${biz.text}\n${catalog}`)
  // Client existant (statut actif, opportunité, devis ou facture) : jamais traité comme « pas pour nous ».
  const knownClient = !!conv.contactId && (c?.status === "actif" || (await isKnownClient(orgId, conv.contactId)))
  const [prof] = await db.select({ sector: agentProfile.sector, offers: agentProfile.offers }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  const activityText = activityLine((prof?.offers ?? []).map((o) => o.name), prof?.sector)
  // Une agence de recrutement vend justement aux gens qui cherchent du travail : une candidature y est un client.
  const recruitment = isRecruitmentBusiness(`${prof?.sector ?? ""} ${(prof?.offers ?? []).map((o) => `${o.name} ${o.description}`).join(" ")} ${biz.text.slice(0, 600)}`)
  // Dossier vivant : la mise à jour du modèle (seulement si le message est clair — jamais une supposition),
  // PLUS les montants cités mot pour mot par le client, extraits par le code même si le modèle a mal compris.
  const baseBrief = prevBrief?.brief ?? emptyBriefValue()
  const modelBrief = d.understanding.level === "clair" ? applyBriefUpdate(baseBrief, d.briefRaw, new Date()) : baseBrief
  const mergedBrief = mergeCodeFacts(modelBrief, extractAmountFacts(lastCustomer))
  const briefNext = conv.contactId && !dossier.uncertain && (d.understanding.level === "clair" || mergedBrief.known.length !== baseBrief.known.length) ? mergedBrief : null
  return { ...d, firstReply, evidenceOk, subjectInFiche, knownClient, recruitment, activity: activityText, briefNext, problems, channel: conv.channel, contactId: conv.contactId, contactEmail: c?.email ?? null, contactPhone: c?.phone ?? null, contactSocial: { messenger: c?.messengerId ?? null, instagram: c?.instagramId ?? null }, contactName, lastCustomerRaw, language: customerLanguage }
}

const note = (convId: string, content: string) =>
  db.insert(message).values({ id: newId(), conversationId: convId, content, authorName: "Agent", byAgent: true, delivery: null })

/** Le contact a-t-il déjà une opportunité, un devis ou une facture dans cet espace ? */
async function isKnownClient(orgId: string, contactId: string): Promise<boolean> {
  const [d1] = await db.select({ id: deal.id }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.contactId, contactId))).limit(1)
  if (d1) return true
  const [q1] = await db.select({ id: quote.id }).from(quote).where(and(eq(quote.organizationId, orgId), eq(quote.contactId, contactId))).limit(1)
  if (q1) return true
  const [i1] = await db.select({ id: invoice.id }).from(invoice).where(and(eq(invoice.organizationId, orgId), eq(invoice.contactId, contactId))).limit(1)
  return !!i1
}

/** Au tour précédent (entre l'avant-dernier et le dernier message du client), l'Agent avait-il déjà demandé une précision ? */
async function askedClarificationLastTurn(convId: string): Promise<boolean> {
  const lastTwo = await db
    .select({ at: message.createdAt })
    .from(message)
    .where(and(eq(message.conversationId, convId), eq(message.fromCustomer, true)))
    .orderBy(desc(message.createdAt))
    .limit(2)
  if (lastTwo.length < 2) return false
  const [asked] = await db
    .select({ id: message.id })
    .from(message)
    .where(and(eq(message.conversationId, convId), sql`${message.content} like ${`${CLARIFY_NOTE_PREFIX}%`}`, gt(message.createdAt, lastTwo[1]!.at), lt(message.createdAt, lastTwo[0]!.at)))
    .limit(1)
  return !!asked
}

/** Enregistre sur la fiche du contact ce que l'Agent vient d'apprendre (secteur, besoin, budget, objection…), si quelque chose de nouveau a été dit. */
const noteContact = async (orgId: string, contactId: string | null, content: string) => {
  if (!contactId || !content) return
  await db.insert(contactNote).values({ id: newId(), organizationId: orgId, contactId, content, authorName: "Agent" })
}

/** Raisons pour lesquelles l'Agent ne répond pas, écrites en clair dans la conversation (note interne, jamais envoyée au client). */
export const SKIP_NOTES = {
  plan: "L'Agent n'a pas répondu : cette entreprise n'a pas le pack Agent (Administration → Pack).",
  disabled: "L'Agent n'a pas répondu : il est désactivé (Agent → Réglages → « Inbox activée »).",
  manual: "L'Agent n'a pas répondu : il est en mode manuel (Agent → Réglages → mode de réponse).",
  nokey: "L'Agent n'a pas répondu : la clé OpenAI n'est pas configurée sur le serveur.",
  paused: "L'Agent n'a pas répondu : la conversation est en pause (un humain l'a reprise, ou l'Agent a passé la main).",
  awaiting_owner: "L'Agent n'a pas répondu : il attend la réponse du propriétaire à sa question (REPONSE <identifiant> : …).",
  quota: "L'Agent n'a pas répondu : la limite mensuelle de l'Agent est atteinte pour cet espace.",
} as const

/**
 * Écrit UNE FOIS par conversation la raison pour laquelle l'Agent n'a pas répondu, afin de ne plus avoir à la deviner.
 * Seulement pour un espace dont l'Agent a été réglé (une ligne dans agent_settings) : un espace qui n'a jamais ouvert les réglages
 * de l'Agent (CRM seul) ne reçoit aucune note. Ne lève jamais d'erreur.
 */
export async function explainSkip(orgId: string, convId: string, reason: keyof typeof SKIP_NOTES) {
  try {
    const [cfg] = await db.select({ id: agentSettings.organizationId }).from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
    if (!cfg) return
    const text = SKIP_NOTES[reason]
    const [already] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, text))).limit(1)
    if (!already) await note(convId, text)
  } catch (e) {
    console.error("[agent] raison du silence", e)
  }
}

/** Message d'attente envoyé au client (mode automatique) quand l'Agent ne peut pas répondre : honnête, sans promesse, dans le canal de la conversation. */
export const FAILURE_HOLD_TEXT = "Merci pour votre message, nous revenons vers vous très vite."

/** Même message d'attente, dans la langue résolue du client — jamais de français forcé à un client anglophone ou arabophone. « und » = aucun signal : français (comportement historique). */
export const holdTextForLanguage = (language: DetectedLanguage): string => {
  switch (language) {
    case "en":
      return "Thanks for your message, we will get back to you very soon."
    case "ar":
      return "شكرًا لرسالتك، سنعود إليك في أقرب وقت."
    case "tn-arab":
      return "يعيشك على رسالتك، نرجعولك في أقرب وقت."
    case "tn-latn":
      return "Aychek 3la message mte3ek, nraj3oullek fi a9reb wa9t."
    default:
      return FAILURE_HOLD_TEXT
  }
}

// Plusieurs livraisons du même webhook peuvent entrer en même temps (WhatsApp/Kapso
// réessaie tant qu'il n'a pas reçu son accusé). La vérification en base ci-dessous
// ne suffit pas contre cette course : deux requêtes peuvent toutes les deux voir
// « aucune note » avant que la première ne l'insère. Ce verrou court empêche donc
// les alertes identiques envoyées en parallèle par un même processus web.
const failureInFlight = new Set<string>()

/**
 * L'Agent n'a PAS pu répondre (panne du modèle, limite atteinte, clé absente…) : jamais en silence.
 * - une note interne dit pourquoi (une seule fois toutes les 6 h par conversation) ;
 * - le propriétaire est prévenu par WhatsApp et reprend la conversation ;
 * - en mode automatique seulement, le client reçoit un court message d'attente, pour ne pas rester sans nouvelle.
 * Seulement pour un espace dont l'Agent a été réglé. Ne lève jamais d'erreur.
 */
export async function reportFailure(orgId: string, convId: string, reason: string, noteText?: string) {
  const text = noteText ?? `L'Agent n'a pas pu répondre : ${reason}.`
  const lockKey = `${orgId}:${convId}:${text}`
  if (failureInFlight.has(lockKey)) return
  failureInFlight.add(lockKey)
  try {
    const [cfg] = await db.select({ id: agentSettings.organizationId }).from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
    if (!cfg) return
    const since = new Date(Date.now() - 6 * 3_600_000)
    const [already] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, text), gt(message.createdAt, since))).limit(1)
    if (already) return
    await note(convId, text)
    const st = await settingsOf(orgId)
    const [conv] = await db.select({ channel: conversation.channel, subject: conversation.subject, contactId: conversation.contactId }).from(conversation).where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId))).limit(1)
    if (!conv) return
    const [c] = conv.contactId
      ? await db.select({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, messengerId: contact.messengerId, instagramId: contact.instagramId }).from(contact).where(eq(contact.id, conv.contactId)).limit(1)
      : []
    const name = c ? `${c.firstName} ${c.lastName}`.trim() : "un client"
    await notifyOwner(orgId, st.ownerWhatsapp, `⚠️ L'Agent n'a pas pu répondre à ${name} (${conv.channel}) : ${reason}. Merci de reprendre la conversation dans l'Inbox.`)
    if (st.inboxEnabled && st.replyMode === "auto" && c && (await qualified(orgId))) {
      const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
      await sendToChannel(orgId, convId, { channel: conv.channel, contactEmail: c.email, contactPhone: c.phone, contactSocial: { messenger: c.messengerId, instagram: c.instagramId } }, org?.name ?? "", conv.subject, FAILURE_HOLD_TEXT)
    }
  } catch (e) {
    console.error("[agent] signalement d'un échec", e)
  } finally {
    failureInFlight.delete(lockKey)
  }
}

const PAUSED_ALERT_NOTE = "Le propriétaire a été prévenu qu'un client a écrit pendant la pause de l'Agent."

/**
 * Le client écrit dans une conversation que l'Agent a laissée à l'équipe : le propriétaire est prévenu (au plus une fois toutes les 2 h
 * par conversation), pour qu'un client qui réécrit ne reste jamais ignoré. Ne lève jamais d'erreur.
 */
async function alertPausedMessage(orgId: string, convId: string) {
  try {
    const [cfg] = await db.select({ id: agentSettings.organizationId }).from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
    if (!cfg) return
    const since = new Date(Date.now() - 2 * 3_600_000)
    const [already] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, PAUSED_ALERT_NOTE), gt(message.createdAt, since))).limit(1)
    if (already) return
    const st = await settingsOf(orgId)
    const [conv] = await db.select({ channel: conversation.channel, contactId: conversation.contactId }).from(conversation).where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId))).limit(1)
    if (!conv) return
    const [c] = conv.contactId ? await db.select({ firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(eq(contact.id, conv.contactId)).limit(1) : []
    await note(convId, PAUSED_ALERT_NOTE)
    await notifyOwner(orgId, st.ownerWhatsapp, `💬 ${c ? `${c.firstName} ${c.lastName}`.trim() : "Un client"} (${conv.channel}) a écrit de nouveau, mais l'Agent est en pause sur cette conversation (il s'est arrêté plus tôt : demande de ta part, limite de réponses ou question à trancher), donc il n'a pas répondu au client. Réponds-lui dans l'Inbox, ou ouvre la conversation et clique « Relancer l'Agent ici » pour qu'il reprenne.`)
  } catch (e) {
    console.error("[agent] alerte message pendant la pause", e)
  }
}

/** Appelée à chaque message client reçu. Ne lève jamais d'erreur : l'arrivée du message ne doit pas échouer. */
export async function agentOnCustomerMessage(orgId: string, convId: string, opts: { aliasConfirmed?: boolean } = {}) {
  try {
    const [org] = await db.select({ plan: organization.plan, isDemo: organization.isDemo, suspendedAt: organization.suspendedAt, name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
    if (!org || org.isDemo || org.suspendedAt) return { skipped: "plan" }
    if (org.plan !== "ia") {
      // L'espace de l'éditeur (propriétaire administrateur de la plateforme) a aussi l'Agent.
      const [admin] = await db.select({ id: user.id }).from(member).innerJoin(user, eq(user.id, member.userId)).where(and(eq(member.organizationId, orgId), eq(member.role, "owner"), eq(user.platformAdmin, true))).limit(1)
      if (!admin) {
        await explainSkip(orgId, convId, "plan")
        return { skipped: "plan" }
      }
    }
    const st = await settingsOf(orgId)
    if (!st.inboxEnabled || st.replyMode === "manual") {
      await explainSkip(orgId, convId, st.inboxEnabled ? "manual" : "disabled")
      return { skipped: "off" }
    }
    if (!isAgentConfigured()) {
      await reportFailure(orgId, convId, "la clé de l'Agent n'est pas configurée sur le serveur (contacte le support)", SKIP_NOTES.nokey)
      return { skipped: "nokey" }
    }
    const [conv] = await db
      .select({ paused: conversation.agentPaused, streak: conversation.agentStreak, channel: conversation.channel, subject: conversation.subject, contactId: conversation.contactId })
      .from(conversation)
      .where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId)))
      .limit(1)
    if (!conv) return { skipped: "paused" }
    if (conv.paused) {
      await explainSkip(orgId, convId, "paused")
      await alertPausedMessage(orgId, convId)
      return { skipped: "paused" }
    }
    // Conversation sans contact (rapprochement incertain, à vérifier par un humain) : l'Agent ne répond à personne au hasard.
    if (!conv.contactId) return { skipped: "no_contact" }
    // Contact sur lequel l'Agent est désactivé individuellement (client VIP, ami, partenaire géré à la main) :
    // l'Agent NE RÉPOND JAMAIS automatiquement, prévient le propriétaire sur WhatsApp, et résume silencieusement l'échange dans le CRM.
    const [contactGuard] = await db
      .select({ agentDisabled: contact.agentDisabled, firstName: contact.firstName, lastName: contact.lastName })
      .from(contact)
      .where(and(eq(contact.id, conv.contactId), eq(contact.organizationId, orgId)))
      .limit(1)
    if (contactGuard?.agentDisabled) {
      const disabledNote = "🔇 L'Agent est désactivé sur la fiche de ce contact : aucune réponse automatique. Le résumé de l'échange est mis à jour automatiquement."
      const [alreadyNote] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, disabledNote), gt(message.createdAt, new Date(Date.now() - 24 * 3_600_000)))).limit(1)
      if (!alreadyNote) await note(convId, disabledNote)
      const [lastMsg] = await db.select({ content: message.content }).from(message).where(eq(message.conversationId, convId)).orderBy(desc(message.createdAt)).limit(1)
      const cName = `${contactGuard.firstName} ${contactGuard.lastName}`.trim() || "Client"
      const excerpt = stripVoice(lastMsg?.content ?? "").replace(/\s+/g, " ").trim().slice(0, 140)
      await notifyOwner(orgId, st.ownerWhatsapp, `💬 ${cName} (${conv.channel}) t'a écrit (Agent désactivé sur sa fiche) : « ${excerpt} »`)
      void silentSummarizeConversation(orgId, convId, conv.contactId).catch((e) => console.error("[agent] résumé silencieux (contact désactivé)", e))
      return { skipped: "contact_disabled" }
    }
    // Si le propriétaire n'a jamais répondu, on ne bloque pas la conversation indéfiniment : passé ce délai, l'Agent reprend la main.
    const OWNER_QUESTION_TIMEOUT_MS = 6 * 60 * 60 * 1000
    const [awaitingOwner] = await db
      .select({ id: agentOwnerQuestion.id, question: agentOwnerQuestion.question })
      .from(agentOwnerQuestion)
      .where(and(eq(agentOwnerQuestion.conversationId, convId), eq(agentOwnerQuestion.status, "pending"), gt(agentOwnerQuestion.createdAt, new Date(Date.now() - OWNER_QUESTION_TIMEOUT_MS))))
      .limit(1)
    // Une question est déjà posée au propriétaire : l'Agent ne reste PAS muet, il continue (voir waitingOwnerBlock).
    const [last] = await db.select({ content: message.content, fromCustomer: message.fromCustomer }).from(message).where(eq(message.conversationId, convId)).orderBy(desc(message.createdAt)).limit(1)
    if (!last?.fromCustomer) return { skipped: "trivial" }
    // Code de sécurité ou notification de plateforme (normalement écarté dès la réception, voir inbound.ts) : jamais de réponse.
    if (isAutomatedMessage(last.content)) {
      const [already] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, AUTOMATED_NOTE))).limit(1)
      if (!already) await note(convId, AUTOMATED_NOTE)
      return { skipped: "automated" }
    }
    // « ok », « merci » : silence seulement si l'échange est clos. S'il répond à une question de l'Agent, il continue.
    const [prevOut] = await db
      .select({ content: message.content })
      .from(message)
      .where(and(eq(message.conversationId, convId), eq(message.fromCustomer, false), sql`${message.delivery} is not null`))
      .orderBy(desc(message.createdAt))
      .limit(1)
    if (shouldStaySilent(stripVoice(last.content), prevOut?.content)) return { skipped: "trivial" }
    // Garde-fou technique (jamais une limite commerciale) : deux robots qui se répondent à l'infini. Alerte une fois, arrêt très loin.
    if (conv.streak === LOOP_ALERT_AT) await notifyOwner(orgId, st.ownerWhatsapp, `🔁 L'Agent a déjà répondu ${LOOP_ALERT_AT} fois de suite dans la même conversation sans intervention humaine. Jette un œil dans l'Inbox : ça peut être une boucle avec un autre robot. Il continue de répondre.`)
    if (conv.streak >= LOOP_STOP_AT) {
      await reportFailure(orgId, convId, `il a déjà répondu ${conv.streak} fois de suite : boucle probable, il s'arrête par sécurité`, `L'Agent s'est arrêté par sécurité après ${conv.streak} réponses de suite (boucle probable).`)
      return { skipped: "streak" }
    }
    const { used, quota } = await agentQuota(orgId)
    if (used >= quota) {
      await reportFailure(orgId, convId, "la limite mensuelle de l'Agent est atteinte", SKIP_NOTES.quota)
      return { skipped: "quota" }
    }

    let d: Awaited<ReturnType<typeof draftReply>>
    try {
      d = await draftReply(orgId, convId, "inbox", { aliasConfirmed: opts.aliasConfirmed, pendingOwnerQuestion: awaitingOwner?.question })
    } catch (e) {
      // Panne du modèle, clé refusée, réseau… : jamais en silence (note + alerte au propriétaire + message d'attente en mode automatique).
      if (!(e instanceof AgentUnavailable)) console.error("[agent] réponse Inbox", e)
      await reportFailure(orgId, convId, e instanceof AgentUnavailable ? e.message.replace(/\.$/, "") : "erreur technique")
      return { error: e instanceof Error ? e.message : "erreur" }
    }
    // Vérifier après la génération longue, avant tout envoi, y compris les médias et les messages d’attente.
    if (st.replyMode === "auto") {
      const current = await settingsOf(orgId)
      if (!current.inboxEnabled || current.replyMode === "manual") return { skipped: "off" }
      if (current.replyMode !== "auto" || !(await qualified(orgId))) {
        st.replyMode = "validation"
        await note(convId, "Envoi automatique suspendu. Vérifiez les réglages et relancez l’audit de fiabilité sur la fiche actuelle.")
      }
    }
    // Protocole de compréhension : c'est le LOGICIEL qui décide, à partir de ce que l'Agent déclare avoir compris.
    // Pas compris → question de précision (ou message fixe « je n'ai pas bien compris ») ; toujours pas compris au tour suivant → un humain reprend.
    // Rien n'est enregistré ni déclenché à partir d'une supposition (note, dossier, devis, rendez-vous, question au propriétaire…).
    const decision = decideUnderstanding({
      u: d.understanding,
      previousWasClarification: d.understanding.level === "clair" ? false : await askedClarificationLastTurn(convId),
      voice: isVoice(last.content) || isUnheardVoice(last.content),
      arabic: hasArabic(stripVoice(last.content)),
      audience: "client",
      language: d.language,
    })
    // Réponse écrite par le logiciel : rien d'autre n'est déclenché (pas de fichier, devis, rendez-vous, question, ni contrôle de la réponse du modèle).
    const neutral = { askOwner: "", important: false, media: [], optOut: false, quoteRequest: undefined, appointmentRequest: undefined, problems: [] }
    if (decision.action !== "answer") {
      const notUnderstood = { ...neutral, reply: decision.reply, note: "", briefNext: null }
      if (decision.action === "clarify") {
        d = { ...d, ...notUnderstood, handoff: false, reason: "" }
        await note(convId, clarifyNote(decision.why))
      } else d = { ...d, ...notUnderstood, handoff: true, reason: `l'Agent n'a pas compris le client : ${decision.why}` }
    } else {
      // Question 3 : ce message est-il pour NOTRE entreprise ? (preuve vérifiée par le logiciel ; dans le doute, le client est servi)
      const lastText = stripVoice(last.content)
      const topic = decideTopic({ topic: d.topic, evidenceOk: d.evidenceOk, knownClient: d.knownClient, modelDeferred: !!d.askOwner || d.handoff, arabic: hasArabic(lastText), language: d.language, customerText: lastText, org: org.name, activity: d.activity, subjectInFiche: d.subjectInFiche, recruitment: d.recruitment, ongoingConversation: !d.firstReply })
      if (topic.action === "silent") {
        // Candidature, fournisseur, erreur de numéro, message personnel, spam : pas un client. Aucune réponse, aucune trace commerciale.
        const [already] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, topic.note), gt(message.createdAt, new Date(Date.now() - 24 * 3_600_000)))).limit(1)
        if (!already) await note(convId, topic.note)
        return { skipped: "non_commercial" }
      }
      if (topic.action === "not_sold") d = { ...d, ...neutral, reply: topic.reply, note: "", briefNext: null, handoff: false, reason: "" }
      // Lié au métier mais absent de la mémoire (ou lien impossible à prouver) : il ne répond pas comme s'il savait — il vérifie avec le propriétaire.
      if (topic.action === "check_owner") d = { ...d, ...neutral, reply: topic.reply, askOwner: topic.question, handoff: false, reason: "" }
    }
    await noteContact(orgId, d.contactId, d.note)
    // Dossier commercial vivant : enregistré même si la réponse est retenue (ce que le client a dit reste vrai).
    if (d.contactId && d.briefNext) await saveBrief(orgId, d.contactId, d.briefNext).catch((e) => console.error("[agent] dossier commercial", e))
    // Devis calculé par le LOGICIEL à partir de la grille de prix de l'offre : le propriétaire valide (OUI sur WhatsApp) avant tout envoi au client.
    if (d.contactId && d.quoteRequest) {
      const r = await prepareGridQuote(orgId, convId, d.contactId, d.quoteRequest as QuoteRequest, (t) => notifyOwner(orgId, st.ownerWhatsapp, t), last.content).catch((e) => {
        console.error("[agent] devis depuis la grille", e)
        return { status: "error" as const, reason: "erreur technique" }
      })
      if (r.status === "proposed") await note(convId, `📄 Devis préparé par le logiciel (${r.total} HT) : en attente de la validation du propriétaire.`)
      else if (r.status === "incomplete" || r.status === "error") await note(convId, `Devis non préparé : ${r.reason ?? "informations incomplètes"}.`)
    }
    // Rendez-vous : le LOGICIEL vérifie le créneau choisi ; le propriétaire valide (OUI) avant toute réservation et toute confirmation au client.
    if (d.contactId && d.appointmentRequest) {
      const r = await prepareAppointment(orgId, convId, d.contactId, d.appointmentRequest as AppointmentRequest, (t) => notifyOwner(orgId, st.ownerWhatsapp, t)).catch((e) => {
        console.error("[agent] rendez-vous", e)
        return { status: "error" as const, reason: "erreur technique" }
      })
      if (r.status === "proposed") await note(convId, `📅 Rendez-vous proposé (${r.label}) : en attente de la validation du propriétaire.`)
      else if (r.status === "invalid" || r.status === "error") await note(convId, `Rendez-vous non enregistré : ${r.reason ?? "demande invalide"}.`)
    }    // Mode d'inspection (AGENT_DEBUG_ANALYSIS=1) : la réflexion interne de l'Agent est laissée en note, pour comprendre ses choix. Jamais envoyée au client.
    if (process.env.AGENT_DEBUG_ANALYSIS === "1" && d.analysis) await note(convId, `🧠 Analyse de l'Agent : ${d.analysis}`)
    // Le client dit qu'il ne veut plus être contacté : trace écrite dans sa fiche (les relances automatiques s'arrêtent) et propriétaire prévenu.
    if (d.optOut && d.contactId) {
      await db.insert(contactNote).values({ id: newId(), organizationId: orgId, contactId: d.contactId, content: `${OPT_OUT_PREFIX} — il a écrit : « ${last.content.replace(/\s+/g, " ").slice(0, 160)} ».`, authorName: "Agent" })
      await notifyOwner(orgId, st.ownerWhatsapp, `⛔ ${d.contactName} (${d.channel}) ne souhaite plus être relancé : « ${last.content.replace(/\s+/g, " ").slice(0, 120)} ». C'est noté sur sa fiche, l'Agent ne le relancera plus.`)
    }
    if (d.askOwner && awaitingOwner) d.askOwner = ""
    if (d.askOwner) {
      if (st.replyMode === "auto") await sendToChannel(orgId, convId, d, org.name, conv.subject, d.reply)
      const questionId = newId()
      await db.insert(agentOwnerQuestion).values({ id: questionId, organizationId: orgId, conversationId: convId, question: d.askOwner })
      const ref = questionRef(questionId)
      await notifyOwner(orgId, st.ownerWhatsapp, `❓ ${d.contactName} (${d.channel}) : ${d.askOwner}\nPour que je transmette ta réponse à ${d.contactName}, écris : REPONSE ${ref} : <ta réponse> (ex. « REPONSE ${ref} : oui, c'est ok »). Sans cela, je ne transmets rien au client.`)
      return { askOwner: true }
    }
    if (d.handoff) {
      await db.update(conversation).set({ priority: "high" }).where(eq(conversation.id, convId))
      await note(convId, `L'Agent passe la main à l'équipe : ${d.reason || "à traiter par un humain"}.`)
      const openDeals = d.contactId
        ? await db.select({ id: deal.id }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.contactId, d.contactId), eq(deal.archived, false), notInArray(deal.stage, ["Gagnée", "Perdue"]))).limit(2)
        : []
      await db.insert(activity).values(handoffTaskValues({ id: newId(), organizationId: orgId, contactName: d.contactName, contactId: d.contactId, reason: d.reason, openDeals, now: new Date() }))
      // Le client n'est jamais laissé sans nouvelle : un court message poli (« je transmets à mon responsable ») part en mode automatique.
      // Seule exception : une insulte ou une menace, où le modèle laisse la réponse vide.
      if (d.reply && st.replyMode === "auto") await sendToChannel(orgId, convId, d, org.name, conv.subject, d.reply)
      await notifyOwner(orgId, st.ownerWhatsapp, `🔔 ${d.contactName} (${d.channel}) — besoin de toi : ${d.reason || "conversation à reprendre"}.`)
      return { handoff: true }
    }
    // Le propriétaire n'est prévenu par WhatsApp que pour un SIGNAL FORT (prêt à acheter, devis, rendez-vous, budget ou délai précis, urgence) :
    // jamais à chaque message. La note, elle, reste dans le dossier du contact.
    if (d.note && d.important) await notifyOwner(orgId, st.ownerWhatsapp, `💬 ${d.contactName} (${d.channel}) : ${d.note}`)
    // Une seule réponse en attente par conversation : la nouvelle remplace l'ancienne.
    await db.update(agentAction).set({ status: "cancelled", decidedAt: new Date() }).where(and(eq(agentAction.conversationId, convId), eq(agentAction.status, "pending"), eq(agentAction.kind, "reply")))
    const autoNow = st.replyMode === "auto"
    // Contrôle avant envoi : si la réponse contient un prix, une promesse ou un délai absents de la fiche, elle n'est PAS envoyée.
    // Elle devient un brouillon, avec un avertissement dans la conversation ; en mode automatique, le propriétaire est prévenu.
    const held = d.problems.length > 0
    if (held) {
      await note(convId, `⚠️ Brouillon à vérifier avant envoi : ${d.problems.join(" ; ")}.`)
      if (autoNow) {
        await notifyOwner(orgId, st.ownerWhatsapp, `⚠️ Réponse retenue (non envoyée) pour ${d.contactName} (${d.channel}) : ${d.problems.join(" ; ")}. Ouvre l'Inbox pour la valider ou la corriger.`)
        // Le client n'attend pas dans le vide : un court message d'attente (une seule fois toutes les 6 h par conversation).
        const waitMessage = holdTextForLanguage(d.language)
        const [alreadyHeld] = await db.select({ id: message.id }).from(message).where(and(eq(message.conversationId, convId), eq(message.content, waitMessage), gt(message.createdAt, new Date(Date.now() - 6 * 3_600_000)))).limit(1)
        if (!alreadyHeld) await sendToChannel(orgId, convId, d, org.name, conv.subject, waitMessage)
      }
    }
    if (autoNow && !held) {
      // Avec des fichiers (WhatsApp) : le texte de la réponse accompagne le premier fichier ; sans fichier, envoi ordinaire.
      let delivered = false
      if (d.media.length && d.channel === "WhatsApp" && d.contactPhone) {
        const r = await sendMediaReply(orgId, convId, d.contactPhone, d.reply, d.media)
        delivered = r.sent > 0
        if (r.error) {
          await note(convId, `Envoi des photos ou documents ${delivered ? "incomplet" : "impossible"} (${r.sent}/${r.planned} envoyés) : ${r.error}`)
          if (delivered) await notifyOwner(orgId, st.ownerWhatsapp, `⚠️ Photos ou documents envoyés à ${d.contactName} (${d.channel}) : ${r.sent} sur ${r.planned} seulement (${r.error}).`)
        }
      } else delivered = await sendToChannel(orgId, convId, d, org.name, conv.subject, d.reply, { humanize: true })
      if (delivered) {
        await db.update(conversation).set({ agentStreak: sql`${conversation.agentStreak} + 1`, updatedAt: new Date() }).where(eq(conversation.id, convId))
        return { sent: true }
      }
      // L'envoi a échoué (canal indisponible, fenêtre WhatsApp dépassée…) : la réponse reste en brouillon et le propriétaire le sait.
      await notifyOwner(orgId, st.ownerWhatsapp, `⚠️ La réponse à ${d.contactName} (${d.channel}) n'a pas pu être envoyée. Elle t'attend en brouillon dans l'Inbox.`)
    }
    await db.insert(agentAction).values({ id: newId(), organizationId: orgId, source: "inbox", conversationId: convId, kind: "reply", payload: { text: d.reply, ...(d.media.length ? { media: d.media } : {}) }, summary: `Réponse proposée à ${d.contactName}` })
    return { proposed: true }
  } catch (e) {
    if (!(e instanceof AgentUnavailable)) console.error("[agent] réponse Inbox", e)
    return { error: e instanceof Error ? e.message : "erreur" }
  }
}

/** Réponse proposée en attente pour une conversation (affichée dans l'Inbox). */
export async function pendingReplyOf(orgId: string, convId: string) {
  const [a] = await db
    .select({ id: agentAction.id, payload: agentAction.payload, createdAt: agentAction.createdAt })
    .from(agentAction)
    .where(and(eq(agentAction.organizationId, orgId), eq(agentAction.conversationId, convId), eq(agentAction.status, "pending"), eq(agentAction.kind, "reply")))
    .orderBy(desc(agentAction.createdAt))
    .limit(1)
  const p = a ? (a.payload as { text?: string; media?: unknown }) : null
  return a ? { id: a.id, text: String(p?.text ?? ""), media: Array.isArray(p?.media) ? (p!.media as unknown[]).filter((x): x is string => typeof x === "string") : [], createdAt: a.createdAt } : null
}

export const LOOP_ALERT_AT = 40
export const LOOP_STOP_AT = 150

const SILENT_SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    note: { type: "string", description: "Résumé factuel en 1 à 2 phrases de ce qui vient d'être discuté (vide si rien de nouveau)." },
    brief: BRIEF_SCHEMA,
  },
  required: ["note", "brief"],
  additionalProperties: false,
} as const

/**
 * Résumé silencieux en arrière-plan : met à jour le dossier commercial vivant (contact_brief) et ajoute une note factuelle
 * sur la fiche du contact SANS jamais envoyer de message ni créer de brouillon.
 * Utilisé quand : (1) l'Agent est désactivé sur la fiche du contact, ou (2) le propriétaire / l'équipe répond manuellement dans l'Inbox.
 */
export async function silentSummarizeConversation(orgId: string, convId: string, contactId: string): Promise<void> {
  if (!isAgentConfigured()) return
  const [org] = await db.select({ name: organization.name, plan: organization.plan, isDemo: organization.isDemo }).from(organization).where(eq(organization.id, orgId)).limit(1)
  if (!org) return
  if (org.plan !== "ia" && !org.isDemo) {
    const [admin] = await db.select({ id: user.id }).from(member).innerJoin(user, eq(user.id, member.userId)).where(and(eq(member.organizationId, orgId), eq(member.role, "owner"), eq(user.platformAdmin, true))).limit(1)
    if (!admin) return
  }
  const { used, quota } = await agentQuota(orgId)
  if (used >= quota) return

  const msgs = (
    await db
      .select({ content: message.content, fromCustomer: message.fromCustomer, byAgent: message.byAgent, delivery: message.delivery, at: message.createdAt })
      .from(message)
      .where(eq(message.conversationId, convId))
      .orderBy(desc(message.createdAt))
      .limit(12)
  ).reverse()
  const visible = msgs.filter((m) => m.fromCustomer || m.delivery)
  if (!visible.length) return
  const transcript = visible
    .map((m) => `[${m.at.toISOString().slice(0, 16).replace("T", " ")}] ${m.fromCustomer ? "CLIENT" : m.byAgent ? "AGENT" : "ÉQUIPE"} : ${stripVoice(m.content).slice(0, 1200)}`)
    .join("\n")

  const prevBrief = await loadBrief(orgId, contactId)
  const briefBlock = prevBrief ? formatBrief(prevBrief.brief, new Date(), prevBrief.updatedAt) : ""

  const res = await callModel({
    orgId,
    kind: "summary",
    model: MODEL_FAST,
    effort: "low",
    maxTokens: 900,
    format: SILENT_SUMMARY_SCHEMA,
    system: [
      `Tu es la mémoire CRM de ${org.name}. Tu ne parles PAS au client : tu résumes uniquement les échanges réels entre le client et l'équipe pour tenir la fiche CRM à jour.`,
      "Règles strictes : n'invente JAMAIS un prix, une date ou une promesse absents de l'échange. Dans note, résume en 1 à 2 phrases factuelles ce qui vient d'être dit ou décidé (y compris par l'équipe). Mets à jour le dossier brief en gardant ce qui reste vrai.",
    ].join("\n"),
    messages: [{ role: "user", content: `${briefBlock ? `${briefBlock}\n\n` : ""}<conversation>\n${transcript}\n</conversation>` }],
  })
  const parsed = JSON.parse(res.text) as { note?: string; brief?: unknown }
  const summaryNote = typeof parsed.note === "string" ? parsed.note.trim() : ""
  if (summaryNote) await noteContact(orgId, contactId, summaryNote)
  const nextBrief = applyBriefUpdate(prevBrief?.brief ?? emptyBriefValue(), parsed.brief, new Date())
  await saveBrief(orgId, contactId, nextBrief)
}

async function qualified(orgId: string) {
  const { auditAllowsAutoFor } = await import("./agent-audit")
  return auditAllowsAutoFor(orgId)
}

const DEFAULTS = { inboxEnabled: false, replyMode: "validation", offHoursOnly: false, officeStart: "08:30", officeEnd: "18:00", officeDays: [1, 2, 3, 4, 5, 6], maxAutoReplies: 8, agentName: null as string | null, ownerWhatsapp: null as string | null }

/** Réglages de l'Agent d'un espace (valeurs par défaut si jamais réglé). */
export async function settingsOf(orgId: string) {
  const [r] = await db.select().from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
  return r
    ? { inboxEnabled: r.inboxEnabled, replyMode: r.replyMode, offHoursOnly: r.offHoursOnly, officeStart: r.officeStart, officeEnd: r.officeEnd, officeDays: r.officeDays, maxAutoReplies: r.maxAutoReplies, agentName: r.agentName, ownerWhatsapp: r.ownerWhatsapp }
    : DEFAULTS
}

type ChannelTarget = {
  channel: string
  contactEmail: string | null
  contactPhone: string | null
  contactSocial: { messenger: string | null; instagram: string | null }
}

/** Envoie un texte au client sur le canal de la conversation. Renvoie false si le canal n'est pas disponible (connexion absente, fenêtre WhatsApp dépassée…). */
export async function sendToChannel(orgId: string, convId: string, d: ChannelTarget, orgName: string, subject: string, text: string, opts: { humanize?: boolean } = {}): Promise<boolean> {
  if (d.channel === "E-mail" && d.contactEmail) {
    await sendConversationEmail(orgId, { to: d.contactEmail, subject, content: text, senderName: "", orgName })
    await db.insert(message).values({ id: newId(), conversationId: convId, content: text, authorName: "Agent", byAgent: true, delivery: "email", sentTo: d.contactEmail })
    return true
  }
  const socialKind = d.channel === "Messenger" ? "messenger" : d.channel === "Instagram" ? "instagram" : null
  const socialId = socialKind ? d.contactSocial[socialKind] : null
  if (socialKind && socialId && (await socialConnection(orgId, socialKind))) {
    try {
      const mid = await sendSocialText(orgId, socialKind, socialId, text)
      await db.insert(message).values({ id: newId(), conversationId: convId, content: text, authorName: "Agent", byAgent: true, delivery: socialKind, sentTo: d.channel, externalId: mid })
      return true
    } catch (e) {
      await note(convId, `L'Agent n'a pas pu envoyer sur ${d.channel} : ${e instanceof Error ? e.message : "erreur"}`)
      return false
    }
  }
  if (d.channel === "WhatsApp" && d.contactPhone && (await whatsappConnection(orgId))) {
    try {
      if (opts.humanize) {
        const [incoming] = await db
          .select({ externalId: message.externalId })
          .from(message)
          .where(and(eq(message.conversationId, convId), eq(message.fromCustomer, true)))
          .orderBy(desc(message.createdAt))
          .limit(1)
        const delayMin = Number(process.env.AGENT_REPLY_DELAY_MIN_MS ?? 3_000)
        const delayMax = Number(process.env.AGENT_REPLY_DELAY_MAX_MS ?? 5_000)
        const min = Number.isFinite(delayMin) ? Math.max(0, Math.min(delayMin, 8_000)) : 3_000
        const max = Number.isFinite(delayMax) ? Math.max(min, Math.min(delayMax, 8_000)) : 5_000
        await sendWhatsAppTyping(orgId, incoming?.externalId)
        const extraForLongReply = text.length > 200 ? Math.min(3_000, Math.ceil((text.length - 200) / 100) * 500) : 0
        const wait = Math.min(8_000, min + Math.floor(Math.random() * (max - min + 1)) + extraForLongReply)
        if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait))
      }
      const wamid = await sendWhatsAppText(orgId, d.contactPhone, text)
      await db.insert(message).values({ id: newId(), conversationId: convId, content: text, authorName: "Agent", byAgent: true, delivery: "whatsapp", sentTo: d.contactPhone, externalId: wamid, deliveryStatus: "sent" })
      return true
    } catch (e) {
      await note(convId, `L'Agent n'a pas pu envoyer sa réponse sur WhatsApp : ${e instanceof Error ? e.message : "erreur"}`)
      return false
    }
  }
  return false
}

/** Alerte le propriétaire par WhatsApp (si son numéro est réglé) de ce qui vient de se passer avec un client. Ne lève jamais d'erreur. */
export async function notifyOwner(orgId: string, ownerWhatsapp: string | null, text: string) {
  if (!ownerWhatsapp) return
  try {
    await sendWhatsAppText(orgId, ownerWhatsapp, text)
  } catch (e) {
    console.error("[agent] notification propriétaire", e)
  }
}
