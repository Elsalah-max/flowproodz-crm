import Anthropic from "@anthropic-ai/sdk"
import { and, asc, count, eq, gte } from "drizzle-orm"
import { db } from "@/db"
import { agentDocument, agentProfile, agentUsage, organization } from "@/db/schema"
import { LANGUAGE_LABELS, SECTOR_LABELS, TONE_LABELS } from "@/lib/agent-profile"
import type { Sector } from "@/lib/agent-profile"
import { costUsd } from "@/lib/agent-config"
import { newId } from "./util"

// Appels à Claude pour l'Agent : clé, limite mensuelle par espace, journal de consommation, contexte de l'entreprise.

export class AgentUnavailable extends Error {}

let client: Anthropic | null = null
function anthropic() {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) throw new AgentUnavailable("L'Agent n'est pas encore activé : la clé Anthropic n'est pas configurée.")
  // ANTHROPIC_BASE_URL (facultatif) est lu par le SDK ; utilisé pour les tests.
  client ??= new Anthropic({ apiKey: key, maxRetries: 2, timeout: 60_000 })
  return client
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
    .where(and(eq(agentUsage.organizationId, orgId), gte(agentUsage.createdAt, monthStart())))
  return { used: n, quota: org?.quota ?? 0 }
}

export type CallInput = {
  orgId: string
  kind: string
  model: string
  system: string
  messages: Anthropic.MessageParam[]
  tools?: Anthropic.Tool[]
  maxTokens?: number
  format?: { [key: string]: unknown }
  effort?: "low" | "medium" | "high"
}

/** Un appel à Claude : vérifie la limite du mois, met en cache le début stable du prompt, enregistre la consommation. */
export async function callClaude(input: CallInput): Promise<Anthropic.Message> {
  const { used, quota } = await agentQuota(input.orgId)
  if (used >= quota) throw new AgentUnavailable("Limite mensuelle de l'Agent atteinte pour cet espace. Elle se renouvelle le 1er du mois.")
  let res: Anthropic.Message
  try {
    res = await anthropic().messages.create({
      model: input.model,
      max_tokens: input.maxTokens ?? 2048,
      // Le contexte de l'entreprise (identique d'un appel à l'autre) est relu depuis le cache : bien moins cher.
      cache_control: { type: "ephemeral" },
      system: input.system,
      messages: input.messages,
      ...(input.tools?.length ? { tools: input.tools } : {}),
      ...(input.format || input.effort
        ? { output_config: { ...(input.format ? { format: { type: "json_schema" as const, schema: input.format } } : {}), ...(input.effort ? { effort: input.effort } : {}) } }
        : {}),
    })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AgentUnavailable("Clé Anthropic refusée : vérifiez la clé de l'Agent.")
    if (e instanceof Anthropic.RateLimitError) throw new AgentUnavailable("L'Agent est très sollicité en ce moment : réessayez dans une minute.")
    if (e instanceof Anthropic.APIError) throw new AgentUnavailable(`L'Agent n'a pas pu répondre (erreur ${e.status ?? "réseau"}). Réessayez.`)
    throw e
  }
  const u = res.usage
  const usage = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
  await db.insert(agentUsage).values({
    id: newId(),
    organizationId: input.orgId,
    kind: input.kind,
    model: input.model,
    inputTokens: usage.input,
    outputTokens: usage.output,
    cacheReadTokens: usage.cacheRead,
    cacheWriteTokens: usage.cacheWrite,
    costUsd: costUsd(input.model, usage).toFixed(6),
  })
  if (res.stop_reason === "refusal") throw new AgentUnavailable("L'Agent a refusé de traiter cette demande.")
  return res
}

export const textOf = (m: Anthropic.Message) =>
  m.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim()

/** Ce que l'Agent sait de l'entreprise (fiche validée, offres, FAQ, documents texte). Stable : mis en cache. */
export async function businessContext(orgId: string, orgName: string) {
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
  if (p?.summary) lines.push("", "<fiche>", p.summary, "</fiche>")
  else if (p?.answers) lines.push("", "<reponses>", ...Object.entries(p.answers).map(([k, v]) => `${k} : ${v}`), "</reponses>")
  const offers = (p?.offers ?? []).filter((o) => o.name)
  if (offers.length) lines.push("", "<offres>", ...offers.map((o) => `- ${o.name}${o.price ? ` — ${o.price}` : ""}${o.description ? ` : ${o.description}` : ""}`), "</offres>")
  const faq = (p?.faq ?? []).filter((f) => f.q && f.a)
  if (faq.length) lines.push("", "<questions_frequentes>", ...faq.map((f) => `Q : ${f.q}\nR : ${f.a}`), "</questions_frequentes>")
  let budget = 30_000
  for (const d of docs) {
    if (d.text && budget > 0) {
      const t = d.text.slice(0, budget)
      budget -= t.length
      lines.push("", `<document nom="${d.name}">`, t, "</document>")
    } else lines.push("", `<document nom="${d.name}" type="${d.mime}">(document fourni, non lu automatiquement)</document>`)
  }
  lines.push("</entreprise>")
  return { text: lines.join("\n"), trained: !!p?.summaryValidatedAt }
}
