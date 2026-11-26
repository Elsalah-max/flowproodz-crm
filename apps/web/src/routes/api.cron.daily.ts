import { createFileRoute } from "@tanstack/react-router"

// Appelée chaque matin par Vercel Cron (en-tête « Authorization: Bearer CRON_SECRET »), ou par le cron du serveur :
// rappels d'abonnement, import des prospects Facebook / Instagram, résumé du matin, relance des factures en retard
// relance des prospects sans réponse (automatisations), factures récurrentes et effacement des démos de plus de 24 h.
const TASKS = ["subscriptions", "digest", "recurring", "reminders", "followups", "onboarding", "demo", "dealSilence", "agentDigest"] as const

export const Route = createFileRoute("/api/cron/daily")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET
        if (!secret) return Response.json({ error: "CRON_SECRET non configuré" }, { status: 503 })
        if (!(await import("@/server/crypto")).safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return Response.json({ error: "unauthorized" }, { status: 401 })
        const [{ runSubscriptionReminders }, { syncAllMetaLeads }, { runDailyDigest }, { runInvoiceReminders }, { runLeadFollowups }, { cleanupDemos }, { runRecurringInvoices }, { runOnboardingReminders }, { runDealSilenceWatch }, { runAgentDigest }] = await Promise.all([
          import("@/server/subscription-cron"),
          import("@/server/meta-leads"),
          import("@/server/digest-cron"),
          import("@/server/invoice-reminder-cron"),
          import("@/server/automations-core"),
          import("@/server/demo"),
          import("@/server/recurring-core"),
          import("@/server/onboarding-core"),
          import("@/server/agent-followup-cron"),
          import("@/server/agent-digest"),
        ])
        const url = new URL(request.url)
        // Paramètre de test : simule une autre date (AAAA-MM-JJ).
        const today = url.searchParams.get("today") ?? undefined
        const day = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : undefined
        // ?only=… : n'exécute qu'une tâche (tests, relance manuelle).
        const only = url.searchParams.get("only") as (typeof TASKS)[number] | null
        const run = (task: (typeof TASKS)[number]) => !only || only === task
        const subscriptions = run("subscriptions") ? await runSubscriptionReminders(day) : null
        const metaLeads = only ? [] : await syncAllMetaLeads()
        const digest = run("digest") ? await runDailyDigest(day) : null
        // Avant les relances : une facture créée ce matin n'est jamais en retard.
        const recurringInvoices = run("recurring") ? await runRecurringInvoices(day) : null
        const invoiceReminders = run("reminders") ? await runInvoiceReminders(day) : null
        const leadFollowups = run("followups") ? await runLeadFollowups(day) : null
        const onboardingReminders = run("onboarding") ? await runOnboardingReminders(day) : null
        const demos = run("demo") ? await cleanupDemos() : null
        const auditPurged = run("demo") ? await (await import("@/server/audit")).purgeAuditLog() : null
        const dealSilence = run("dealSilence") ? await runDealSilenceWatch() : null
        const agentDigest = run("agentDigest") ? await runAgentDigest(day) : null
        // Ventes et prospects qualifiés renvoyés à Meta (API Conversions) ; Google relit son fichier tout seul.
        const conversions = only ? null : await (await import("@/server/ad-conversions-run")).runAllConversions().catch((e) => ({ error: String(e) }))
        // Documents de l'Agent encore non lus (scans, images, lecture échouée) : relus chaque matin.
        const documents = only ? null : await (await import("@/server/document-text")).readPendingDocuments().catch((e) => ({ error: String(e) }))
        return Response.json({ ...(subscriptions ?? {}), metaLeads, conversions, documents, digest, agentDigest, recurringInvoices, invoiceReminders, leadFollowups, onboardingReminders, demos, auditPurged, dealSilence })
      },
    },
  },
})
