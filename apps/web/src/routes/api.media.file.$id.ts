import { createFileRoute } from "@tanstack/react-router"

// Aperçu d'une photo ou d'un PDF de la bibliothèque (membres de l'espace uniquement, jamais d'un autre espace).
export const Route = createFileRoute("/api/media/file/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const [{ auth }, { db }, { member }, { eq }, { getFile }] = await Promise.all([
          import("@/server/auth"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
          import("@/server/media-library"),
        ])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return Response.json({ error: "Session expirée, veuillez vous reconnecter." }, { status: 401 })
        const [m] = await db.select({ orgId: member.organizationId }).from(member).where(eq(member.userId, session.user.id)).limit(1)
        if (!m) return Response.json({ error: "Espace introuvable" }, { status: 404 })
        const f = await getFile(m.orgId, params.id)
        if (!f) return Response.json({ error: "Fichier introuvable" }, { status: 404 })
        const safe = f.name.replace(/[^\w.\- ()À-ÿ]/g, "_")
        return new Response(new Uint8Array(f.data), {
          headers: {
            "Content-Type": f.mime,
            "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(safe)}`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
          },
        })
      },
    },
  },
})
