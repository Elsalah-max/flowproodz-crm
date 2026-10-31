import { createFileRoute } from "@tanstack/react-router"

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n")
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")

export const Route = createFileRoute("/api/calendar/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const [{ db }, { activity, integrationCalendar }, { and, eq, isNotNull }] = await Promise.all([import("@/db"), import("@/db/schema"), import("drizzle-orm")])
        const token = params.token.replace(/\.ics$/i, "")
        const [cal] = await db.select().from(integrationCalendar).where(eq(integrationCalendar.token, token)).limit(1)
        if (!cal) return new Response("Not found", { status: 404 })
        const rows = await db
          .select()
          .from(activity)
          .where(and(eq(activity.organizationId, cal.organizationId), isNotNull(activity.dueDate)))
        const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Flowproodz//CRM//FR", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Flowproodz"]
        for (const a of rows) {
          const start = a.dueDate as Date
          lines.push(
            "BEGIN:VEVENT",
            `UID:${a.id}@flowproodz`,
            `DTSTAMP:${stamp(a.updatedAt ?? start)}`,
            `DTSTART:${stamp(start)}`,
            `DTEND:${stamp(new Date(start.getTime() + 30 * 60_000))}`,
            `SUMMARY:${esc(`${a.done ? "✓ " : ""}${a.title}`)}`,
            ...(a.description ? [`DESCRIPTION:${esc(a.description)}`] : []),
            `CATEGORIES:${esc(a.type)}`,
            "END:VEVENT",
          )
        }
        lines.push("END:VCALENDAR")
        return new Response(lines.join("\r\n") + "\r\n", {
          headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" },
        })
      },
    },
  },
})
