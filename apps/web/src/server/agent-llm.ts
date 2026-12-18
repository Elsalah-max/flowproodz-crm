import OpenAI, { toFile } from "openai"
import { and, asc, count, eq, gte, ne } from "drizzle-orm"
import { db } from "@/db"
import { agentDocument, agentProfile, agentUsage, member, organization, user } from "@/db/schema"
import { LANGUAGE_LABELS, SECTOR_LABELS, TONE_LABELS } from "@/lib/agent-profile"
import type { Sector } from "@/lib/agent-profile"
import { MODEL_SMART, costUsd, stripNul } from "@/lib/agent-config"
import { cleanLocalModelOutput, isAnyLlmConfigured, resolveLlmRoute } from "@/lib/llm-routing"
import { charterBlock, parseForbidden } from "@/lib/brand-charter"
import { discountCapPct, offerPromptLines, quoteOnlyNumbers } from "@/lib/offer-rules"
import { newId } from "./util"

// Appels à OpenAI pour l'Agent : clé, limite mensuelle par espace, journal de consommation, contexte de l'entreprise.

export class AgentUnavailable extends Error {}

let client: OpenAI | null = null
let localCache: { key: string; client: OpenAI } | null = null

/** Indique si au moins un moteur IA (OpenAI ou Qwen local) est configuré. */
export function isAgentConfigured(): boolean {
  return isAnyLlmConfigured(process.env)
}

function openai() {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new AgentUnavailable("L'Agent n'est pas encore activé : la clé OpenAI n'est pas configurée.")
  // OPENAI_BASE_URL (facultatif) est lu par le SDK ; utilisé pour les tests.
  // Délai court et peu de tentatives : plusieurs appels s'enchaînent dans une même requête (discussion avec outils),
  // mieux vaut échouer proprement (message clair) que de laisser le serveur web couper la connexion (erreur 504 brute).
  client ??= new OpenAI({ apiKey: key, maxRetries: 1, timeout: 25_000 })
  return client
}

function localLlm(baseUrl: string, apiKey: string, timeoutMs: number) {
  const cacheKey = `${baseUrl}|${apiKey}|${timeoutMs}`
  if (!localCache || localCache.key !== cacheKey) {
    localCache = {
      key: cacheKey,
      client: new OpenAI({ baseURL: baseUrl, apiKey, maxRetries: 0, timeout: timeoutMs }),
    }
  }
  return localCache.client
}

const monthStart = () => {
  const d = new Date()
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
}

