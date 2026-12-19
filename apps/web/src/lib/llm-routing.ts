// Routage hybride LLM : modèle local (Qwen via Ollama / vLLM / tunnel) + OpenAI pour les tâches complexes et le secours.
// Module pur (sans accès base ni SDK) : testable seul.

import { MODEL_SMART, PRODUCTION_LOCAL_MODEL, stripNul } from "./agent-config.ts"

export type LlmEnv = Record<string, string | undefined>

export type LlmProvider = "local" | "openai"

export type LlmRoute = {
  provider: LlmProvider
  model: string
  baseUrl?: string
  apiKey: string
  timeoutMs: number
  think: boolean
  /** Si le modèle local échoue (PC éteint, tunnel coupé, timeout), basculer sur OpenAI. */
  fallbackOpenAi: { model: string; apiKey: string } | null
}

const clean = (v: string | undefined) => (v ?? "").trim()

// Production Flowproodz uses one approved local model. Keep the lock tied to
// the named tunnel so local/unit-test routes can still exercise other models.
const normalizeBaseUrl = (url: string) => {
  const u = url.replace(/\/+$/, "")
  return u.endsWith("/v1") ? u : `${u}/v1`
}

/**
 * Le tunnel Flowproodz est le seul endpoint qui force le modèle de production.
 * La comparaison se fait après normalisation pour éviter qu'un slash final ou
 * l'absence de /v1 ne réactive par erreur un autre modèle ou OpenAI.
 */
const isProductionQwenEndpoint = (url: string) => normalizeBaseUrl(url).toLowerCase() === "https://llm.flowproodz.com/v1"

const parseBool = (v: string | undefined, defaultValue: boolean) => {
  const s = clean(v).toLowerCase()
  if (!s) return defaultValue
  if (s === "false" || s === "0" || s === "no" || s === "off") return false
  if (s === "true" || s === "1" || s === "yes" || s === "on") return true
  return defaultValue
}

const parseTimeout = (v: string | undefined, fallback: number) => {
  const n = Number(clean(v))
  return Number.isFinite(n) && n >= 5_000 ? Math.round(n) : fallback
}

/** Indique si au moins un fournisseur IA (OpenAI ou Qwen local) est configuré. */
export function isAnyLlmConfigured(env: LlmEnv = process.env): boolean {
  if (clean(env.OPENAI_API_KEY)) return true
  return Boolean(clean(env.LOCAL_LLM_BASE_URL) && clean(env.LOCAL_LLM_MODEL))
}

/**
 * Décide quel fournisseur et quel modèle utiliser pour un appel :
 * - Tâches courantes (MODEL_FAST) → Qwen local si LOCAL_LLM_BASE_URL + LOCAL_LLM_MODEL sont définis.
 * - Tâches complexes (MODEL_SMART) → OpenAI si OPENAI_API_KEY est définie et que LOCAL_LLM_SMART_MODEL n'est pas forcé ;
 *   sinon Qwen local (LOCAL_LLM_SMART_MODEL ou LOCAL_LLM_MODEL).
 * - Fallback automatique vers OpenAI si le local est indisponible (activé par défaut si OPENAI_API_KEY existe).
 */
export function resolveLlmRoute(requestedModel: string, env: LlmEnv = process.env): LlmRoute | null {
  const openaiKey = clean(env.OPENAI_API_KEY)
  const localUrlRaw = clean(env.LOCAL_LLM_BASE_URL)
  const lockedProduction = isProductionQwenEndpoint(localUrlRaw)
  const localFast = lockedProduction ? PRODUCTION_LOCAL_MODEL : clean(env.LOCAL_LLM_MODEL)
  const localSmart = lockedProduction ? PRODUCTION_LOCAL_MODEL : clean(env.LOCAL_LLM_SMART_MODEL)
  const hasLocal = Boolean(localUrlRaw && localFast)

  const localRoute = (localModel: string): LlmRoute => ({
    provider: "local",
    model: localModel,
    baseUrl: normalizeBaseUrl(localUrlRaw),
    apiKey: clean(env.LOCAL_LLM_API_KEY) || "ollama",
    timeoutMs: parseTimeout(env.LOCAL_LLM_TIMEOUT_MS, 90_000),
    think: parseBool(env.LOCAL_LLM_THINK, false),
    fallbackOpenAi: lockedProduction ? null : openaiKey && parseBool(env.LOCAL_LLM_FALLBACK_OPENAI, true) ? { model: requestedModel, apiKey: openaiKey } : null,
  })

  const openaiRoute = (): LlmRoute => ({
    provider: "openai",
    model: requestedModel,
    apiKey: openaiKey,
    timeoutMs: 25_000,
    think: false,
    fallbackOpenAi: null,
  })

  if (!hasLocal) {
    return openaiKey ? openaiRoute() : null
  }

  // Exécution complexe (MODEL_SMART) : OpenAI prioritaire sauf si LOCAL_LLM_SMART_MODEL est explicitement défini.
  if (requestedModel === MODEL_SMART) {
    if (localSmart) return localRoute(localSmart)
    if (openaiKey) return openaiRoute()
    return localRoute(localFast)
  }

  // Exécution courante (MODEL_FAST ou autre) : Qwen local.
  return localRoute(localFast)
}

/**
 * Nettoie la sortie d'un modèle local (Qwen 3 / 3.5 / 3.8) :
 * - retire les blocs <think>...</think> (ou <think> non fermé en cas de troncature) ;
 * - retire les clôtures markdown ```json ... ``` si du JSON est attendu ;
 * - retire les caractères U+0000 refusés par PostgreSQL.
 */
export function cleanLocalModelOutput(raw: string, expectJson = false): string {
  let text = stripNul(raw)
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "")
  if (/<think>/i.test(text)) {
    text = text.replace(/<think>[\s\S]*$/gi, "")
  }
  text = text.trim()
  if (expectJson) {
    const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
    if (fenced?.[1]) text = fenced[1].trim()
  }
  return text
}
