import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/healthz")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const [{ db }, { sql }] = await Promise.all([import("@/db"), import("drizzle-orm")])
          await db.execute(sql`select 1`)
          return Response.json({ status: "ok" })
        } catch {
          return Response.json({ status: "error" }, { status: 503 })
        }
      },
    },
  },
})
