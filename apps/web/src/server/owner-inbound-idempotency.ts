import { sql } from "drizzle-orm"
import { db } from "@/db"

/**
 * Atomically claims an inbound owner webhook. Meta/Kapso may retry the same
 * event, and those retries must not call the Agent or send a second reply.
 * If an old deployment has not run migration 062 yet, fail open so receiving
 * WhatsApp messages is not taken offline; the migration is required for the
 * durable protection.
 */
export async function claimOwnerInbound(orgId: string, channel: string, externalId: string): Promise<boolean> {
  const id = externalId.trim()
  if (!id) return true
  try {
    const result = await db.execute(sql`
      INSERT INTO agent_owner_inbound_receipt (organization_id, channel, external_id)
      VALUES (${orgId}, ${channel}, ${id})
      ON CONFLICT (organization_id, channel, external_id) DO NOTHING
      RETURNING external_id
    `)
    return result.rows.length > 0
  } catch (error) {
    console.error("[agent] idempotence webhook propriétaire", error)
    return true
  }
}
