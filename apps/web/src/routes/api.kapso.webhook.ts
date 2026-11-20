import { createFileRoute } from "@tanstack/react-router"

const MAX_WEBHOOK_BYTES = 1024 * 1024

// Alertes de Kapso (messages WhatsApp reçus) : à déclarer dans Kapso (Integrations > Webhooks),
// adresse /api/kapso/webhook, secret KAPSO_WEBHOOK_SECRET (en-tête X-Webhook-Signature, HMAC-SHA256 du corps brut).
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
        const { validKapsoSignature, handleKapsoWebhook } = await import("@/server/kapso-messaging")
        if (!validKapsoSignature(raw, request.headers.get("x-webhook-signature"))) return Response.json({ error: "signature invalide" }, { status: 401 })
        let payload: unknown
        try {
          payload = JSON.parse(raw)
        } catch {
          return Response.json({ error: "JSON invalide" }, { status: 400 })
        }
        try {
          return Response.json({ ok: true, ...(await handleKapsoWebhook(payload as Parameters<typeof handleKapsoWebhook>[0])) })
        } catch (e) {
          console.error("[kapso] webhook", e)
          return Response.json({ error: "traitement temporairement indisponible" }, { status: 503 })
        }
      },
    },
  },
})
