import { createFileRoute } from "@tanstack/react-router"

// Appelée chaque matin par Vercel Cron (en-tête « Authorization: Bearer CRON_SECRET »), ou par le cron du serveur.
export const Route = createFileRoute("/api/cron/subscriptions")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET
        if (!secret) return Response.json({ error: "CRON_SECRET non configuré" }, { status: 503 })
        if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorized" }, { status: 401 })
        const { runSubscriptionReminders } = await import("@/server/subscription-cron")
        const url = new URL(request.url)
        // Paramètre de test : simule une autre date (AAAA-MM-JJ).
        const today = url.searchParams.get("today") ?? undefined
        return Response.json(await runSubscriptionReminders(today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : undefined))
      },
    },
  },
})
