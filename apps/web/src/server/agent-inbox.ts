import { createServerFn } from "@tanstack/react-start"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { agentAction, conversation } from "@/db/schema"
import { AgentUnavailable } from "./agent-llm"
import { draftReply } from "./agent-inbox-core"
import { decideTopic, decideUnderstanding, hasArabic, isUnheardVoice, isVoice, stripVoice } from "@/lib/understanding"
import { authed } from "./session"
import { idInput } from "./util"

// Fonctions de l'Agent appelées depuis l'Inbox (navigateur) ; la logique est dans agent-inbox-core.

type Session = { organizationId: string; userId: string; plan: string; demo: boolean }
const sessionOf = (context: unknown) => (context as { session: Session }).session

/** « Proposer une réponse » : l'Agent rédige, l'humain relit et envoie. */
export const suggestAgentReply = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ conversationId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    if (s.plan !== "ia" && !s.demo) throw new Error("L'Agent est inclus dans le pack Agent.")
    try {
      const d = await draftReply(s.organizationId, data.conversationId, "suggest")
      // Protocole de compréhension : message pas compris → la proposition est une question de précision, jamais une réponse devinée.
      const decision = decideUnderstanding({ u: d.understanding, previousWasClarification: false, voice: isVoice(d.lastCustomerRaw) || isUnheardVoice(d.lastCustomerRaw), arabic: hasArabic(stripVoice(d.lastCustomerRaw)), audience: "client", language: d.language })
      if (decision.action !== "answer") return { reply: decision.reply, handoff: false, reason: "" }
      // Même tri que pour une réponse automatique : ce message est-il pour notre entreprise ?
      const lastText = stripVoice(d.lastCustomerRaw)
      const topic = decideTopic({ topic: d.topic, evidenceOk: d.evidenceOk, knownClient: d.knownClient, modelDeferred: !!d.askOwner || d.handoff, arabic: hasArabic(lastText), language: d.language, customerText: lastText, org: "", activity: d.activity, subjectInFiche: d.subjectInFiche, recruitment: d.recruitment })
      if (topic.action === "silent") return { reply: "", handoff: true, reason: topic.note }
      if (topic.action === "not_sold" || topic.action === "check_owner") return { reply: topic.reply, handoff: false, reason: "" }
      return { reply: d.reply, handoff: d.handoff, reason: d.reason }
    } catch (e) {
      if (e instanceof AgentUnavailable) throw new Error(e.message)
      throw e
    }
  })

/** La réponse proposée a été utilisée (envoyée par un humain) ou ignorée. */
export const resolveAgentReply = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput.extend({ used: z.boolean() }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    await db
      .update(agentAction)
      .set({ status: data.used ? "done" : "cancelled", decidedBy: s.userId, decidedAt: new Date() })
      .where(and(eq(agentAction.id, data.id), eq(agentAction.organizationId, s.organizationId), eq(agentAction.status, "pending")))
    return { ok: true }
  })

/** Mettre l'Agent en pause (ou le relancer) pour une conversation. */
export const setConversationAgent = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ conversationId: z.string().min(1), paused: z.boolean() }))
  .handler(async ({ data, context }) => {
    const s = sessionOf(context)
    await db
      .update(conversation)
      .set({ agentPaused: data.paused, ...(data.paused ? {} : { agentStreak: 0 }) })
      .where(and(eq(conversation.id, data.conversationId), eq(conversation.organizationId, s.organizationId)))
    return { ok: true }
  })
