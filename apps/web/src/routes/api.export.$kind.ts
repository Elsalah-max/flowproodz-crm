import { createFileRoute } from "@tanstack/react-router"

// Téléchargement des données de l'espace : /api/export/contacts?format=csv|xlsx&lang=fr|en, ou /api/export/all (Excel, un onglet par table).
export const Route = createFileRoute("/api/export/$kind")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const [{ auth }, { db }, { member, organization }, { eq }, data, xlsx] = await Promise.all([
          import("@/server/auth"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
          import("@/server/export-data"),
          import("@/server/xlsx"),
        ])
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return Response.json({ error: "Session expirée, veuillez vous reconnecter." }, { status: 401 })
        const [m] = await db
          .select({ orgId: member.organizationId, role: member.role, orgName: organization.name, suspendedAt: organization.suspendedAt })
          .from(member)
          .innerJoin(organization, eq(organization.id, member.organizationId))
          .where(eq(member.userId, session.user.id))
          .limit(1)
        if (!m) return Response.json({ error: "Espace introuvable" }, { status: 404 })
        if (m.role !== "owner") return Response.json({ error: "Action réservée au propriétaire de l'espace." }, { status: 403 })

        const url = new URL(request.url)
        const lang = url.searchParams.get("lang") === "en" ? "en" : "fr"
        const kind = params.kind
        const all = kind === "all"
        if (!all && !(data.EXPORT_KINDS as readonly string[]).includes(kind)) return Response.json({ error: "Export inconnu" }, { status: 404 })
        const format = all ? "xlsx" : url.searchParams.get("format") === "xlsx" ? "xlsx" : "csv"
        const { audit } = await import("@/server/audit")
        await audit(m.orgId, { userId: session.user.id, name: session.user.name }, "data.export", all ? "Export de toutes les données (Excel)" : `Export : ${kind} (${format})`)
        const day = new Date().toISOString().slice(0, 10)
        const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase()
        const label = all ? (lang === "en" ? "all-data" : "toutes-les-donnees") : slug(data.exportName(kind as never, lang))
        const filename = `flowproodz-${slug(m.orgName) || "espace"}-${label}-${day}.${format}`
        const headers = {
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        }
        if (format === "xlsx") {
          const sheets = all
            ? await data.exportWorkbook(m.orgId, lang)
            : [{ name: data.exportName(kind as never, lang), rows: await data.exportRows(m.orgId, kind as never, lang) }]
          return new Response(xlsx.buildXlsx(sheets), {
            headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
          })
        }
        const rows = await data.exportRows(m.orgId, kind as never, lang)
        return new Response(xlsx.buildCsv(rows), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } })
      },
    },
  },
})
