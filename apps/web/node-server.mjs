// Serveur de production : fichiers statiques + rendu serveur + fonctions serveur.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { serve } from "srvx"
import { serveStatic } from "srvx/static"
import app from "./dist/server/server.js"

const port = Number(process.env.PORT || 3000)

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

async function handle(request) {
  const path = new URL(request.url).pathname
  if (path === "/.well-known/mcp/server-card.json" && (request.method === "GET" || request.method === "HEAD")) {
    return Response.json(MCP_SERVER_CARD, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" } })
  }
  if (path === "/" && HOME_MARKDOWN && wantsMarkdown(request) && (request.method === "GET" || request.method === "HEAD")) {
    return new Response(request.method === "HEAD" ? null : HOME_MARKDOWN, {
      // Jamais en cache (CDN) : un visiteur humain ne doit jamais recevoir la version Markdown à la place de la page.
      headers: { "Content-Type": "text/markdown; charset=utf-8", Vary: "Accept, Accept-Encoding", Link: HOME_LINKS, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    })
  }
  const response = await app.fetch(request)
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
