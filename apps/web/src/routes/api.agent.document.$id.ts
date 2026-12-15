import { createFileRoute } from "@tanstack/react-router"

// Consultation d'un document fourni à l'Agent (membres de l'espace uniquement).
export const Route = createFileRoute("/api/agent/document/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const [{ auth }, { db }, { agentDocument, member, user }, { and, eq }] = await Promise.all([
          import("@/server/auth"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
        ])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return Response.json({ error: "Session expirée, veuillez vous reconnecter." }, { status: 401 })
        const [m] = await db.select({ orgId: member.organizationId }).from(member).where(eq(member.userId, session.user.id)).limit(1)
        if (!m) return Response.json({ error: "Espace introuvable" }, { status: 404 })
        const [u] = await db.select({ admin: user.platformAdmin }).from(user).where(eq(user.id, session.user.id)).limit(1)
        const [d] = await db
          .select()
          .from(agentDocument)
          .where(u?.admin ? eq(agentDocument.id, params.id) : and(eq(agentDocument.id, params.id), eq(agentDocument.organizationId, m.orgId)))
          .limit(1)
        if (!d) return Response.json({ error: "Document introuvable" }, { status: 404 })
        const safe = d.name.replace(/[^\w.\- ()À-ÿ]/g, "_")
        // ?texte=1 : ce que l'Agent a lu dans ce document (pour vérifier une lecture par reconnaissance).
        if (new URL(request.url).searchParams.get("texte") === "1")
          return new Response(d.textContent === null ? "Lecture en cours : revenez dans une minute." : d.textContent || "Aucun texte lisible dans ce document.", {
            headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
          })
        return new Response(new Uint8Array(d.data), {
          headers: {
            "Content-Type": d.mime,
            "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(safe)}`,
            "Cache-Control": "private, no-store",
            // Types limités à PDF, images et texte brut à l'envoi ; jamais interprétés comme une page.
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
          },
        })
      },
    },
  },
})
