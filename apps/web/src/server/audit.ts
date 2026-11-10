import { getRequestHeaders } from "@tanstack/react-start/server"
import { eq, lt } from "drizzle-orm"
import { db } from "@/db"
import { auditLog, member } from "@/db/schema"
import { newId } from "./util"

// Journal des actions (serveur seulement). N'échoue jamais : une action ne doit pas être bloquée par le journal.

export type Actor = { userId?: string | null; name?: string | null }

function clientIp() {
  try {
    const h = getRequestHeaders()
    return (h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "").slice(0, 60) || null
  } catch {
    return null
  }
}

/** Note une action dans le journal de l'espace. */
export async function audit(orgId: string, actor: Actor | null, action: string, summary: string, target?: { type: string; id: string }) {
  try {
    await db.insert(auditLog).values({
      id: newId(),
      organizationId: orgId,
      userId: actor?.userId ?? null,
      userName: (actor?.name ?? "").slice(0, 120),
      action,
      summary: summary.slice(0, 500),
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      ip: clientIp(),
    })
  } catch (e) {
    console.error("[audit]", e)
  }
}

/** Même chose quand on ne connaît que l'utilisateur (connexion) : son espace est retrouvé. */
export async function auditUser(userId: string, name: string, action: string, summary: string) {
  const [m] = await db.select({ orgId: member.organizationId }).from(member).where(eq(member.userId, userId)).limit(1)
  if (m) await audit(m.orgId, { userId, name }, action, summary)
}

/** Le journal est conservé 12 mois (voir la politique de confidentialité). */
export async function purgeAuditLog() {
  const r = await db.delete(auditLog).where(lt(auditLog.createdAt, new Date(Date.now() - 365 * 86_400_000))).returning({ id: auditLog.id })
  return r.length
}

/** Raccourci depuis le contexte d'une fonction serveur. */
export const auditS = (s: { organizationId: string; userId: string; name: string }, action: string, summary: string, target?: { type: string; id: string }) =>
  audit(s.organizationId, { userId: s.userId, name: s.name }, action, summary, target)
