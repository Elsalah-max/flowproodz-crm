import { applyOwnerPrice } from "./owner-price"
import { and, asc, count, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { MODEL_FAST } from "@/lib/agent-config"
import { agentAction, agentChat, agentChatMessage, agentOwnerQuestion, contact, conversation, member, message, organization, user } from "@/db/schema"
import { AgentUnavailable, businessContext, callModel, isAgentConfigured } from "./agent-llm"
import type { ChatMessage } from "./agent-llm"
import { detectIdentityQuestion, detectOutOfRole, ownerIdentityReply, ownerRefusal, stripUnneededConfirm } from "@/lib/role-scope"
import { MAX_STEPS, chatInstructions, deterministicCrmAnswer, ownerGreeting, pickModel } from "./agent-chat"
import { CHAT_TOOLS, executeAction, runChatTool } from "./agent-tools"
import { sendToChannel, settingsOf } from "./agent-inbox-core"
import { stripOwnerSelfIntro } from "./reply-guard"
import { sendWhatsAppText } from "./meta-messaging"
import { newId } from "./util"
import { relayAnswer, routeOwnerMessage } from "./owner-answer"
import type { PendingQuestion } from "./owner-answer"
import { OWNER_CLARIFY_MARK, UNDERSTANDING_RULES, decideUnderstanding, hasArabic, isUnheardVoice, isVoice, stripVoice } from "@/lib/understanding"
import { checkOwnerUnderstanding } from "./owner-understanding"
import { claimOwnerInbound } from "./owner-inbound-idempotency"
import { matchesOwnerNumber, ownerDecision } from "./owner-decision"

export { matchesOwnerNumber } from "./owner-decision"

// Discussion WhatsApp du propriétaire avec l'Agent : même cerveau que la discussion « Agent » de la CRM
// (lecture du CRM, actions proposées confirmées par OUI/NON), mais côté canal WhatsApp.

/** Une seule discussion WhatsApp par espace (aussi visible dans la discussion Agent de la CRM). */
const ownerChatId = (orgId: string) => `wa-owner-${orgId}`

// Un simple salut : réponse fixe, sans passer par l'IA — un modèle rapide répondrait parfois comme à un client.
/** Premier message quand l'Agent se met à analyser les prospects : il prend le temps de chercher et revient avec le résultat. */
const PROSPECT_ACK = "Je vérifie tes prospects dans le CRM (historique, appels, messages) et je reviens vers toi dans un instant 🔎"
const GREETING = /^(salut|slt|bonjour|bjr|bsr|hello|hi|coucou|yo|cc)[\s.!?]*$/i

/** Transmet la réponse du propriétaire au client, reformulée dans le ton de l'entreprise. Ne renvoie jamais son texte brut au client. */
async function relayOwnerAnswer(orgId: string, q: PendingQuestion, answer: string): Promise<string> {
  const convId = q.conversationId
  const [conv] = await db.select({ channel: conversation.channel, subject: conversation.subject, contactId: conversation.contactId }).from(conversation).where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId))).limit(1)
  if (!conv) return "Cette conversation n'existe plus."
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [c] = conv.contactId
    ? await db.select({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, messengerId: contact.messengerId, instagramId: contact.instagramId }).from(contact).where(eq(contact.id, conv.contactId)).limit(1)
    : []
  const contactName = c ? `${c.firstName} ${c.lastName}`.trim() : "Client"
  return relayAnswer(
    {
      // La réponse brute du propriétaire est gardée (jamais envoyée telle quelle au client, voir "rewrite") : elle permet de proposer
      // ensuite de l'ajouter à la FAQ, pour que l'Agent ne redemande plus jamais la même chose.
      claim: async (id) => (await db.update(agentOwnerQuestion).set({ status: "answered", answeredAt: new Date(), answer }).where(and(eq(agentOwnerQuestion.id, id), eq(agentOwnerQuestion.status, "pending"))).returning({ id: agentOwnerQuestion.id })).length > 0,
      release: async (id) => {
        await db.update(agentOwnerQuestion).set({ status: "pending", answeredAt: null }).where(eq(agentOwnerQuestion.id, id))
      },
      rewrite: async (question, ownerAnswer) => {
        const res = await callModel({
          orgId,
          kind: "chat",
          model: MODEL_FAST,
          effort: "low",
          maxTokens: 300,
          system: `Tu rédiges le message d'un commercial de ${org?.name ?? ""} à envoyer à un client sur ${conv.channel}. Le client avait demandé : "${question.question}". Le patron vient de trancher : "${ownerAnswer}". Rédige UNIQUEMENT le message à envoyer au client, dans un style naturel (court, style WhatsApp si c'est WhatsApp), sans jamais dire que c'est le patron qui a décidé. Pas de guillemets, pas de markdown, juste le message. Si la réponse du patron ne répond pas clairement à la question, écris uniquement : A_CLARIFIER`,
          messages: [{ role: "user", content: "Rédige le message." }],
        })
        return res.text
      },
      send: (id, text) => sendToChannel(orgId, id, { channel: conv.channel, contactEmail: c?.email ?? null, contactPhone: c?.phone ?? null, contactSocial: { messenger: c?.messengerId ?? null, instagram: c?.instagramId ?? null } }, org?.name ?? "", conv.subject, text),
      noteInternal: async (id, text) => {
        await db.insert(message).values({ id: newId(), conversationId: id, content: text, authorName: "Agent", byAgent: true, delivery: null })
      },
      contactName: async () => contactName,
    },
    q,
    answer,
  )
}

