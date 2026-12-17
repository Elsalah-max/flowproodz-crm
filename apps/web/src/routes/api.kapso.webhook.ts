import { createFileRoute } from "@tanstack/react-router"

const MAX_WEBHOOK_BYTES = 1024 * 1024

// Webhook Kapso (messages WhatsApp entrants, statuts de lecture et détection de numéro connecté whatsapp.phone_number.created).
// Signature vérifiée en temps constant via X-Webhook-Signature (HMAC-SHA256 sur le corps brut).
export const Route = createFileRoute("/api/kapso/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const declaredLength = Number(request.headers.get("content-length") ?? "0")
        if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BYTES) {
          return Response.json({ error: "charge utile trop volumineuse" }, { status: 413 })
        }
        const raw = await request.text()
        if (Buffer.byteLength(raw, "utf8") > MAX_WEBHOOK_BYTES) {
          return Response.json({ error: "charge utile trop volumineuse" }, { status: 413 })
        }
        try {
          const { verifyAndHandleKapsoWebhook } = await import("@/server/kapso-messaging")
          const { publicBaseUrl } = await import("@/server/mailer")
          const origin = (() => {
            try {
              return publicBaseUrl()
            } catch {
              return new URL(request.url).origin
            }
          })()
          const res = await verifyAndHandleKapsoWebhook(raw, request.headers.get("x-webhook-signature"), request.headers.get("x-webhook-event"), origin, { defer: true })
          return Response.json(res.body, { status: res.status })
        } catch (e) {
          console.error("[kapso] webhook", e)
          return Response.json({ error: "traitement temporairement indisponible" }, { status: 503 })
        }
      },
    },
  },
})
