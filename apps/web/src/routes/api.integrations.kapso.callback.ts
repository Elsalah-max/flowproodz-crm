import { createFileRoute } from "@tanstack/react-router"

const go = (status: string) => new Response(null, { status: 302, headers: { Location: `/integrations?kapso=${status}` } })

// Retour du client après qu'il a connecté son numéro WhatsApp via le lien Kapso (success_redirect_url).
export const Route = createFileRoute("/api/integrations/kapso/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const { verifyOrgCallback, syncKapsoPhoneNumber } = await import("@/server/kapso-messaging")
        const orgId = verifyOrgCallback(url.searchParams.get("org"))
        if (!orgId) return go("error")
        try {
          const conn = await syncKapsoPhoneNumber(orgId)
          return go(conn?.status === "connected" ? "connected" : "pending")
        } catch {
          return go("error")
        }
      },
    },
  },
})