/** Message WhatsApp reçu du numéro du propriétaire : jamais traité comme un prospect. Ne lève jamais d'erreur. */
export async function handleOwnerWhatsAppMessage(orgId: string, fromPhone: string, text: string, externalId?: string) {
  try {
    if (!isAgentConfigured()) return
    if (!matchesOwnerNumber((await settingsOf(orgId)).ownerWhatsapp, fromPhone)) return
    if (externalId && !(await claimOwnerInbound(orgId, "WhatsApp", externalId))) return
    const [org] = await db.select({ name: organization.name, currency: organization.currency }).from(organization).where(eq(organization.id, orgId)).limit(1)
    if (!org) return
    const [owner] = await db
      .select({ userId: member.userId, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, orgId), eq(member.role, "owner")))
      .limit(1)
    if (!owner) return

    const chatId = ownerChatId(orgId)
    await db.insert(agentChat).values({ id: chatId, organizationId: orgId, userId: owner.userId, title: "WhatsApp" }).onConflictDoNothing()

    const priceResult = await applyOwnerPrice(orgId, owner.userId, owner.name, text)
    if (priceResult) {
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: priceResult })
      await db.update(agentChat).set({ updatedAt: new Date() }).where(eq(agentChat.id, chatId))
      await sendWhatsAppText(orgId, fromPhone, priceResult)
      return
    }
    // Ne pas trancher par ordre d'arrivée lorsque deux confirmations sont en attente.
    const actions = await db
      .select()
      .from(agentAction)
      .where(and(eq(agentAction.organizationId, orgId), eq(agentAction.chatId, chatId), eq(agentAction.status, "pending")))
      .orderBy(desc(agentAction.createdAt))
    // Texte réellement dit (sans la marque « vocal transcrit ») : sert à reconnaître OUI / NON / REPONSE / un salut.
    const clean = stripVoice(text).trim()
    const voice = isVoice(text) || isUnheardVoice(text)
    const choice = ownerDecision(clean, actions)
    if (choice?.message) {
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: choice.message })
      await sendWhatsAppText(orgId, fromPhone, choice.message)
      return
    }
    const pending = choice?.action
    if (pending && choice?.approve) {
      const claimed = await db.update(agentAction).set({ status: "running" }).where(and(eq(agentAction.id, pending.id), eq(agentAction.organizationId, orgId), eq(agentAction.status, "pending"))).returning({ id: agentAction.id })
      let reply = "Déjà traité."
      if (claimed.length) {
        try {
          const r = await executeAction(orgId, { id: owner.userId, name: owner.name, currency: org.currency }, pending)
          await db.update(agentAction).set({ status: "done", result: JSON.stringify(r), decidedBy: owner.userId, decidedAt: new Date() }).where(eq(agentAction.id, pending.id))
          reply = r.result
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Erreur"
          await db.update(agentAction).set({ status: "failed", result: JSON.stringify({ result: msg }), decidedBy: owner.userId, decidedAt: new Date() }).where(eq(agentAction.id, pending.id))
          reply = `Échec : ${msg}`
        }
      }
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }
    if (pending && !choice?.approve) {
      const changed = await db.update(agentAction).set({ status: "cancelled", decidedBy: owner.userId, decidedAt: new Date() }).where(and(eq(agentAction.id, pending.id), eq(agentAction.organizationId, orgId), eq(agentAction.status, "pending"))).returning({ id: agentAction.id })
      const reply = changed.length ? "Annulé." : "Déjà traité."
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }
    // Une réponse n'est transmise à un client que si le message est de la forme « REPONSE <identifiant> : <réponse> ».
    // Tout autre message reste une discussion interne : la question reste ouverte et rien ne part au client.
    const pendingQs = await db
      .select({ id: agentOwnerQuestion.id, conversationId: agentOwnerQuestion.conversationId, question: agentOwnerQuestion.question })
      .from(agentOwnerQuestion)
      .where(and(eq(agentOwnerQuestion.organizationId, orgId), eq(agentOwnerQuestion.status, "pending")))
      .orderBy(asc(agentOwnerQuestion.createdAt))
    const route = routeOwnerMessage(clean, pendingQs)
    if (route.kind !== "internal") {
      const result = route.kind === "answer" ? await relayOwnerAnswer(orgId, route.question, route.answer) : route.message
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: result })
      await sendWhatsAppText(orgId, fromPhone, result)
      return
    }
    // Demande hors du rôle d'un commercial (images, vidéos, stratégie, contenu, code) : réponse FIXE, jamais « oui je peux », sans passer par le modèle.
    const outOfRole = detectOutOfRole(clean)
    if (outOfRole) {
      const reply = ownerRefusal(outOfRole)
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }
    // « Tu sais qui je suis ? » : réponse FIXE (il connaît toujours son propriétaire), sans modèle.
    if (!actions.length && detectIdentityQuestion(clean)) {
      const reply = ownerIdentityReply(owner.name, (await settingsOf(orgId)).agentName ?? "", org.name)
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }
    if (!actions.length && GREETING.test(clean)) {
      const firstName = owner.name.split(/\s+/)[0] || owner.name
      // Présentation complète une seule fois (premier message de la discussion) ; ensuite il ne se représente plus.
      const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(agentChatMessage).where(eq(agentChatMessage.chatId, chatId))
      const reply = n === 0 ? ownerGreeting(firstName, (await settingsOf(orgId)).agentName, org.name) : `Salut ${firstName} 👋 Je t'écoute. Dis-moi ce dont tu as besoin.`
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }

    await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
    const history = (await db.select({ role: agentChatMessage.role, content: agentChatMessage.content }).from(agentChatMessage).where(eq(agentChatMessage.chatId, chatId)).orderBy(desc(agentChatMessage.createdAt)).limit(12)).reverse()
    const messages: ChatMessage[] = history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }))
    while (messages.length && messages[0]!.role !== "user") messages.shift()

    const biz = await businessContext(orgId, org.name, "team")

    // Protocole de compréhension : l'Agent ne répond jamais sur un mot qu'il n'a pas compris (vocal mal transcrit, sujet sans rapport).
    // Le LOGICIEL décide : question ciblée, « je n'ai pas compris, répète », ou au 2e échec un exemple de demande.
    const prevAssistant = history.slice(0, -1).reverse().find((m) => m.role === "assistant")
    const understanding = isUnheardVoice(clean)
      ? { level: "incomprehensible" as const, doubt: "", question: "" }
      : await checkOwnerUnderstanding(orgId, { orgName: org.name, company: biz.text, recent: messages.slice(0, -1).map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content ?? "" })), text: clean, voice, pendingClientQuestions: pendingQs.map((q) => q.question) })
    const decision = decideUnderstanding({ u: understanding, previousWasClarification: !!prevAssistant?.content.startsWith(OWNER_CLARIFY_MARK), voice, arabic: hasArabic(clean), audience: "owner" })
    if (decision.action !== "answer") {
      const reply = decision.reply
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await db.update(agentChat).set({ updatedAt: new Date() }).where(eq(agentChat.id, chatId))
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }
    const system = [
      biz.text,
      "",
      chatInstructions({ organizationName: org.name, name: owner.name, currency: org.currency, agentName: (await settingsOf(orgId)).agentName }),
      "",
      UNDERSTANDING_RULES,
      "",
      "- Tu réponds par WhatsApp : reste très court (3-4 lignes au plus), sans mise en forme markdown. Exception : quand tu présentes des prospects après analyze_prospects, donne pour chacun 3 lignes au plus (niveau, pourquoi maintenant, comment le contacter), sans markdown ; un accusé « je vérifie » est déjà parti, donne directement le résultat sans le répéter.",
      "- Termine par « Réponds OUI pour confirmer, ou NON pour annuler. » UNIQUEMENT quand tu viens d'enregistrer une action avec un outil propose_… ; jamais après une simple question (pour une question, pose-la normalement, sans OUI/NON).",
      "- Ici tu parles au propriétaire de l'entreprise, ton collègue, jamais à un client : ne lui présente pas les offres ou les prix de l'entreprise comme si tu essayais de les lui vendre. Les informations « entreprise » ci-dessus te servent à répondre à SES questions et à préparer le travail commercial (prospects à relancer, messages à envoyer aux clients).",
      "- NE TE PRÉSENTE JAMAIS (« Je suis …, le commercial de… ») : le propriétaire te connaît déjà, réponds directement à sa demande.",
    ].join("\n")
    const model = pickModel(clean)
    const ctx = { orgId, userId: owner.userId, userName: owner.name, currency: org.currency, chatId }
    const deterministic = await deterministicCrmAnswer(clean, ctx)
    if (deterministic) {
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: deterministic })
      await db.update(agentChat).set({ updatedAt: new Date() }).where(eq(agentChat.id, chatId))
      await sendWhatsAppText(orgId, fromPhone, deterministic)
      return
    }
    let answer = ""
    // Analyse de prospects : première réponse immédiate (« je vérifie »), le résultat arrive ensuite dans un second message.
    let ackSent = false
    // Une action a-t-elle été enregistrée à ce tour ? Sinon « Réponds OUI pour confirmer » n'a aucun sens et est retiré.
    let actionProposed = false
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const res = await callModel({ orgId, kind: "chat", model, system, messages, tools: CHAT_TOOLS, maxTokens: 768, effort: "low" })
        if (res.stopReason !== "tool_calls" || res.toolCalls.length === 0) {
          answer = res.text
          break
        }
        messages.push({ role: "assistant", content: res.text || null, toolCalls: res.toolCalls })
        if (!ackSent && res.toolCalls.some((tc) => tc.name === "analyze_prospects")) {
          ackSent = true
          try {
            await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: PROSPECT_ACK })
            await sendWhatsAppText(orgId, fromPhone, PROSPECT_ACK)
          } catch (e) {
            console.error("[agent] accusé de réception analyse prospects", e)
          }
        }
        for (const tc of res.toolCalls) {
          try {
            const r = await runChatTool(ctx, tc.name, tc.input)
            if (r.actionId) actionProposed = true
            messages.push({ role: "tool", toolCallId: tc.id, content: r.text })
          } catch (e) {
            messages.push({ role: "tool", toolCallId: tc.id, content: `Erreur : ${e instanceof Error ? e.message : "inconnue"}` })
          }
        }
        if (step === MAX_STEPS - 1) answer = "J'ai besoin de précisions pour continuer."
      }
    } catch (e) {
      answer = e instanceof AgentUnavailable ? e.message : "L'Agent n'a pas pu répondre, réessaie dans un instant."
    }
    // Des questions clients attendent : rappeler comment y répondre explicitement (rien n'est transmis sinon).
    const cleaned = stripOwnerSelfIntro(actionProposed ? answer : stripUnneededConfirm(answer), clean)
    const finalAnswer = cleaned || "…"
    await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: finalAnswer })
    await db.update(agentChat).set({ updatedAt: new Date() }).where(eq(agentChat.id, chatId))
    await sendWhatsAppText(orgId, fromPhone, finalAnswer)
  } catch (e) {
    console.error("[agent] discussion WhatsApp propriétaire", e)
  }
}
