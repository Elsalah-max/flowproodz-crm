// Lancer : node --test src/lib/llm-routing.test.ts   (depuis apps/web)
import assert from "node:assert/strict"
import { test } from "node:test"
import { MODEL_FAST, MODEL_SMART, PRODUCTION_LOCAL_MODEL, costUsd } from "./agent-config.ts"
import { cleanLocalModelOutput, isAnyLlmConfigured, resolveLlmRoute } from "./llm-routing.ts"

test("Sans variable locale : comportement 100 % OpenAI identique", () => {
  const env = { OPENAI_API_KEY: "sk-test" }
  assert.equal(isAnyLlmConfigured(env), true)
  const fast = resolveLlmRoute(MODEL_FAST, env)
  assert.equal(fast?.provider, "openai")
  assert.equal(fast?.model, MODEL_FAST)
  assert.equal(fast?.fallbackOpenAi, null)

  const smart = resolveLlmRoute(MODEL_SMART, env)
  assert.equal(smart?.provider, "openai")
  assert.equal(smart?.model, MODEL_SMART)
})

test("Mode hybride (Qwen local + OpenAI pour le complexe) : FAST → Qwen local, SMART → OpenAI", () => {
  const env = {
    OPENAI_API_KEY: "sk-test",
    LOCAL_LLM_BASE_URL: "https://llm-dev.flowproodz.com",
    LOCAL_LLM_MODEL: "qwen3.5:9b-32k",
    LOCAL_LLM_API_KEY: "mon-secret",
  }
  assert.equal(isAnyLlmConfigured(env), true)

  const fast = resolveLlmRoute(MODEL_FAST, env)
  assert.equal(fast?.provider, "local")
  assert.equal(fast?.model, "qwen3.5:9b-32k")
  assert.equal(fast?.baseUrl, "https://llm-dev.flowproodz.com/v1")
  assert.equal(fast?.apiKey, "mon-secret")
  assert.equal(fast?.timeoutMs, 90_000)
  assert.equal(fast?.think, false)
  assert.deepEqual(fast?.fallbackOpenAi, { model: MODEL_FAST, apiKey: "sk-test" })

  const smart = resolveLlmRoute(MODEL_SMART, env)
  assert.equal(smart?.provider, "openai")
  assert.equal(smart?.model, MODEL_SMART)
})

test("Tunnel Flowproodz : FAST et SMART sont toujours verrouillés sur qwen3.5:9b-16k", () => {
  for (const baseUrl of ["https://llm.flowproodz.com", "https://llm.flowproodz.com/", "https://llm.flowproodz.com/v1/"]) {
    const env = {
      OPENAI_API_KEY: "sk-test",
      LOCAL_LLM_BASE_URL: baseUrl,
      LOCAL_LLM_MODEL: "qwen3.5:9b",
      LOCAL_LLM_SMART_MODEL: "gpt-5",
      LOCAL_LLM_API_KEY: "mon-secret",
    }
    const fast = resolveLlmRoute(MODEL_FAST, env)
    const smart = resolveLlmRoute(MODEL_SMART, env)
    assert.equal(fast?.provider, "local")
    assert.equal(smart?.provider, "local")
    assert.equal(fast?.model, PRODUCTION_LOCAL_MODEL)
    assert.equal(smart?.model, PRODUCTION_LOCAL_MODEL)
    assert.equal(fast?.fallbackOpenAi, null)
    assert.equal(smart?.fallbackOpenAi, null)
  }
})

test("Mode 100 % Qwen local (sans clé OpenAI) : FAST et SMART passent en local sans fallback", () => {
  const env = {
    LOCAL_LLM_BASE_URL: "http://127.0.0.1:11434/v1/",
    LOCAL_LLM_MODEL: "qwen3.8:27b",
  }
  assert.equal(isAnyLlmConfigured(env), true)

  const fast = resolveLlmRoute(MODEL_FAST, env)
  assert.equal(fast?.provider, "local")
  assert.equal(fast?.baseUrl, "http://127.0.0.1:11434/v1")
  assert.equal(fast?.apiKey, "ollama")
  assert.equal(fast?.fallbackOpenAi, null)

  const smart = resolveLlmRoute(MODEL_SMART, env)
  assert.equal(smart?.provider, "local")
  assert.equal(smart?.model, "qwen3.8:27b")
})

test("LOCAL_LLM_SMART_MODEL force aussi le complexe en local (avec fallback OpenAI si clé présente)", () => {
  const env = {
    OPENAI_API_KEY: "sk-test",
    LOCAL_LLM_BASE_URL: "http://127.0.0.1:11434",
    LOCAL_LLM_MODEL: "qwen3.5:9b-32k",
    LOCAL_LLM_SMART_MODEL: "qwen3.8:27b",
    LOCAL_LLM_FALLBACK_OPENAI: "false",
  }
  const smart = resolveLlmRoute(MODEL_SMART, env)
  assert.equal(smart?.provider, "local")
  assert.equal(smart?.model, "qwen3.8:27b")
  assert.equal(smart?.fallbackOpenAi, null)
})

test("cleanLocalModelOutput retire <think> et les clôtures ```json", () => {
  assert.equal(cleanLocalModelOutput("<think>réflexion interne</think>\nBonjour !"), "Bonjour !")
  assert.equal(cleanLocalModelOutput('<think>hmm</think>\n```json\n{"action":"reply","text":"Salut"}\n```', true), '{"action":"reply","text":"Salut"}')
  assert.equal(cleanLocalModelOutput('{"ok":true}\u0000', true), '{"ok":true}')
})

test("costUsd renvoie 0 pour un modèle local Qwen", () => {
  assert.equal(costUsd("qwen3.5:9b-32k", { input: 10000, output: 1000, cacheRead: 0, cacheWrite: 0 }), 0)
  assert.equal(costUsd("qwen3.8:27b", { input: 10000, output: 1000, cacheRead: 0, cacheWrite: 0 }), 0)
  assert.ok(costUsd(MODEL_FAST, { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }) > 0)
})
