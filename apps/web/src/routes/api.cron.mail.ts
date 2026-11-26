import { createFileRoute } from "@tanstack/react-router"

// Appelée toutes les 5-10 minutes par un planificateur externe (en-tête « Authorization: Bearer CRON_SECRET ») :
// importe les nouveaux e-mails reçus sur les boîtes Gmail connectées dans l'Inbox de chaque espace.
export const Route = createFileRoute("/api/cron/mail")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET
        if (!secret) return Response.json({ error: "CRON_SECRET non configuré" }, { status: 503 })
        if (!(await import("@/server/crypto")).safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return Response.json({ error: "unauthorized" }, { status: 401 })
        const { runMailInbound } = await import("@/server/mail-inbound-cron")
        const result = await runMailInbound()
        return Response.json(result)
      },
    },
  },
})
