// Serveur de production : fichiers statiques + rendu serveur + fonctions serveur.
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

async function handle(request) {
  const response = await app.fetch(request)
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value)
  if (new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  }
  if (new URL(request.url).pathname === "/") headers.set("Link", '</llms.txt>; rel="llms-txt"')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

serve({
  port,
  hostname: process.env.HOST || "0.0.0.0",
  middleware: [serveStatic({ dir: fileURLToPath(new URL("./dist/client", import.meta.url)) })],
  fetch: handle,
})
