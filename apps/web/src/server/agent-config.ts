// FONCTIONS SERVEUR de la configuration conversationnelle : vérification d'accès puis appel du métier.
// AUCUNE fonction ordinaire exportée ici : le métier vit dans agent-config-run.ts. Sinon le build enverrait du code
// serveur (base de données, clé OpenAI) au navigateur (voir scripts/check-client-bundle.mjs).

import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { assertEdit, hasAccess, target } from "./agent-access"
import type { AgentSession } from "./agent-access"
import { authed } from "./session"
import type { Actor } from "./agent-config-run"
import {
  completeReview,
  configHistory,
  configRecap,
  configWorkspace,
  activateConfig,
  archiveConfig,
  generateScenarios,
  reopenConfig,
  resetConfigConversation,
  reviewStatus,
  runConfigTurn,
  saveConfigField,
  skipConfigQuestion,
  snoozeReview,
  updateScenario,
  validateConfig,
} from "./agent-config-run"

type Session = AgentSession & { name?: string }
const actorOf = (s: Session): Actor => ({
  organizationId: s.organizationId,
  organizationName: s.organizationName,
  userId: s.userId,
  name: s.name ?? "",
  mailLang: s.mailLang ?? "fr",
  demo: s.demo,
})

// Fonctions serveur : vérification d'accès, puis appel du métier ci-dessus.
// L'isolation par entreprise est garantie par `target()` (session) et par chaque requête filtrée sur organization_id.
// ---------------------------------------------------------------------------

const orgParam = z.object({ org: z.string().max(64).optional() }).optional()
const orgInput = z.object({ org: z.string().max(64).optional() })

export const getAgentConfigWorkspace = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(orgParam)
  .handler(async ({ data: input, context }) => {
    const s = (await target(context, input?.org)) as Session
    if (!hasAccess(s)) return { access: false as const }
    return { access: true as const, canEdit: s.role === "owner" || s.demo, ...(await configWorkspace(actorOf(s))) }
  })

export const sendAgentConfigMessage = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ text: z.string().trim().min(1, "Écrivez votre réponse").max(4000, "Message trop long") }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return runConfigTurn(actorOf(s), data.text)
  })

export const skipAgentConfigQuestion = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ key: z.string().min(1).max(60) }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return skipConfigQuestion(actorOf(s), data.key)
  })

export const saveAgentConfigField = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ key: z.string().min(1).max(60), value: z.string().max(3000) }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return saveConfigField(actorOf(s), data.key, data.value)
  })

export const getAgentConfigRecap = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(orgParam)
  .handler(async ({ data: input, context }) => {
    const s = (await target(context, input?.org)) as Session
    if (!hasAccess(s)) return { access: false as const }
    return { access: true as const, ...(await configRecap(actorOf(s))) }
  })

export const validateAgentConfig = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ summary: z.string().max(8000).optional() }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return validateConfig(actorOf(s), data.summary)
  })

export const activateAgentConfig = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput)
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return activateConfig(actorOf(s))
  })

export const archiveAgentConfig = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput)
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return archiveConfig(actorOf(s))
  })

export const reopenAgentConfig = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput)
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return reopenConfig(actorOf(s))
  })

export const getAgentReview = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(orgParam)
  .handler(async ({ data: input, context }) => {
    const s = (await target(context, input?.org)) as Session
    if (!hasAccess(s)) return { access: false as const }
    return { access: true as const, ...(await reviewStatus(actorOf(s))) }
  })

export const snoozeAgentReview = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ days: z.number().int().min(1).max(90).optional() }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return snoozeReview(actorOf(s), data.days)
  })

export const completeAgentReview = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ answers: z.record(z.string().max(40), z.string().max(2000)).optional() }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return completeReview(actorOf(s), data.answers ?? {})
  })

export const generateAgentScenarios = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput)
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return generateScenarios(actorOf(s))
  })

export const updateAgentScenario = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput.extend({ id: z.string().min(1).max(64), expected: z.string().max(2000).optional(), status: z.enum(["proposed", "approved", "rejected"]).optional() }))
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return updateScenario(actorOf(s), { id: data.id, expected: data.expected, status: data.status })
  })

export const getAgentConfigHistory = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(orgParam)
  .handler(async ({ data: input, context }) => {
    const s = (await target(context, input?.org)) as Session
    if (!hasAccess(s)) return { access: false as const, changes: [] }
    return { access: true as const, changes: await configHistory(actorOf(s)) }
  })

export const resetAgentConfigConversation = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(orgInput)
  .handler(async ({ data, context }) => {
    const s = (await target(context, data.org)) as Session
    assertEdit(s)
    return resetConfigConversation(actorOf(s))
  })
