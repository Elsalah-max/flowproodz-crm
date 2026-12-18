import { createServerFn } from "@tanstack/react-start"
import { and, asc, count, desc, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { agentAction, agentChat, agentChatMessage, agentSettings } from "@/db/schema"
import { detectLanguage, MODEL_FAST, MODEL_SMART, REPLY_MODES } from "@/lib/agent-config"
import { detectDeterministicIntent, deterministicReply } from "@/lib/agent-intent"
import { AgentUnavailable, agentQuota, businessContext, callModel, isAgentConfigured } from "./agent-llm"
import { detectOutOfRole, ownerRefusal, stripUnneededConfirm } from "@/lib/role-scope"
import { auditAllowsAutoFor } from "./agent-audit"
import type { ChatMessage } from "./agent-llm"
import { settingsOf } from "./agent-inbox-core"
import { stripOwnerSelfIntro } from "./reply-guard"
import type { ToolCtx } from "./agent-tools"
import { authed } from "./session"
import { auditS } from "./audit"
import { idInput, newId } from "./util"
import { chatInstructions } from "./agent-chat-instructions"
import { canDecideChatAction } from "./owner-decision"

// Discussion avec l'Agent (membres de l'espace) et réglages de son autonomie.

type Session = { organizationId: string; organizationName: string; userId: string; name: string; role: string; plan: string; demo: boolean; currency: string }
const sessionOf = (context: unknown) => (context as { session: Session }).session
const hasAccess = (s: Session) => s.plan === "ia" || s.demo
const agentTools = () => import("./agent-tools")
function assertAccess(s: Session) {
  if (!hasAccess(s)) throw new Error("L'Agent est inclus dans le pack Agent.")
}

/** Questions offertes dans la démo. */
const DEMO_QUESTIONS = 5
export const MAX_STEPS = 6
// Le chat CRM ne doit pas enchaîner six générations locales pour une seule question.
// Deux appels couvrent le cycle outil → réponse finale tout en restant sous le délai HTTP public.
export const MAX_CHAT_STEPS = 2

/** Travail difficile (devis, analyses) : modèle plus puissant ; le reste : modèle rapide et économique. */
export const pickModel = (text: string) => (/devis|analy|strat[ée]g|compar|rapport|pr[ée]vision|plan d'action|proposition commerciale|prospect|relanc|froid|chaud|contacter|appeler/i.test(text) ? MODEL_SMART : MODEL_FAST)

/** Répond directement aux demandes de chiffres exacts afin d'empêcher toute hallucination du modèle. */
export async function deterministicCrmAnswer(text: string, ctx: ToolCtx): Promise<string | null> {
  const q = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  if (!/(combien|nombre|how many|number of)/i.test(q)) return null
  const kind = /\b(prospects?|leads?)\b/i.test(q)
    ? "prospects"
    : /\b(clients?|acheteurs?)\b/i.test(q)
      ? "clients_actifs"
      : /\b(entreprises?|societes?)\b/i.test(q)
        ? "entreprises"
        : /\b(opportunites?|deals?|affaires?)\b/i.test(q)
          ? "opportunites"
          : null
  if (!kind) return null
  const result = await (await agentTools()).runChatTool(ctx, "crm_overview", {})
  let overview: any
  try {
    overview = JSON.parse(result.text)
  } catch {
    return null
  }
  const value = kind === "entreprises" ? overview.entreprises : kind === "opportunites" ? overview.opportunites?.en_cours : overview.contacts?.[kind]
  if (typeof value !== "number") return null
  const french = !/\b(how many|number of)\b/i.test(q)
  if (kind === "prospects") return french ? `Il y a actuellement ${value} prospect${value === 1 ? "" : "s"} dans le CRM.` : `There are currently ${value} prospect${value === 1 ? "" : "s"} in the CRM.`
  if (kind === "clients_actifs") return french ? `Il y a actuellement ${value} client${value === 1 ? "" : "s actifs"} dans le CRM.` : `There are currently ${value} active client${value === 1 ? "" : "s"} in the CRM.`
  if (kind === "entreprises") return french ? `Il y a actuellement ${value} entreprise${value === 1 ? "" : "s"} dans le CRM.` : `There are currently ${value} compan${value === 1 ? "y" : "ies"} in the CRM.`
  return french ? `Il y a actuellement ${value} opportunit${value === 1 ? "é" : "és"} en cours dans le CRM.` : `There are currently ${value} open opportunit${value === 1 ? "y" : "ies"} in the CRM.`
}

export { chatInstructions, ownerGreeting, selfIntro } from "./agent-chat-instructions"

export const listAgentChats = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const s = sessionOf(context)
    if (!hasAccess(s)) return []
    return db
      .select({ id: agentChat.id, title: agentChat.title, updatedAt: agentChat.updatedAt })
      .from(agentChat)
      .where(and(eq(agentChat.organizationId, s.organizationId), eq(agentChat.userId, s.userId)))
      .orderBy(desc(agentChat.updatedAt))
      .limit(30)
  })

