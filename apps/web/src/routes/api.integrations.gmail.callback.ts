import { createFileRoute } from "@tanstack/react-router"

const go = (status: string) => new Response(null, { status: 302, headers: { Location: `/integrations?gmail=${status}` } })

export const Route = createFileRoute("/api/integrations/gmail/callback")({
  server: {
    handlers: {
      // Retour de Google : on vérifie l'état signé, on échange le code et on enregistre la connexion.
      GET: async ({ request }) => {
        const url = new URL(request.url)
        if (url.searchParams.get("error")) return go("denied")
        const [{ auth }, oauth] = await Promise.all([import("@/server/auth"), import("@/server/gmail-oauth")])
        const state = oauth.verifyState(url.searchParams.get("state"))
        const code = url.searchParams.get("code")
        if (!state || !code) return go("error")
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session || session.user.id !== state.userId) return go("error")
        try {
          const tokens = await oauth.exchangeCode(url.origin, code)
          const email = oauth.emailFromIdToken(tokens.id_token)
          if (!email || !tokens.refresh_token) return go("error")
          await oauth.saveGmailConnection(state.orgId, email, tokens.refresh_token)
          return go("connected")
        } catch {
          return go("error")
        }
      },
    },
  },
})
