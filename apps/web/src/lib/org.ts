import { db } from "@/db"
import { organization } from "@/db/schema"
import { eq } from "drizzle-orm"

export async function ensureOrg() {
  const existing = await db.select().from(organization).where(eq(organization.slug, "flowproodz-demo")).limit(1)
  if (existing.length > 0) return existing[0]
  const [org] = await db.insert(organization).values({
    id: "org_demo",
    name: "Flowproodz Démo",
    slug: "flowproodz-demo",
  }).returning()
  return org
}
