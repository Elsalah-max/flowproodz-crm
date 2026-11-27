import { createFileRoute } from "@tanstack/react-router"

const go = (status: string) => new Response(null, { status: 302, headers: { Location: `/integrations?gmail=${status}` } })

export const Route = createFileRoute("/api/integrations/gmail/callback")({
  server: {
    handlers: {
      // Retour de Google : on vérifie l'état signé, on échange le code et on enregistre la connexion.
      GET: async ({ request }) => {
        const url = new URL(request.url)
        if (url.searchParams.get("error")) return go("denied")
        const [{ auth }, oauth, gcal, ga] = await Promise.all([import("@/server/auth"), import("@/server/gmail-oauth"), import("@/server/gcal"), import("@/server/ganalytics")])
        // Même adresse de retour pour Google Analytics : son état signé commence par « ga. ».
        const gaState = ga.verifyGaState(url.searchParams.get("state"))
        if (gaState) {
          const code = url.searchParams.get("code")
          const back = (s: string, extra?: Record<string, string>) => new Response(null, { status: 302, headers: { Location: `/integrations?${new URLSearchParams({ ga: s, ...extra }).toString()}` } })
          if (!code) return back("error")
          const session = await auth.api.getSession({ headers: request.headers })
          if (!session || session.user.id !== gaState.userId) return back("error")
          try {
            const tokens = await ga.exchangeGaCode(url.origin, code)
            const email = oauth.emailFromIdToken(tokens.id_token)
            if (!email || !tokens.refresh_token) return back("error")
            const properties = await ga.listGaProperties(tokens.access_token ?? "")
            if (properties.length === 0) return back("noproperty")
            if (properties.length === 1) {
              await ga.saveGaConnection(gaState.orgId, email, tokens.refresh_token, properties[0]!.id, properties[0]!.label)
              return back("connected")
            }
            return back("choose", { choice: ga.signGaChoice(gaState.orgId, gaState.userId, email, tokens.refresh_token) })
          } catch {
            return back("error")
          }
        }
        // Même adresse de retour pour Google Agenda : son état signé commence par « gcal. ».
        const calState = gcal.verifyCalState(url.searchParams.get("state"))
        if (calState) {
          const code = url.searchParams.get("code")
          const back = (s: string) => new Response(null, { status: 302, headers: { Location: `/integrations?gcal=${s}` } })
          if (!code) return back("error")
          const session = await auth.api.getSession({ headers: request.headers })
          if (!session || session.user.id !== calState.userId) return back("error")
          try {
            const tokens = await gcal.exchangeCalCode(url.origin, code)
            const email = oauth.emailFromIdToken(tokens.id_token)
            if (!email || !tokens.refresh_token) return back("error")
            await gcal.saveCalendarConnection(calState.orgId, email, tokens.refresh_token)
            return back("connected")
          } catch {
            return back("error")
          }
        }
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
