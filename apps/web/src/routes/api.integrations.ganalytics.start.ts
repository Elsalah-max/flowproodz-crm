import { createFileRoute } from "@tanstack/react-router"

const go = (location: string) => new Response(null, { status: 302, headers: { Location: location } })

// Départ de la connexion Google Analytics : réservé au propriétaire de l'espace (hors démo).
export const Route = createFileRoute("/api/integrations/ganalytics/start")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [{ auth, googleEnabled }, { db }, { member, organization }, { eq }, ga] = await Promise.all([
          import("@/server/auth"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
          import("@/server/ganalytics"),
        ])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return go("/login")
        if (!googleEnabled()) return go("/integrations?ga=unavailable")
        const [m] = await db
          .select({ organizationId: member.organizationId, role: member.role, isDemo: organization.isDemo })
          .from(member)
          .innerJoin(organization, eq(organization.id, member.organizationId))
          .where(eq(member.userId, session.user.id))
          .limit(1)
        if (!m || m.role !== "owner" || m.isDemo) return go("/integrations?ga=forbidden")
        return go(ga.gaAuthorizeUrl(new URL(request.url).origin, ga.signGaState(m.organizationId, session.user.id)))
      },
    },
  },
})
