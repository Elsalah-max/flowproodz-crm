import { createFileRoute } from "@tanstack/react-router"

const MAX_WEBHOOK_BYTES = 1024 * 1024

// Alertes de Meta (WhatsApp Business) : à déclarer une fois dans l'application Meta de Flowproodz
// (adresse /api/meta/webhook, jeton de vérification META_WEBHOOK_VERIFY_TOKEN, champ « messages »).
export const Route = createFileRoute("/api/meta/webhook")({
  server: {
    handlers: {
      // Vérification de l'adresse par Meta.
      GET: ({ request }) => {
        const url = new URL(request.url)
        const token = process.env.META_WEBHOOK_VERIFY_TOKEN
        if (url.searchParams.get("hub.mode") === "subscribe" && token && url.searchParams.get("hub.verify_token") === token) {
          return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } })
        }
        return new Response("Forbidden", { status: 403 })
      },
      POST: async ({ request }) => {
        const declaredLength = Number(request.headers.get("content-length") ?? "0")
        if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BYTES) {
          return Response.json({ error: "charge utile trop volumineuse" }, { status: 413 })
        }
        const raw = await request.text()
        if (Buffer.byteLength(raw, "utf8") > MAX_WEBHOOK_BYTES) {
          return Response.json({ error: "charge utile trop volumineuse" }, { status: 413 })
        }
        const { validSignature, handleMetaWebhook } = await import("@/server/meta-messaging")
        if (!validSignature(raw, request.headers.get("x-hub-signature-256"))) return Response.json({ error: "signature invalide" }, { status: 401 })
        let payload: unknown
        try {
          payload = JSON.parse(raw)
        } catch {
          return Response.json({ error: "JSON invalide" }, { status: 400 })
        }
        // Accuser réception immédiatement. La génération Qwen peut durer plus
        // longtemps que le délai de retransmission de Meta ; attendre ici
        // provoquait des livraisons identiques alors que la déduplication n'avait
        // pas encore eu le temps de s'exécuter.
        void handleMetaWebhook(payload as Parameters<typeof handleMetaWebhook>[0]).catch((e) => console.error("[meta] traitement webhook", e))
        return Response.json({ ok: true, accepted: true })
      },
    },
  },
})
