import { and, asc, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { MODEL_FAST } from "@/lib/agent-config"
import { agentAction, agentChat, agentChatMessage, agentOwnerQuestion, contact, conversation, member, organization, user } from "@/db/schema"
import { AgentUnavailable, businessContext, callModel } from "./agent-llm"
import type { ChatMessage } from "./agent-llm"
import { chatInstructions, MAX_STEPS, pickModel } from "./agent-chat"
import { CHAT_TOOLS, executeAction, runChatTool } from "./agent-tools"
import { sendToChannel } from "./agent-inbox-core"
import { sendWhatsAppText } from "./meta-messaging"
import { newId } from "./util"

// Discussion WhatsApp du propriétaire avec l'Agent : même cerveau que la discussion « Agent » de la CRM
// (lecture du CRM, actions proposées confirmées par OUI/NON), mais côté canal WhatsApp.

const digits = (v: string) => v.replace(/\D/g, "")

/** Les 8 derniers chiffres suffisent à reconnaître un numéro, avec ou sans indicatif (+216…). */
export function matchesOwnerNumber(ownerWhatsapp: string | null | undefined, fromPhone: string) {
  if (!ownerWhatsapp) return false
  const a = digits(ownerWhatsapp)
  const b = digits(fromPhone)
  return a.length >= 8 && b.length >= 8 && a.slice(-8) === b.slice(-8)
}

/** Une seule discussion WhatsApp par espace (aussi visible dans la discussion Agent de la CRM). */
const ownerChatId = (orgId: string) => `wa-owner-${orgId}`

const YES = /^(oui|ok|okay|d'accord|daccord|confirme|confirmer|vas-y|vasy|go|yes|yep)[.!]*$/i
const NO = /^(non|annule|annuler|stop|cancel|no)[.!]*$/i
// Un simple salut : réponse fixe, sans passer par l'IA — un modèle rapide ignore parfois l'instruction
// « ne te comporte jamais en commercial » sur un message aussi trivial, et répond comme à un client.
const GREETING = /^(salut|slt|bonjour|bjr|bsr|hello|hi|coucou|yo|cc)[\s.!?]*$/i

/** Transmet la décision du propriétaire (texte libre) au client qui attend, reformulée dans le ton de l'entreprise. */
async function relayOwnerAnswer(orgId: string, convId: string, question: string, answer: string): Promise<string> {
  const [conv] = await db.select({ channel: conversation.channel, subject: conversation.subject, contactId: conversation.contactId }).from(conversation).where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId))).limit(1)
  if (!conv) return "Cette conversation n'existe plus."
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [c] = conv.contactId
    ? await db.select({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, messengerId: contact.messengerId, instagramId: contact.instagramId }).from(contact).where(eq(contact.id, conv.contactId)).limit(1)
    : []
  const contactName = c ? `${c.firstName} ${c.lastName}`.trim() : "Client"
  let reply = answer.trim()
  try {
    const res = await callModel({
      orgId,
      kind: "chat",
      model: MODEL_FAST,
      effort: "low",
      maxTokens: 300,
      system: `Tu rédiges le message d'un commercial de ${org?.name ?? ""} à envoyer à un client sur ${conv.channel}. Le client avait demandé : "${question}". Le patron vient de trancher : "${answer}". Rédige UNIQUEMENT le message à envoyer au client, dans un style naturel (court, style WhatsApp si c'est WhatsApp), sans jamais dire que c'est le patron qui a décidé. Pas de guillemets, pas de markdown, juste le message.`,
      messages: [{ role: "user", content: "Rédige le message." }],
    })
    if (res.text.trim()) reply = res.text.trim()
  } catch {
    // échec de reformulation : on transmet la réponse brute du propriétaire plutôt que de bloquer
  }
  const sent = await sendToChannel(orgId, convId, { channel: conv.channel, contactEmail: c?.email ?? null, contactPhone: c?.phone ?? null, contactSocial: { messenger: c?.messengerId ?? null, instagram: c?.instagramId ?? null } }, org?.name ?? "", conv.subject, reply)
  if (!sent) return `Je n'ai pas pu transmettre à ${contactName} (canal indisponible). Réponds-lui toi-même dans la CRM : « ${reply} »`
  return `Transmis à ${contactName}.`
}

