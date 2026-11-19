import { createFileRoute } from "@tanstack/react-router"

const go = (status: string, kind: string, extra?: Record<string, string>) =>
  new Response(null, { status: 302, headers: { Location: `/integrations?${new URLSearchParams({ meta: status, kind, ...extra }).toString()}` } })

export const Route = createFileRoute("/api/integrations/meta/callback")({
  server: {
    handlers: {
      // Retour de Meta : on vérifie l'état signé, on échange le code et on relie le compte trouvé.
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const [{ auth }, meta] = await Promise.all([import("@/server/auth"), import("@/server/meta-oauth")])
        const state = meta.verifyState(url.searchParams.get("state"))
        if (!state) return go("error", "facebook")
        if (url.searchParams.get("error")) return go("denied", state.kind)
        const code = url.searchParams.get("code")
        if (!code) return go("error", state.kind)
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session || session.user.id !== state.userId) return go("error", state.kind)
        try {
          const token = await meta.exchangeCode(url.origin, code)
          // Facebook / Instagram : si le compte gère plusieurs Pages (cas d'une agence), on laisse choisir laquelle relier au lieu de prendre la première.
          if (state.kind === "facebook" || state.kind === "instagram") {
            const choices = await meta.listPageChoices(state.kind, token)
            if (choices.length === 0) return go("noaccount", state.kind)
            if (choices.length > 1) return go("choose", state.kind, { choice: meta.signPageChoice(state.orgId, state.userId, state.kind, token) })
          }
          const found = await meta.discover(state.kind, token)
          if (!found) return go("noaccount", state.kind)
          await meta.saveConnection(state.orgId, state.kind, found)
          return go("connected", state.kind)
        } catch {
          return go("error", state.kind)
        }
      },
    },
  },
})
