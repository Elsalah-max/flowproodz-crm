import { createFileRoute } from "@tanstack/react-router"

// Consultation d'un document d'un client (membres de l'espace uniquement).
export const Route = createFileRoute("/api/contact/document/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const [{ auth }, { db }, { contactDocument, member }, { and, eq }] = await Promise.all([
          import("@/server/auth"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
        ])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return Response.json({ error: "Session expirée, veuillez vous reconnecter." }, { status: 401 })
        const [m] = await db.select({ orgId: member.organizationId }).from(member).where(eq(member.userId, session.user.id)).limit(1)
        if (!m) return Response.json({ error: "Espace introuvable" }, { status: 404 })
        const [d] = await db
          .select()
          .from(contactDocument)
          .where(and(eq(contactDocument.id, params.id), eq(contactDocument.organizationId, m.orgId)))
          .limit(1)
        if (!d) return Response.json({ error: "Document introuvable" }, { status: 404 })
        const safe = d.name.replace(/[^\w.\- ()À-ÿ]/g, "_")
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
