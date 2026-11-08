// Tâche quotidienne : rappels d'abonnement (J-3, échéance, suspension) aux propriétaires des espaces clients.
import { and, eq, isNotNull, isNull } from "drizzle-orm"
import { db } from "@/db"
import { member, organization, user } from "@/db/schema"
import { reminderToSend, subscriptionOf, todayTunis } from "@/lib/subscription"
import { sendPlatformMail, subscriptionMail } from "./platform-mail"

export async function runSubscriptionReminders(today = todayTunis()) {
  const orgs = await db
    .select({ id: organization.id, name: organization.name, paidUntil: organization.paidUntil, suspendedAt: organization.suspendedAt, lastReminder: organization.lastReminder, graceDays: organization.graceDays, reminderDays: organization.reminderDays })
    .from(organization)
    .where(and(isNotNull(organization.paidUntil), isNull(organization.suspendedAt)))
  const sent: { org: string; stage: string; to: string[]; ok: boolean }[] = []
  for (const org of orgs) {
    const stage = reminderToSend(org, today)
    if (!stage || !org.paidUntil) continue
    const sub = subscriptionOf(org, today)
    const owners = await db
      .select({ email: user.email })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, org.id), eq(member.role, "owner")))
    const mail = subscriptionMail(stage, org.name, org.paidUntil, sub.cutoff ?? org.paidUntil, sub.graceDays)
    const results = await Promise.all(owners.map((o) => sendPlatformMail({ to: o.email, ...mail })))
    const ok = results.some((r) => r.sent)
    // Noté seulement si au moins un e-mail est parti : sinon on réessaie demain.
    if (ok) await db.update(organization).set({ lastReminder: `${org.paidUntil}:${stage}` }).where(eq(organization.id, org.id))
    sent.push({ org: org.name, stage, to: owners.map((o) => o.email), ok })
  }
  return { today, checked: orgs.length, sent }
}