/** Message WhatsApp reçu du numéro du propriétaire : jamais traité comme un prospect. Ne lève jamais d'erreur. */
export async function handleOwnerWhatsAppMessage(orgId: string, fromPhone: string, text: string) {
  try {
    if (!process.env.OPENAI_API_KEY) return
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

    // Une action en attente de confirmation : un oui/non la tranche directement, sans repasser par le modèle.
    const [pending] = await db
      .select()
      .from(agentAction)
      .where(and(eq(agentAction.chatId, chatId), eq(agentAction.status, "pending")))
      .orderBy(desc(agentAction.createdAt))
      .limit(1)
    const clean = text.trim()
    if (pending && YES.test(clean)) {
      const claimed = await db.update(agentAction).set({ status: "running" }).where(and(eq(agentAction.id, pending.id), eq(agentAction.status, "pending"))).returning({ id: agentAction.id })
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
    if (pending && NO.test(clean)) {
      await db.update(agentAction).set({ status: "cancelled", decidedBy: owner.userId, decidedAt: new Date() }).where(and(eq(agentAction.id, pending.id), eq(agentAction.status, "pending")))
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: "Annulé." })
      await sendWhatsAppText(orgId, fromPhone, "Annulé.")
      return
    }
    if (!pending && !GREETING.test(clean)) {
      const [pendingQ] = await db
        .select({ id: agentOwnerQuestion.id, conversationId: agentOwnerQuestion.conversationId, question: agentOwnerQuestion.question })
        .from(agentOwnerQuestion)
        .where(and(eq(agentOwnerQuestion.organizationId, orgId), eq(agentOwnerQuestion.status, "pending")))
        // La plus ancienne d'abord (FIFO) : si plusieurs clients attendent une décision, le propriétaire répond
        // forcément à celle qu'il a vue en premier dans la discussion WhatsApp, pas à la dernière arrivée.
        .orderBy(asc(agentOwnerQuestion.createdAt))
        .limit(1)
      if (pendingQ) {
        const claimed = await db.update(agentOwnerQuestion).set({ status: "answered", answeredAt: new Date() }).where(and(eq(agentOwnerQuestion.id, pendingQ.id), eq(agentOwnerQuestion.status, "pending"))).returning({ id: agentOwnerQuestion.id })
        if (claimed.length) {
          const result = await relayOwnerAnswer(orgId, pendingQ.conversationId, pendingQ.question, text)
          await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
          await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: result })
          await sendWhatsAppText(orgId, fromPhone, result)
          return
        }
      }
    }
    if (!pending && GREETING.test(clean)) {
      const firstName = owner.name.split(/\s+/)[0] || owner.name
      const reply = `Salut ${firstName} 👋 Je suis ton assistant interne, branché sur la CRM — pas un commercial. Demande-moi par ex. « où en est [nom] ? », ou dis-moi « j'ai appelé [nom], crée l'opportunité ».`
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
      await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: reply })
      await sendWhatsAppText(orgId, fromPhone, reply)
      return
    }

    await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: text })
    const history = (await db.select({ role: agentChatMessage.role, content: agentChatMessage.content }).from(agentChatMessage).where(eq(agentChatMessage.chatId, chatId)).orderBy(desc(agentChatMessage.createdAt)).limit(12)).reverse()
    const messages: ChatMessage[] = history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }))
    while (messages.length && messages[0]!.role !== "user") messages.shift()
    const isFirstMessage = history.length <= 1

    const biz = await businessContext(orgId, org.name)
    const system = [
      biz.text,
      "",
      chatInstructions({ organizationName: org.name, name: owner.name, currency: org.currency }),
      "",
      "- Tu réponds par WhatsApp : reste très court (3-4 lignes au plus), sans mise en forme markdown.",
      "- Pour toute action proposée, termine par « Réponds OUI pour confirmer, ou NON pour annuler. »",
      "- Ici tu parles UNIQUEMENT au propriétaire de l'entreprise, jamais à un client : ne te présente jamais comme un commercial, ne propose jamais une offre ou un prix comme si tu vendais quelque chose. Les informations « entreprise » ci-dessus servent seulement à répondre à SES questions sur son business, pas à t'en servir pour te comporter en vendeur.",
      isFirstMessage
        ? "- C'est le tout premier message de cette discussion : avant de répondre à sa demande (s'il y en a une), présente-toi en une phrase comme son assistant interne branché sur la CRM (pas un commercial), avec 1-2 exemples concrets de ce qu'il peut te demander (ex. « où en est [contact] ? », « j'ai appelé [contact], crée l'opportunité »)."
        : "",
    ].join("\n")
    const model = pickModel(text)
    const ctx = { orgId, userId: owner.userId, userName: owner.name, currency: org.currency, chatId }
    let answer = ""
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const res = await callModel({ orgId, kind: "chat", model, system, messages, tools: CHAT_TOOLS, maxTokens: 1024, effort: "low" })
        if (res.stopReason !== "tool_calls" || res.toolCalls.length === 0) {
          answer = res.text
          break
        }
        messages.push({ role: "assistant", content: res.text || null, toolCalls: res.toolCalls })
        for (const tc of res.toolCalls) {
          try {
            const r = await runChatTool(ctx, tc.name, tc.input)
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
    await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: answer || "…" })
    await db.update(agentChat).set({ updatedAt: new Date() }).where(eq(agentChat.id, chatId))
    await sendWhatsAppText(orgId, fromPhone, answer || "…")
  } catch (e) {
    console.error("[agent] discussion WhatsApp propriétaire", e)
  }
}
