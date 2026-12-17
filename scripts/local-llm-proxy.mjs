// Proxy sécurisé devant Ollama pour exposer Qwen à Flowproodz en ligne via un tunnel (Cloudflare Tunnel, Tailscale…).
// Aucune dépendance externe : Node 20+ suffit.
//
// Sécurité :
//   - N'expose QUE /healthz (vérification), GET /v1/models et POST /v1/chat/completions.
//   - Bloque toutes les routes d'administration Ollama (/api/pull, /api/delete, etc.).
//   - Exige un en-tête Authorization: Bearer <LOCAL_LLM_API_KEY> vérifié en temps constant.
//
// Utilisation :
//   LOCAL_LLM_API_KEY="ma-cle-secrete-longue" node scripts/local-llm-proxy.mjs

import { timingSafeEqual } from "node:crypto"
import http from "node:http"

const PORT = Number(process.env.LOCAL_LLM_PROXY_PORT || 11435)
const HOST = process.env.LOCAL_LLM_PROXY_HOST || "127.0.0.1"
const OLLAMA_URL = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "")
const API_KEY = (process.env.LOCAL_LLM_API_KEY || "").trim()

if (!API_KEY || API_KEY.length < 16) {
  console.error("Erreur : définissez LOCAL_LLM_API_KEY (au moins 16 caractères) avant de lancer le proxy.")
  console.error('Exemple PowerShell : $env:LOCAL_LLM_API_KEY = "fpz_qwen_..." ; node scripts/local-llm-proxy.mjs')
  process.exit(1)
}

const expectedBuf = Buffer.from(`Bearer ${API_KEY}`, "utf8")

function isAuthorized(req) {
  const auth = typeof req.headers.authorization === "string" ? req.headers.authorization : ""
  const gotBuf = Buffer.from(auth, "utf8")
  if (gotBuf.length !== expectedBuf.length) return false
  return timingSafeEqual(gotBuf, expectedBuf)
}

const ALLOWED = new Set(["GET /v1/models", "POST /v1/chat/completions"])

const server = http.createServer(async (req, res) => {
  const method = req.method || "GET"
  const path = (req.url || "/").split("?")[0]

  if (method === "GET" && path === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify({ ok: true, upstream: OLLAMA_URL }))
    return
  }

  if (!ALLOWED.has(`${method} ${path}`)) {
    res.writeHead(404, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: { message: "Route non autorisée par le proxy Flowproodz." } }))
    return
  }

  if (!isAuthorized(req)) {
    res.writeHead(401, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: { message: "Clé Bearer invalide ou absente." } }))
    return
  }

  try {
    const t0 = Date.now()
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? Buffer.concat(chunks) : undefined

    // Qwen 3 peut entrer en mode "thinking" si le client envoie une option
    // inconnue ou contradictoire. Pour l'Agent CRM, cela consomme le délai
    // Cloudflare avant même qu'une réponse utile soit produite. Le proxy est
    // l'autorité locale : on force donc le mode réponse directe.
    let upstreamBody = body
    if (method === "POST" && path === "/v1/chat/completions" && body) {
      try {
        const payload = JSON.parse(body.toString("utf8"))
        payload.reasoning_effort = "none"
        payload.think = false
        upstreamBody = Buffer.from(JSON.stringify(payload), "utf8")
      } catch {
        // Ollama renverra lui-même une erreur JSON si la requête est invalide.
      }
    }

    const upstream = await fetch(`${OLLAMA_URL}${path}`, {
      method,
      headers: {
        "content-type": req.headers["content-type"] || "application/json",
      },
      body: method === "POST" ? upstreamBody : undefined,
      signal: AbortSignal.timeout(180_000),
    })

    const text = await upstream.text()
    const ms = Date.now() - t0
    console.log(`[local-llm-proxy] ${new Date().toLocaleTimeString("fr-FR")} ${method} ${path} → HTTP ${upstream.status} (${(ms / 1000).toFixed(1)}s)`)
    res.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") || "application/json",
    })
    res.end(text)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[local-llm-proxy] Erreur vers Ollama (${OLLAMA_URL}) : ${message}`)
    res.writeHead(502, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: { message: `Ollama injoignable : ${message}` } }))
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[local-llm-proxy] Actif sur http://${HOST}:${PORT} → Ollama ${OLLAMA_URL}`)
  console.log("[local-llm-proxy] Routes autorisées : GET /healthz, GET /v1/models, POST /v1/chat/completions")
})
