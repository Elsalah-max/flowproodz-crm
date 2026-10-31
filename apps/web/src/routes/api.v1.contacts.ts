import { createFileRoute } from "@tanstack/react-router"

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

async function authenticate(request: Request) {
  const [{ db }, { integrationApiKey }, { eq }, { sha256 }] = await Promise.all([import("@/db"), import("@/db/schema"), import("drizzle-orm"), import("@/server/crypto")])
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")
  if (!m) return null
  const [key] = await db.select().from(integrationApiKey).where(eq(integrationApiKey.keyHash, sha256(m[1]!))).limit(1)
  if (!key) return null
  await db.update(integrationApiKey).set({ lastUsedAt: new Date() }).where(eq(integrationApiKey.id, key.id))
  return key.organizationId
}

export const Route = createFileRoute("/api/v1/contacts")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const orgId = await authenticate(request)
        if (!orgId) return json({ error: "Clé d'API invalide" }, 401)
        const [{ db }, { contact }, { and, desc, eq }] = await Promise.all([import("@/db"), import("@/db/schema"), import("drizzle-orm")])
        const rows = await db
          .select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, status: contact.status, createdAt: contact.createdAt })
          .from(contact)
          .where(and(eq(contact.organizationId, orgId), eq(contact.archived, false)))
          .orderBy(desc(contact.createdAt))
          .limit(200)
        return json({ data: rows })
      },
      POST: async ({ request }) => {
        const orgId = await authenticate(request)
        if (!orgId) return json({ error: "Clé d'API invalide" }, 401)
        const [{ z }, { db }, { contact }, { newId }, { emitEvent }] = await Promise.all([import("zod"), import("@/db"), import("@/db/schema"), import("@/server/util"), import("@/server/webhooks")])
        const body = await request.json().catch(() => null)
        const parsed = z
          .object({
            firstName: z.string().trim().min(1).max(100),
            lastName: z.string().trim().max(100).optional().default(""),
            email: z.string().trim().toLowerCase().email().optional(),
            phone: z.string().trim().max(40).optional(),
            source: z.string().trim().max(60).optional(),
            campaign: z.string().trim().max(100).optional(),
          })
          .safeParse(body)
        if (!parsed.success) return json({ error: "Données invalides", details: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400)
        const id = newId()
        const d = parsed.data
        await db.insert(contact).values({ id, organizationId: orgId, firstName: d.firstName, lastName: d.lastName, email: d.email ?? null, phone: d.phone ?? null, status: "prospect", source: d.source ?? "API", campaign: d.campaign ?? null })
        emitEvent(orgId, "contact.created", { id, firstName: d.firstName, lastName: d.lastName, email: d.email ?? null })
        return json({ id }, 201)
      },
    },
  },
})
