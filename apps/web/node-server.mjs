// Serveur de production : fichiers statiques + rendu serveur + fonctions serveur.
import "./instrument.mjs"
// Hostinger peut lancer node-server.mjs directement sans passer par le script
// npm "start". Les migrations doivent donc être exécutées ici, avant le
// chargement de l'application et de ses requêtes SQL.
await import("./scripts/migrate.mjs")
import * as Sentry from "@sentry/node"
import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { serve } from "srvx"
import { serveStatic } from "srvx/static"
import app from "./dist/server/server.js"

const port = Number(process.env.PORT || 3000)

// Secret interne si aucun CRON_SECRET externe n'est défini : permet au planificateur intégré de lancer la tournée de 08h00 (heure de Tunis).
if (!process.env.CRON_SECRET) {
  process.env.CRON_SECRET = randomBytes(24).toString("hex")
}

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://www.googletagmanager.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
}

// Pour les agents : version Markdown de l'accueil (le contenu de llms.txt) quand ils demandent « Accept: text/markdown ».
const HOME_MARKDOWN = (() => {
  try {
    return readFileSync(fileURLToPath(new URL("./dist/client/llms.txt", import.meta.url)), "utf8")
  } catch {
    return null
  }
})()
const HOME_LINKS = '</llms.txt>; rel="llms-txt", </llms.txt>; rel="alternate"; type="text/markdown", </.well-known/mcp/server-card.json>; rel="mcp-server-card"; type="application/json"'

// Carte du serveur MCP du CRM (SEP-1649) : ce qu'un agent doit savoir pour s'y connecter. Le serveur lui-même est /api/mcp.
const MCP_SERVER_CARD = {
  name: "flowproodz-crm",
  title: "Flowproodz CRM",
  version: "1.0.0",
  description: "Outils du CRM Flowproodz d'une entreprise : contacts, notes, entreprises, opportunités, activités, factures (lecture) et conversations de l'Inbox.",
  protocolVersion: "2025-06-18",
  serverInfo: { name: "flowproodz-crm", title: "Flowproodz CRM", version: "1.0.0" },
  endpoint: "https://flowproodz.com/api/mcp",
  transport: { type: "streamable-http", endpoint: "https://flowproodz.com/api/mcp" },
  capabilities: { tools: { listChanged: false } },
  authentication: { required: true, schemes: ["bearer"], description: "Clé d'API d'un espace client Flowproodz (fp_…), créée dans Intégrations > API. Pack IA requis." },
  documentationUrl: "https://flowproodz.com/docs/api",
  websiteUrl: "https://flowproodz.com/",
  iconUrl: "https://flowproodz.com/logo512.png",
}

const wantsMarkdown = (request) => {
  const accept = (request.headers.get("accept") ?? "").toLowerCase()
  return accept.includes("text/markdown") && !accept.includes("text/html")
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])
const CSRF_EXEMPT_PREFIXES = [
  "/api/meta/webhook",
  "/api/kapso/webhook",
  "/api/konnect/webhook",
  "/api/pay/flouci",
  "/api/v1/",
  "/api/mcp",
  "/api/cron/",
  "/api/lead/",
  "/api/google-ads/",
  "/api/google-ads-stats/",
  "/api/conversions/",
]

function isAllowedOrigin(originHeader, request) {
  if (!originHeader) return true
  let originUrl
  try {
    originUrl = new URL(originHeader)
  } catch {
    return false
  }
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim().toLowerCase()
  if (host && originUrl.host.toLowerCase() === host) return true
  const configured = process.env.BETTER_AUTH_URL || process.env.APP_URL
  if (configured) {
    try {
      if (new URL(configured).origin === originUrl.origin) return true
    } catch {}
  }
  return false
}

