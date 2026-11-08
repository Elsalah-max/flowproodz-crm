// Tâche quotidienne : résumé du matin (tâches du jour, retards, nouveaux prospects) envoyé à chaque utilisateur.
import { and, asc, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, contact, member, organization, user } from "@/db/schema"
import { subscriptionOf, todayTunis } from "@/lib/subscription"
import { digestMail, sendPlatformMail } from "./platform-mail"
import type { DigestData, DigestItem } from "./platform-mail"

const MAX_ITEMS = 8
// Jour d'échéance vu de Tunis (les dates sont enregistrées en UTC).
const dueDay = sql`((${activity.dueDate}) AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Tunis')::date`
const contactName = sql<string | null>`nullif(trim(${contact.firstName} || ' ' || ${contact.lastName}), '')`

async function orgDigest(orgId: string, today: string) {
  const base = and(eq(activity.organizationId, orgId), eq(activity.done, false))
  const pick = {
    title: activity.title,
    type: activity.type,
    due: sql<string | null>`to_char(((${activity.dueDate}) AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Tunis'), 'YYYY-MM-DD HH24:MI')`,
    contact: contactName,
  }
  const tasks = await db
    .select(pick)
    .from(activity)
    .leftJoin(contact, eq(contact.id, activity.contactId))
    .where(and(base, sql`${dueDay} = ${today}::date`))
    .orderBy(asc(activity.dueDate))
    .limit(MAX_ITEMS)
  const overdueWhere = and(base, sql`${dueDay} < ${today}::date`)
  const overdue = await db
    .select(pick)
    .from(activity)
    .leftJoin(contact, eq(contact.id, activity.contactId))
    .where(overdueWhere)
    .orderBy(desc(activity.dueDate))
    .limit(MAX_ITEMS)
  const [{ n: overdueCount } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(activity).where(overdueWhere)
  const leadsWhere = and(eq(contact.organizationId, orgId), eq(contact.archived, false), gte(contact.createdAt, sql`now() - interval '24 hours'`))
  const leads = await db
    .select({ name: contactName, source: contact.source })
    .from(contact)
    .where(leadsWhere)
    .orderBy(desc(contact.createdAt))
    .limit(MAX_ITEMS)
  const [{ n: leadsCount } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(contact).where(leadsWhere)
  const toItem = (r: (typeof tasks)[number], withDate: boolean): DigestItem => ({
    type: r.type,
    title: r.title,
    // Heure seule pour aujourd'hui ; date pour les retards. Minuit = pas d'heure précise.
    when: r.due ? (withDate ? r.due.slice(0, 10) : r.due.slice(11) === "00:00" ? null : r.due.slice(11)) : null,
    contact: r.contact,
  })
  return {
    tasks: tasks.map((r) => toItem(r, false)),
    overdue: overdue.map((r) => toItem(r, true)),
    overdueCount,
    leads: leads.map((l) => ({ name: l.name ?? "—", source: l.source })),
    leadsCount,
  }
}

export async function runDailyDigest(today = todayTunis()) {
  const users = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      lang: user.mailLang,
      orgId: organization.id,
      orgName: organization.name,
      paidUntil: organization.paidUntil,
      suspendedAt: organization.suspendedAt,
      graceDays: organization.graceDays,
      reminderDays: organization.reminderDays,
    })
    .from(user)
    .innerJoin(member, eq(member.userId, user.id))
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(eq(user.dailyDigest, true), or(isNull(user.lastDigest), lt(user.lastDigest, today))))
  const cache = new Map<string, Awaited<ReturnType<typeof orgDigest>>>()
  const sent: { to: string; ok: boolean }[] = []
  let empty = 0
  for (const u of users) {
    if (subscriptionOf(u, today).state === "suspended") continue
    let d = cache.get(u.orgId)
    if (!d) {
      d = await orgDigest(u.orgId, today)
      cache.set(u.orgId, d)
    }
    // Rien à signaler : pas d'e-mail.
    if (!d.tasks.length && !d.overdueCount && !d.leadsCount) {
      empty++
      continue
    }
    const data: DigestData = { name: u.name, orgName: u.orgName, today, ...d }
    const res = await sendPlatformMail({ to: u.email, ...digestMail(u.lang === "en" ? "en" : "fr", data) })
    if (res.sent) await db.update(user).set({ lastDigest: today }).where(eq(user.id, u.id))
    sent.push({ to: u.email, ok: res.sent })
  }
  return { users: users.length, empty, sent: sent.length, failed: sent.filter((s) => !s.ok).length }
}