/** Appels de l'Agent ce mois-ci et limite de l'espace. */
export async function agentQuota(orgId: string) {
  const [org] = await db.select({ quota: organization.agentQuota }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(agentUsage)
    .where(and(eq(agentUsage.organizationId, orgId), gte(agentUsage.createdAt, monthStart()), ne(agentUsage.kind, "audit")))
  return { used: n, quota: org?.quota ?? 0 }
}

/** Un espace a l'Agent IA (pack avec Agent, ou espace de l'éditeur) : sert à ne jamais facturer d'appel IA (transcription…) à un espace qui n'a pas ce pack. */
export async function orgHasAgent(orgId: string): Promise<boolean> {
  const [org] = await db.select({ plan: organization.plan }).from(organization).where(eq(organization.id, orgId)).limit(1)
  if (!org) return false
  if (org.plan === "ia") return true
  const [admin] = await db.select({ id: user.id }).from(member).innerJoin(user, eq(user.id, member.userId)).where(and(eq(member.organizationId, orgId), eq(member.role, "owner"), eq(user.platformAdmin, true))).limit(1)
  return !!admin
}

/**
 * Transcrit un message vocal (note vocale WhatsApp…) en texte, via l'API audio d'OpenAI. Renvoie "" si l'Agent n'est pas configuré.
 * `vocabulary` : les mots du métier (devis, nom de l'entreprise, offres…) donnés à l'avance, pour qu'un « devis » ne soit pas entendu « 2V ».
 */
export async function transcribeAudio(buffer: ArrayBuffer, mimeType: string, vocabulary?: string): Promise<string> {
  if (!process.env.OPENAI_API_KEY) return ""
  const file = await toFile(buffer, "voice.ogg", { type: mimeType || "audio/ogg" })
  const res = await openai().audio.transcriptions.create({ file, model: "whisper-1", ...(vocabulary ? { prompt: vocabulary.slice(0, 600) } : {}) })
  return res.text.trim()
}

/**
 * Lit le texte d'une image ou d'un PDF scanné (reconnaissance par le modèle). Recopie fidèle, jamais de résumé ni d'ajout.
 * Renvoie "" si le document ne contient aucun texte. Lève AgentUnavailable (clé absente, limite du mois, panne) : le document sera relu plus tard.
 */
export async function transcribeDocument(orgId: string, buf: Buffer, mime: string, name: string): Promise<string> {
  const { used, quota } = await agentQuota(orgId)
  if (used >= quota) throw new AgentUnavailable("Limite mensuelle de l'Agent atteinte : le document sera lu le mois prochain.")
  const data = `data:${mime};base64,${buf.toString("base64")}`
  const part: OpenAI.Chat.Completions.ChatCompletionContentPart =
    mime === "application/pdf" ? { type: "file", file: { filename: name, file_data: data } } : { type: "image_url", image_url: { url: data, detail: "high" } }
  const model = MODEL_SMART
  let res: OpenAI.Chat.Completions.ChatCompletion
  try {
    res = await openai().chat.completions.create(
      {
        model,
        max_completion_tokens: 16_000,
        reasoning_effort: "low",
        messages: [
          {
            role: "system",
            content:
              "Tu recopies le texte d'un document d'entreprise (catalogue, tarifs, conditions, brochure) pour qu'un commercial puisse s'en servir. " +
              "Recopie FIDÈLEMENT tout le texte visible, dans l'ordre, sans résumer, sans reformuler, sans rien ajouter ni deviner. " +
              "Garde exactement les prix, les devises, les unités, les dates et les numéros. Un tableau : une ligne par ligne, colonnes séparées par « | ». " +
              "Un mot ou un chiffre illisible : écris [illisible] à sa place, n'invente jamais. Si le document ne contient aucun texte, réponds exactement : [aucun texte].",
          },
          { role: "user", content: [{ type: "text", text: `Document : ${name}` }, part] },
        ],
      },
      { timeout: 120_000 },
    )
  } catch (e) {
    if (e instanceof OpenAI.APIError) throw new AgentUnavailable(`Lecture du document impossible pour le moment (erreur ${e.status ?? "réseau"}).`)
    throw e
  }
  const u = res.usage
  const usage = { input: u?.prompt_tokens ?? 0, output: u?.completion_tokens ?? 0, cacheRead: u?.prompt_tokens_details?.cached_tokens ?? 0, cacheWrite: 0 }
  await db.insert(agentUsage).values({ id: newId(), organizationId: orgId, kind: "document", model, inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: 0, costUsd: costUsd(model, usage).toFixed(6) })
  const text = stripNul(res.choices[0]?.message?.content ?? "").trim()
  return text === "[aucun texte]" ? "" : text
}

/** Message échangé avec le modèle, dans un format indépendant du fournisseur. */
export type ChatMessage = { role: "user" | "assistant" | "tool"; content: string | null; toolCalls?: ToolCall[]; toolCallId?: string }
export type ToolCall = { id: string; name: string; input: Record<string, unknown> }
export type ToolDef = { name: string; description: string; inputSchema: Record<string, unknown> }

export type CallInput = {
  orgId: string
  kind: string
  model: string
  system: string
  messages: ChatMessage[]
  tools?: ToolDef[]
  maxTokens?: number
  format?: { [key: string]: unknown }
  effort?: "low" | "medium" | "high"
}

export type CallResult = { text: string; toolCalls: ToolCall[]; stopReason: "tool_calls" | "stop" | "length" }

function toOpenAIMessage(m: ChatMessage): OpenAI.Chat.Completions.ChatCompletionMessageParam {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId!, content: m.content ?? "" }
  if (m.role === "assistant" && m.toolCalls?.length)
    return { role: "assistant", content: m.content, tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.input) } })) }
  return { role: m.role, content: m.content ?? "" }
}