async function handle(request) {
  const url = new URL(request.url)
  const path = url.pathname

  // 1. Forcer HTTPS en production derrière un reverse-proxy (sauf /healthz pour Docker).
  const forwardedProto = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase()
  if (process.env.NODE_ENV === "production" && forwardedProto === "http" && path !== "/healthz") {
    const httpsUrl = new URL(request.url)
    httpsUrl.protocol = "https:"
    const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim()
    if (host) httpsUrl.host = host
    return Response.redirect(httpsUrl.toString(), 301)
  }

  // 2. Protection CSRF (vérification Origin) sur les requêtes mutantes authentifiées par cookie.
  if (MUTATING_METHODS.has(request.method) && !CSRF_EXEMPT_PREFIXES.some((p) => path.startsWith(p))) {
    const origin = request.headers.get("origin")
    if (origin && !isAllowedOrigin(origin, request)) {
      return Response.json({ error: "Requête cross-site refusée (protection CSRF)." }, { status: 403, headers: SECURITY_HEADERS })
    }
  }

  if (path === "/.well-known/mcp/server-card.json" && (request.method === "GET" || request.method === "HEAD")) {
    return Response.json(MCP_SERVER_CARD, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" } })
  }
  if (path === "/" && HOME_MARKDOWN && wantsMarkdown(request) && (request.method === "GET" || request.method === "HEAD")) {
    return new Response(request.method === "HEAD" ? null : HOME_MARKDOWN, {
      // Jamais en cache (CDN) : un visiteur humain ne doit jamais recevoir la version Markdown à la place de la page.
      headers: { "Content-Type": "text/markdown; charset=utf-8", Vary: "Accept, Accept-Encoding", Link: HOME_LINKS, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    })
  }
  const response = await app.fetch(request).catch((err) => {
    if (process.env.SENTRY_DSN) {
      Sentry.withScope((scope) => {
        scope.setTag("http.method", request.method)
        scope.setTag("http.path", path)
        Sentry.captureException(err)
      })
    }
    throw err
  })
  if (response.status >= 500 && process.env.SENTRY_DSN) {
    Sentry.withScope((scope) => {
      scope.setTag("http.method", request.method)
      scope.setTag("http.path", path)
      scope.setTag("http.status", String(response.status))
      Sentry.captureMessage(`HTTP ${response.status} sur ${request.method} ${path}`, "error")
    })
  }
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value)
  if (new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  }
  if (path === "/") {
    headers.set("Link", HOME_LINKS)
    headers.set("Vary", "Accept, Accept-Encoding")
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

serve({
  port,
  hostname: process.env.HOST || "0.0.0.0",
  middleware: [serveStatic({ dir: fileURLToPath(new URL("./dist/client", import.meta.url)) })],
  fetch: handle,
})

// Planificateur interne quotidien : déclenche automatiquement /api/cron/daily dès 08h00 (heure de Tunis) chaque matin,
// pour que le rapport WhatsApp de 08h00, les relances et les factures récurrentes partent même sans service cron externe.
let lastCronDay = ""
let cronRunning = false
function tunisNow() {
  const now = new Date()
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Tunis", hour: "2-digit", minute: "2-digit", hour12: false }).format(now).replace(/^24:/, "00:")
  return { day, hm }
}
async function checkDailyCron() {
  if (cronRunning || process.env.DISABLE_INTERNAL_CRON === "true") return
  const { day, hm } = tunisNow()
  if (day === lastCronDay || hm < "08:00") return
  cronRunning = true
  try {
    const req = new Request(`http://127.0.0.1:${port}/api/cron/daily`, {
      method: "GET",
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    })
    const res = await app.fetch(req)
    if (res.ok) {
      lastCronDay = day
      console.log(`[cron-08h00] Tournée quotidienne exécutée pour le ${day} (${hm} Tunis)`)
    } else {
      console.error(`[cron-08h00] Échec HTTP ${res.status} — nouvelle tentative dans 5 min`)
    }
  } catch (e) {
    console.error("[cron-08h00] Erreur lors de la tournée quotidienne :", e)
    if (process.env.SENTRY_DSN) Sentry.captureException(e)
  } finally {
    cronRunning = false
  }
}
setInterval(checkDailyCron, 5 * 60_000).unref()
setTimeout(checkDailyCron, 30_000).unref()
