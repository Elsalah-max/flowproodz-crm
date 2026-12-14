import { createFileRoute } from "@tanstack/react-router"

const go = (status: string) => new Response(null, { status: 302, headers: { Location: `/integrations?composio=${encodeURIComponent(status)}` } })

// Retour OAuth après connexion d'une plateforme autorisée via Composio Connect Link.
export const Route = createFileRoute("/api/integrations/composio/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const { confirmComposioCallback } = await import("@/server/composio-run")
        try {
          const status = await confirmComposioCallback(url.searchParams.get("state"), url.searchParams.get("connectedAccountId"))
          return go(status)
        } catch (e) {
          console.error("[composio] callback", e)
          return go("error")
        }
      },
    },
  },
})
