import { createFileRoute } from "@tanstack/react-router"

// Alerte de Flouci après un paiement : GET /api/pay/flouci?payment_id=…&success=…
// L'alerte ne prouve rien à elle seule : le paiement est revérifié auprès de Flouci (verify_payment) avant d'être enregistré, une seule fois.
export const Route = createFileRoute("/api/pay/flouci")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ref = new URL(request.url).searchParams.get("payment_id") ?? ""
        if (!/^[A-Za-z0-9_-]{6,80}$/.test(ref)) return Response.json({ error: "Référence invalide" }, { status: 400 })
        const { settleOnlinePayment } = await import("@/server/konnect-core")
        try {
          return Response.json(await settleOnlinePayment(ref))
        } catch (e) {
          console.error("[flouci] alerte", e)
          return Response.json({ status: "error" }, { status: 502 })
        }
      },
    },
  },
})
