import { createFileRoute } from "@tanstack/react-router"

const go = (to: string) => new Response(null, { status: 302, headers: { Location: to } })

export const Route = createFileRoute("/api/integrations/meta/start")({
  server: {
    handlers: {
      // Le propriétaire de l'espace clique sur « Connecter Facebook / Instagram / WhatsApp » : direction la page de Meta.
      GET: async ({ request }) => {
        const [{ auth }, { db }, { member }, { eq }, meta] = await Promise.all([import("@/server/auth"), import("@/db"), import("@/db/schema"), import("drizzle-orm"), import("@/server/meta-oauth")])
        const url = new URL(request.url)
        const kind = url.searchParams.get("kind")
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return go("/login")
        if (!meta.isKind(kind)) return go("/integrations")
        if (!meta.metaEnabled()) return go(`/integrations?meta=unavailable&kind=${kind}`)
        const [m] = await db.select({ organizationId: member.organizationId, role: member.role }).from(member).where(eq(member.userId, session.user.id)).limit(1)
        if (!m || m.role !== "owner") return go(`/integrations?meta=forbidden&kind=${kind}`)
        return go(meta.authorizeUrl(url.origin, meta.signState(m.organizationId, session.user.id, kind), kind))
      },
    },
  },
})