export const getAgentChat = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s)
    const [chat] = await db
      .select()
      .from(agentChat)
      .where(and(eq(agentChat.id, data.id), eq(agentChat.organizationId, s.organizationId), eq(agentChat.userId, s.userId)))
      .limit(1)
    if (!chat) throw new Error("Discussion introuvable")
    const messages = await db.select().from(agentChatMessage).where(eq(agentChatMessage.chatId, chat.id)).orderBy(asc(agentChatMessage.createdAt))
    const actions = await db
      .select({ id: agentAction.id, kind: agentAction.kind, summary: agentAction.summary, status: agentAction.status, result: agentAction.result, createdAt: agentAction.createdAt })
      .from(agentAction)
      .where(eq(agentAction.chatId, chat.id))
      .orderBy(asc(agentAction.createdAt))
    return { chat, messages, actions }
  })

export const deleteAgentChat = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    await db.delete(agentChat).where(and(eq(agentChat.id, data.id), eq(agentChat.organizationId, s.organizationId), eq(agentChat.userId, s.userId)))
    return { ok: true }
  })

/** Envoie une question à l'Agent : il consulte le CRM avec ses outils, puis répond (et propose des actions à confirmer). */
export const sendAgentMessage = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ chatId: z.string().min(1).optional(), text: z.string().trim().min(1, "Écrivez votre question").max(4000, "Question trop longue") }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s)
    if (s.demo) {
      const [{ n } = { n: 0 }] = await db
        .select({ n: count() })
        .from(agentChatMessage)
        .innerJoin(agentChat, eq(agentChat.id, agentChatMessage.chatId))
        .where(and(eq(agentChat.organizationId, s.organizationId), eq(agentChatMessage.role, "user")))
      if (n >= DEMO_QUESTIONS) throw new Error(`Démo : ${DEMO_QUESTIONS} questions offertes. Demandez votre accès pour continuer avec votre propre Agent.`)
    }
    let chatId = data.chatId
    if (chatId) {
      const [c] = await db.select({ id: agentChat.id }).from(agentChat).where(and(eq(agentChat.id, chatId), eq(agentChat.organizationId, s.organizationId), eq(agentChat.userId, s.userId))).limit(1)
      if (!c) throw new Error("Discussion introuvable")
    } else {
      chatId = newId()
      await db.insert(agentChat).values({ id: chatId, organizationId: s.organizationId, userId: s.userId, title: data.text.replace(/\s+/g, " ").slice(0, 80) })
    }
    await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "user", content: data.text })

    // Historique en texte seulement (court et stable) : les 12 derniers messages.
    const history = (await db.select({ role: agentChatMessage.role, content: agentChatMessage.content }).from(agentChatMessage).where(eq(agentChatMessage.chatId, chatId)).orderBy(desc(agentChatMessage.createdAt)).limit(12)).reverse()
    const messages: ChatMessage[] = history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }))
    while (messages.length && messages[0]!.role !== "user") messages.shift()

    const biz = await businessContext(s.organizationId, s.organizationName, "team")
    const agentName = (await settingsOf(s.organizationId)).agentName
    const system = `${biz.text}\n\n${chatInstructions({ ...s, agentName })}`
    const model = pickModel(data.text)
    const ctx = { orgId: s.organizationId, userId: s.userId, userName: s.name, currency: s.currency, chatId }
    // Demande hors du rôle d'un commercial : réponse FIXE, sans modèle.
    const outOfRole = detectOutOfRole(data.text)
    const deterministicIntent = outOfRole ? null : detectDeterministicIntent(data.text)
    const firstReply = history.every((m) => m.role !== "assistant")
    const deterministic = deterministicIntent
      ? deterministicReply(deterministicIntent, detectLanguage(data.text).language, { agentName, orgName: s.organizationName, firstReply, role: "crm" })
      : outOfRole
        ? null
        : await deterministicCrmAnswer(data.text, ctx)
    let answer = outOfRole ? ownerRefusal(outOfRole) : deterministic ?? ""
    let actionProposed = false
    if (!answer) {
      try {
        const { CHAT_TOOLS, runChatTool } = await agentTools()
        for (let step = 0; step < MAX_CHAT_STEPS && !answer; step++) {
          // Keep local Qwen responses bounded: long generations on a CPU-only PC
          // can exceed Cloudflare's request window and leave the discussion stuck.
          const res = await callModel({ orgId: s.organizationId, kind: "chat", model, system, messages, tools: CHAT_TOOLS, maxTokens: 512, effort: "low" })
          if (res.stopReason !== "tool_calls" || res.toolCalls.length === 0) {
            answer = res.text
            break
          }
          messages.push({ role: "assistant", content: res.text || null, toolCalls: res.toolCalls })
          for (const tc of res.toolCalls) {
            try {
              const r = await runChatTool(ctx, tc.name, tc.input)
              if (r.actionId) actionProposed = true
              messages.push({ role: "tool", toolCallId: tc.id, content: r.text })
            } catch (e) {
              messages.push({ role: "tool", toolCallId: tc.id, content: `Erreur : ${e instanceof Error ? e.message : "inconnue"}` })
            }
          }
          if (step === MAX_CHAT_STEPS - 1) answer = "J'ai besoin de plus d'étapes pour répondre : pouvez-vous préciser votre demande ?"
        }
      } catch (e) {
        answer = e instanceof AgentUnavailable ? e.message : "L'Agent n'a pas pu répondre. Réessayez dans un instant."
      }
    }
    const cleaned = stripOwnerSelfIntro(actionProposed ? answer : stripUnneededConfirm(answer), data.text)
    await db.insert(agentChatMessage).values({ id: newId(), chatId, role: "assistant", content: cleaned || "…" })
    await db.update(agentChat).set({ updatedAt: new Date() }).where(eq(agentChat.id, chatId))
    return { chatId }
  })

