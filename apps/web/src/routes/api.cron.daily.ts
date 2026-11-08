import { createFileRoute } from "@tanstack/react-router"

// Appelée chaque matin par Vercel Cron (en-tête « Authorization: Bearer CRON_SECRET »), ou par le cron du serveur :
// rappels d'abonnement, import des prospects des publicités Facebook / Instagram, puis résumé du matin.
export const Route = createFileRoute("/api/cron/daily")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET
        if (!secret) return Response.json({ error: "CRON_SECRET non configuré" }, { status: 503 })
        if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorized" }, { status: 401 })
        const [{ runSubscriptionReminders }, { syncAllMetaLeads }, { runDailyDigest }] = await Promise.all([
          import("@/server/subscription-cron"),
          import("@/server/meta-leads"),
          import("@/server/digest-cron"),
        ])
        const url = new URL(request.url)
        // Paramètre de test : simule une autre date (AAAA-MM-JJ).
        const today = url.searchParams.get("today") ?? undefined
        const day = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : undefined
        const only = url.searchParams.get("only")
        const subscriptions = only && only !== "subscriptions" ? null : await runSubscriptionReminders(day)
        const metaLeads = only ? [] : await syncAllMetaLeads()
        const digest = only && only !== "digest" ? null : await runDailyDigest(day)
        return Response.json({ ...(subscriptions ?? {}), metaLeads, digest })
      },
    },
  },
})
