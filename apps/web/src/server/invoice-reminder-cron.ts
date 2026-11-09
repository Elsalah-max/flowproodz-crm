// Tâche quotidienne : relance par e-mail des factures en retard des clients de chaque espace (si activée).
import { and, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm"
import { db } from "@/db"
import { billingSettings, integrationEmail, invoice, member, organization, user } from "@/db/schema"
import { addDays } from "@/lib/invoice-math"
import { todayTunis } from "@/lib/subscription"
import { deliverInvoiceEmail, paidByInvoice } from "./billing-core"

/** Prochaine relance : N jours après l'échéance, puis N jours après la relance précédente. */
export function reminderDue(inv: { dueDate: string; lastRemindedOn: string | null; reminderCount: number }, every: number, max: number, today: string) {
  if (inv.reminderCount >= max) return false
  const from = inv.lastRemindedOn && inv.lastRemindedOn > inv.dueDate ? inv.lastRemindedOn : inv.dueDate
  return addDays(from, every) <= today
}

export async function runInvoiceReminders(today = todayTunis()) {
  const orgs = await db
    .select({ id: organization.id, every: billingSettings.remindEveryDays, max: billingSettings.remindMax })
    .from(billingSettings)
    .innerJoin(organization, eq(organization.id, billingSettings.organizationId))
    .innerJoin(integrationEmail, eq(integrationEmail.organizationId, organization.id))
    .where(and(eq(billingSettings.autoRemind, true), isNull(organization.suspendedAt), eq(organization.isDemo, false)))
  let checked = 0
  let sent = 0
  const failed: { invoice: string; error: string }[] = []
  for (const org of orgs) {
    const invoices = await db
      .select({
        id: invoice.id,
        number: invoice.number,
        total: invoice.total,
        withholding: invoice.withholding,
        dueDate: invoice.dueDate,
        clientEmail: invoice.clientEmail,
        reminderCount: invoice.reminderCount,
        lastRemindedOn: invoice.lastRemindedOn,
      })
      .from(invoice)
      .where(
        and(
          eq(invoice.organizationId, org.id),
          eq(invoice.status, "sent"),
          lt(invoice.dueDate, today),
          isNotNull(invoice.clientEmail),
          gt(invoice.total, sql`0`),
          lt(invoice.reminderCount, org.max),
        ),
      )
    if (invoices.length === 0) continue
    const paid = await paidByInvoice(org.id, invoices.map((i) => i.id))
    const [owner] = await db
      .select({ lang: user.mailLang })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, org.id), eq(member.role, "owner")))
      .limit(1)
    const lang = owner?.lang === "en" ? "en" : "fr"
    for (const inv of invoices) {
      if (Number(inv.total) - Number(inv.withholding) - (paid.get(inv.id) ?? 0) <= 0.0005) continue
      if (!reminderDue(inv, org.every, org.max, today)) continue
      checked++
      try {
        await deliverInvoiceEmail(org.id, { id: inv.id, to: inv.clientEmail!, message: null, lang, today })
        sent++
      } catch (e) {
        failed.push({ invoice: inv.number, error: e instanceof Error ? e.message.slice(0, 160) : "erreur" })
      }
    }
  }
  return { orgs: orgs.length, due: checked, sent, failed }
}