function ownChatAction(s: Session, id: string) {
  const ownChats = db.select({ id: agentChat.id }).from(agentChat)
    .where(and(eq(agentChat.userId, s.userId), eq(agentChat.organizationId, s.organizationId)))
  return and(
    eq(agentAction.id, id),
    eq(agentAction.organizationId, s.organizationId),
    eq(agentAction.source, "chat"),
    inArray(agentAction.chatId, ownChats),
  )
}

/** Confirme une action proposée dans la discussion : elle est exécutée maintenant. */
export const confirmAgentAction = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s)
    const [a] = await db.select().from(agentAction).where(ownChatAction(s, data.id)).limit(1)
    if (!a || a.source !== "chat") throw new Error("Action introuvable")
    if (!canDecideChatAction(s.role, a.kind)) throw new Error("Le propriétaire doit valider cet envoi depuis sa propre discussion.")
    if (a.status !== "pending") throw new Error("Cette action a déjà été traitée.")
    // Réservée avant l'exécution : un double clic n'exécute jamais deux fois.
    const claimed = await db.update(agentAction).set({ status: "running" }).where(and(ownChatAction(s, a.id), eq(agentAction.status, "pending"))).returning({ id: agentAction.id })
    if (!claimed.length) throw new Error("Cette action a déjà été traitée.")
    try {
      const { executeAction } = await agentTools()
      const r = await executeAction(s.organizationId, { id: s.userId, name: s.name, currency: s.currency }, a)
      await db.update(agentAction).set({ status: "done", result: JSON.stringify(r), decidedBy: s.userId, decidedAt: new Date() }).where(eq(agentAction.id, a.id))
      return r
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erreur"
      await db.update(agentAction).set({ status: "failed", result: JSON.stringify({ result: msg }), decidedBy: s.userId, decidedAt: new Date() }).where(eq(agentAction.id, a.id))
      throw new Error(msg)
    }
  })