const safeParse = (s: string): Record<string, unknown> => {
  try {
    return JSON.parse(s) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Un appel au modèle : vérifie la limite du mois, route vers Qwen local ou OpenAI, enregistre la consommation. */
export async function callModel(input: CallInput): Promise<CallResult> {
  // L'audit de fiabilité est un service de la plateforme : il ne consomme pas le quota mensuel du client (limité à 3 audits par jour).
  const { used, quota } = await agentQuota(input.orgId)
  if (input.kind !== "audit" && used >= quota) throw new AgentUnavailable("Limite mensuelle de l'Agent atteinte pour cet espace. Elle se renouvelle le 1er du mois.")

  const route = resolveLlmRoute(input.model, process.env)
  if (!route) throw new AgentUnavailable("L'Agent n'est pas encore activé : aucun fournisseur IA (OpenAI ou modèle local) n'est configuré.")

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [{ role: "system", content: input.system }, ...input.messages.map(toOpenAIMessage)]
  const tools = input.tools?.length ? input.tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.inputSchema } })) : undefined
  const responseFormat = input.format ? { type: "json_schema" as const, json_schema: { name: "response", schema: input.format, strict: true } } : undefined

  const callOpenAi = (model: string) =>
    openai().chat.completions.create({
      model,
      max_completion_tokens: input.maxTokens ?? 2048,
      messages,
      ...(tools ? { tools } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(input.effort ? { reasoning_effort: input.effort } : {}),
    })

  const callLocal = (baseUrl: string, apiKey: string, model: string, timeoutMs: number, think: boolean) => {
    const body: Record<string, unknown> = {
      model,
      max_tokens: input.maxTokens ?? 2048,
      messages,
      ...(tools ? { tools } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      // Ollama (/v1/chat/completions) utilise reasoning_effort:"none" pour désactiver la réflexion cachée sur Qwen 3/3.5/3.8.
      reasoning_effort: think ? (input.effort ?? "low") : "none",
    }
    return localLlm(baseUrl, apiKey, timeoutMs).chat.completions.create(body as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming)
  }

  let res: OpenAI.Chat.Completions.ChatCompletion
  let usedModel = route.model
  let usedLocal = route.provider === "local"

  if (route.provider === "local" && route.baseUrl) {
    try {
      res = await callLocal(route.baseUrl, route.apiKey, route.model, route.timeoutMs, route.think)
    } catch (localErr) {
      if (route.fallbackOpenAi) {
        const msg = localErr instanceof Error ? localErr.message : String(localErr)
        console.warn(`[agent-llm] Modèle local (${route.model}) indisponible, bascule automatique sur OpenAI (${route.fallbackOpenAi.model}) : ${msg}`)
        usedModel = route.fallbackOpenAi.model
        usedLocal = false
        try {
          res = await callOpenAi(route.fallbackOpenAi.model)
        } catch (e) {
          if (e instanceof OpenAI.AuthenticationError) throw new AgentUnavailable("Clé OpenAI refusée : vérifiez la clé de l'Agent.")
          if (e instanceof OpenAI.RateLimitError) throw new AgentUnavailable("L'Agent est très sollicité en ce moment : réessayez dans une minute.")
          if (e instanceof OpenAI.APIError) throw new AgentUnavailable(`L'Agent n'a pas pu répondre (erreur ${e.status ?? "réseau"}). Réessayez.`)
          throw e
        }
      } else {
        if (localErr instanceof OpenAI.AuthenticationError) throw new AgentUnavailable("Clé du serveur Qwen local refusée : vérifiez LOCAL_LLM_API_KEY.")
        if (localErr instanceof OpenAI.APIError) throw new AgentUnavailable(`Le serveur Qwen local n'a pas pu répondre (erreur ${localErr.status ?? "réseau"}). Vérifiez qu'Ollama et le tunnel sont actifs.`)
        throw new AgentUnavailable("Le serveur Qwen local est injoignable. Vérifiez que votre ordinateur, Ollama et le tunnel sont actifs.")
      }
    }
  } else {
    try {
      res = await callOpenAi(route.model)
    } catch (e) {
      if (e instanceof OpenAI.AuthenticationError) throw new AgentUnavailable("Clé OpenAI refusée : vérifiez la clé de l'Agent.")
      if (e instanceof OpenAI.RateLimitError) throw new AgentUnavailable("L'Agent est très sollicité en ce moment : réessayez dans une minute.")
      if (e instanceof OpenAI.APIError) throw new AgentUnavailable(`L'Agent n'a pas pu répondre (erreur ${e.status ?? "réseau"}). Réessayez.`)
      throw e
    }
  }

  const choice = res.choices[0]
  const msg = choice?.message
  const u = res.usage
  const usage = { input: u?.prompt_tokens ?? 0, output: u?.completion_tokens ?? 0, cacheRead: u?.prompt_tokens_details?.cached_tokens ?? 0, cacheWrite: 0 }
  await db.insert(agentUsage).values({
    id: newId(),
    organizationId: input.orgId,
    kind: input.kind,
    model: usedModel,
    inputTokens: usage.input,
    outputTokens: usage.output,
    cacheReadTokens: usage.cacheRead,
    cacheWriteTokens: usage.cacheWrite,
    costUsd: costUsd(usedModel, usage).toFixed(6),
  })
  if (msg?.refusal) throw new AgentUnavailable("L'Agent a refusé de traiter cette demande.")
  const toolCalls: ToolCall[] = (msg?.tool_calls ?? [])
    .filter((t): t is OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall => t.type === "function")
    .map((t) => ({ id: t.id, name: t.function.name, input: safeParse(t.function.arguments) }))
  const rawContent = msg?.content ?? ""
  const text = usedLocal ? cleanLocalModelOutput(rawContent, !!input.format) : stripNul(rawContent).trim()
  return {
    text,
    toolCalls,
    stopReason: choice?.finish_reason === "tool_calls" ? "tool_calls" : choice?.finish_reason === "length" ? "length" : "stop",
  }
}

/** Ce que l'Agent sait de l'entreprise (fiche validée, offres, FAQ, documents texte). Stable : placé en tête du prompt (mis en cache automatiquement côté fournisseur). */
export async function businessContext(orgId: string, orgName: string, audience: "client" | "team" = "client") {
  const [p] = await db.select().from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  const docs = await db
    .select({ name: agentDocument.name, mime: agentDocument.mime, text: agentDocument.textContent })
    .from(agentDocument)
    .where(eq(agentDocument.organizationId, orgId))
    .orderBy(asc(agentDocument.createdAt))
  const lines: string[] = [`<entreprise nom="${orgName}">`]
  if (p?.sector) lines.push(`Secteur : ${SECTOR_LABELS[p.sector as Sector]?.fr ?? p.sector}`)
  if (p?.tone) lines.push(`Ton à employer : ${TONE_LABELS[p.tone as keyof typeof TONE_LABELS]?.fr ?? p.tone}`)
  if (p?.languages?.length) lines.push(`Langues : ${p.languages.map((l) => LANGUAGE_LABELS[l as keyof typeof LANGUAGE_LABELS]?.fr ?? l).join(", ")}`)
  if (p?.summary && (p.summaryValidatedAt || p.configState !== "a_verifier")) lines.push("", "<fiche>", p.summary, "</fiche>")
  else if (p?.answers) lines.push("", "<reponses>", ...Object.entries(p.answers).map(([k, v]) => `${k} : ${v}`), "</reponses>")
  // Charte de marque (image, mots interdits, formules) : donnée à l'Agent qui parle aux clients, indépendamment de la fiche validée.
  const charter = audience === "client" ? charterBlock(p?.answers ?? {}) : ""
  if (charter) lines.push("", charter)
  const offers = (p?.offers ?? []).filter((o) => o.name)
  if (offers.length) lines.push("", "<offres>", "Les lignes « Règle » sont des PERMISSIONS du propriétaire : elles priment sur tout le reste et tu ne les contournes jamais.", ...offers.flatMap((o) => offerPromptLines(o, audience)), "</offres>")
  const faq = (p?.faq ?? []).filter((f) => f.q && f.a)
  if (faq.length) lines.push("", "<questions_frequentes>", ...faq.map((f) => `Q : ${f.q}\nR : ${f.a}`), "</questions_frequentes>")
  let budget = 30_000
  for (const d of docs) {
    if (d.text && budget > 0) {
      const t = d.text.slice(0, budget)
      budget -= t.length
      lines.push("", `<document nom="${d.name}">`, t, "</document>")
    } else if (d.text) lines.push("", `<document nom="${d.name}">(trop long : non lu au-delà de la limite)</document>`)
    else lines.push("", `<document nom="${d.name}" type="${d.mime}">(${d.text === null ? "lecture en cours" : "aucun texte lisible"} : tu ne connais pas son contenu)</document>`)
  }
  lines.push("</entreprise>")
  return {
    text: lines.join("\n"),
    directOffers: p?.summaryValidatedAt ? offers : [],
    trained: !!p?.summaryValidatedAt,
    quoteNumbers: quoteOnlyNumbers(offers),
    discountCap: discountCapPct(offers),
    forbidden: audience === "client" ? parseForbidden(p?.answers?.brand_forbidden) : ([] as string[]),
  }
}
