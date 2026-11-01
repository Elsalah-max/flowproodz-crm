import { createFileRoute } from "@tanstack/react-router"

const go = (to: string) => new Response(null, { status: 302, headers: { Location: to } })

export const Route = createFileRoute("/api/integrations/gmail/start")({
  server: {
    handlers: {
      // Le propriétaire de l'espace clique sur « Se connecter avec Google » : on l'envoie sur la page de Google.
      GET: async ({ request }) => {
        const [{ auth, googleEnabled }, { db }, { member }, { and, eq }, oauth] = await Promise.all([import("@/server/auth"), import("@/db"), import("@/db/schema"), import("drizzle-orm"), import("@/server/gmail-oauth")])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return go("/login")
        if (!googleEnabled()) return go("/integrations?gmail=unavailable")
        const [m] = await db.select({ organizationId: member.organizationId, role: member.role }).from(member).where(and(eq(member.userId, session.user.id))).limit(1)
        if (!m || m.role !== "owner") return go("/integrations?gmail=forbidden")
        return go(oauth.authorizeUrl(new URL(request.url).origin, oauth.signState(m.organizationId, session.user.id)))
      },
    },
  },
})