export const cancelAgentAction = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s)
    const cancelled = await db
      .update(agentAction)
      .set({ status: "cancelled", decidedBy: s.userId, decidedAt: new Date() })
      .where(and(ownChatAction(s, data.id), eq(agentAction.status, "pending")))
      .returning({ id: agentAction.id })
    if (!cancelled.length) throw new Error("Action introuvable ou déjà traitée.")
    return { ok: true }
  })

// ---------------------------------------------------------------------------
// Réglages de l'Agent (autonomie dans l'Inbox) et consommation du mois
// ---------------------------------------------------------------------------

export const getAgentSettings = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const s = sessionOf(context)
    assertAccess(s)
    const pending = await db
      .select({ n: count() })
      .from(agentAction)
      .where(and(eq(agentAction.organizationId, s.organizationId), eq(agentAction.status, "pending"), inArray(agentAction.source, ["inbox"])))
    let demoLeft = 0
    if (s.demo) {
      const [{ n } = { n: 0 }] = await db
        .select({ n: count() })
        .from(agentChatMessage)
        .innerJoin(agentChat, eq(agentChat.id, agentChatMessage.chatId))
        .where(and(eq(agentChat.organizationId, s.organizationId), eq(agentChatMessage.role, "user")))
      demoLeft = Math.max(0, DEMO_QUESTIONS - n)
    }
    return {
      settings: await settingsOf(s.organizationId),
      usage: await agentQuota(s.organizationId),
      canEdit: s.role === "owner" || s.demo,
      keyReady: isAgentConfigured(),
      pendingReplies: pending[0]?.n ?? 0,
      demoLeft,
    }
  })

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure invalide (HH:MM)")
export const saveAgentSettings = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(
    z.object({
      inboxEnabled: z.boolean(),
      replyMode: z.enum(REPLY_MODES),
      offHoursOnly: z.boolean(),
      officeStart: hhmm,
      officeEnd: hhmm,
      officeDays: z.array(z.number().int().min(1).max(7)).max(7),
      maxAutoReplies: z.number().int().min(1, "Au moins 1").max(50, "50 au plus"),
      agentName: z.string().trim().max(40, "40 caractères au plus").optional(),
      ownerWhatsapp: z.string().trim().max(30, "Numéro trop long").optional(),
      /** Activer les réponses automatiques sans audit « prêt » : à ses risques. */
      acknowledgeRisk: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    assertAccess(s)
    if (s.role !== "owner" && !s.demo) throw new Error("Seul le propriétaire de l'espace peut régler l'Agent.")
    if (data.officeEnd <= data.officeStart) throw new Error("La fin des heures de bureau doit être après le début.")
    const { acknowledgeRisk, ...settings } = data
    // Passage au mode automatique : seulement après un audit de fiabilité « prêt » (récent, fiche inchangée depuis), sauf risque accepté.
    if (settings.inboxEnabled && settings.replyMode === "auto") {
      const [cur] = await db.select({ mode: agentSettings.replyMode }).from(agentSettings).where(eq(agentSettings.organizationId, s.organizationId)).limit(1)
      if (cur?.mode !== "auto" && !(await auditAllowsAutoFor(s.organizationId)) && !acknowledgeRisk)
        throw new Error("Avant d'activer les réponses automatiques, lancez l'audit de fiabilité de l'Agent (sur cette page, « Audit de fiabilité ») : il faut un résultat « Prêt », récent, sur une fiche inchangée. Vous pouvez aussi cocher « J'ai compris » pour l'activer à vos risques.")
    }
    const set = { ...settings, agentName: settings.agentName || null, ownerWhatsapp: settings.ownerWhatsapp || null, updatedAt: new Date() }
    await db.insert(agentSettings).values({ organizationId: s.organizationId, ...set }).onConflictDoUpdate({ target: agentSettings.organizationId, set })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "settings.agent", `Réglages de l'Agent : ${data.inboxEnabled ? `réponses ${data.replyMode}` : "désactivé dans l'Inbox"}`)
    return { ok: true }
  })
