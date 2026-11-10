import { createFileRoute } from "@tanstack/react-router"

// Alerte de Konnect après un paiement : GET /api/konnect/webhook?payment_ref=…
// L'alerte ne prouve rien à elle seule : le paiement est revérifié auprès de Konnect avant d'être enregistré.
export const Route = createFileRoute("/api/konnect/webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ref = new URL(request.url).searchParams.get("payment_ref") ?? ""
        if (!/^[A-Za-z0-9_-]{6,64}$/.test(ref)) return Response.json({ error: "Référence invalide" }, { status: 400 })
        const { settleOnlinePayment } = await import("@/server/konnect-core")
        try {
          return Response.json(await settleOnlinePayment(ref))
        } catch (e) {
          console.error("[konnect] webhook", e)
          return Response.json({ status: "error" }, { status: 502 })
        }
      },
    },
  },
})
