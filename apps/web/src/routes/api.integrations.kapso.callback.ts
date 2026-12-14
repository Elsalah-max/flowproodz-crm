import { createFileRoute } from "@tanstack/react-router"

const go = (status: string) => new Response(null, { status: 302, headers: { Location: `/integrations?kapso=${encodeURIComponent(status)}` } })

// Retour du client après la connexion de son numéro WhatsApp via le Setup Link Kapso.
export const Route = createFileRoute("/api/integrations/kapso/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const { verifyKapsoCallback, syncKapsoPhoneNumber } = await import("@/server/kapso-messaging")
        const { publicBaseUrl } = await import("@/server/mailer")
        const orgId = verifyKapsoCallback(url.searchParams.get("org"))
        if (!orgId) return go("error")
        const origin = (() => {
          try {
            return publicBaseUrl()
          } catch {
            return url.origin
          }
        })()
        try {
          const conn = await syncKapsoPhoneNumber(orgId, origin)
          return go(conn?.status === "connected" ? "connected" : "pending")
        } catch (e) {
          console.error("[kapso] callback", e)
          return go("error")
        }
      },
    },
  },
})
