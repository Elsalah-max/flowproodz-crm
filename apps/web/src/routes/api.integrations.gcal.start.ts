import { createFileRoute } from "@tanstack/react-router"

const go = (location: string) => new Response(null, { status: 302, headers: { Location: location } })

// Départ de la connexion Google Agenda : réservé au propriétaire de l'espace (hors démo).
export const Route = createFileRoute("/api/integrations/gcal/start")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [{ auth, googleEnabled }, { db }, { member, organization }, { eq }, gcal] = await Promise.all([
          import("@/server/auth"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
          import("@/server/gcal"),
        ])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return go("/login")
        if (!googleEnabled()) return go("/integrations?gcal=unavailable")
        const [m] = await db
          .select({ organizationId: member.organizationId, role: member.role, isDemo: organization.isDemo })
          .from(member)
          .innerJoin(organization, eq(organization.id, member.organizationId))
          .where(eq(member.userId, session.user.id))
          .limit(1)
        if (!m || m.role !== "owner" || m.isDemo) return go("/integrations?gcal=forbidden")
        return go(gcal.calAuthorizeUrl(new URL(request.url).origin, gcal.signCalState(m.organizationId, session.user.id)))
      },
    },
  },
})
