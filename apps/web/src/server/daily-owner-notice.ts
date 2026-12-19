import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { auditLog } from "@/db/schema"

/** Reserve the external side effect before sending, even across processes. */
export async function reserveDailyOwnerNotice(organizationId: string, action: string, day: string, summary: string) {
  const id = `daily-owner:${action}:${day}:${organizationId}`
  const pendingAction = `${action}.reserved`
  const [claim] = await db.insert(auditLog)
    .values({ id, organizationId, userName: "Agent", action: pendingAction, summary })
    .onConflictDoNothing({ target: auditLog.id })
    .returning({ id: auditLog.id })
  if (!claim) return null

  const reservation = and(eq(auditLog.id, id), eq(auditLog.action, pendingAction))
  return {
    sent: () => db.update(auditLog).set({ action }).where(reservation),
    release: () => db.delete(auditLog).where(reservation),
  }
}
