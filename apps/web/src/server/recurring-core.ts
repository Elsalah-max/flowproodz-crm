import { and, eq, isNull, lte, sql } from "drizzle-orm"
import { db } from "@/db"
import { billingSettings, invoice, invoiceItem, invoiceRecurrence, member, organization, user } from "@/db/schema"
import { addDays, computeTotals, currencyDecimals, withholdingAmount } from "@/lib/invoice-math"
import { addMonthsAnchored } from "@/lib/recurring"
import { todayTunis } from "@/lib/subscription"
import { deliverInvoiceEmail, ensureSettings } from "./billing-core"
import { publicBaseUrl } from "./mailer"
import { sendPlatformMail } from "./platform-mail"
import { newId } from "./util"

// Logique serveur des factures récurrentes (tâche du matin et bouton « Créer maintenant »).

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export async function ownerOf(orgId: string) {
  const [o] = await db
    .select({ email: user.email, name: user.name, lang: user.mailLang })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, orgId), eq(member.role, "owner")))
    .limit(1)
  return o ? { ...o, lang: (o.lang === "en" ? "en" : "fr") as "fr" | "en" } : null
}

export type GeneratedInvoice = { invoiceId: string; number: string; total: number; currency: string; clientName: string; mode: string; emailed: boolean; error: string | null }

/**
 * Crée la facture de la prochaine échéance et avance la date suivante.
 * - par la tâche du matin : seulement si la récurrence est active et l'échéance atteinte (facture datée de l'échéance) ;
 * - « Créer maintenant » (now) : facture datée d'aujourd'hui, l'échéance prévue est considérée comme faite.
 * La ligne est verrouillée : deux exécutions simultanées ne créent jamais deux factures pour la même échéance.
 */
export async function generateRecurringInvoice(recId: string, orgId: string, today: string, opts: { now?: boolean } = {}): Promise<GeneratedInvoice | null> {
  const [org] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, orgId)).limit(1)
  if (!org) return null
  const settings = await ensureSettings(orgId, org.currency)
  const decimals = currencyDecimals(org.currency)

  const made = await db.transaction(async (tx) => {
    const q = tx
      .select()
      .from(invoiceRecurrence)
      .where(and(eq(invoiceRecurrence.id, recId), eq(invoiceRecurrence.organizationId, orgId)))
    // Tâche du matin : une récurrence déjà traitée par une autre exécution est simplement sautée.
    const [r] = await (opts.now ? q.for("update") : q.for("update", { skipLocked: true })).limit(1)
    if (!r) {
      if (opts.now) throw new Error("Facture récurrente introuvable")
      return null
    }
    if (opts.now) {
      if (r.status === "ended") throw new Error("Cette facture récurrente est terminée : modifiez la date de fin pour la relancer.")
    } else if (r.status !== "active" || r.nextDate > today) {
      return null
    }
    const issueDate = opts.now ? today : r.nextDate
    // Sécurité : jamais de facture après la date de fin.
    if (r.endDate && issueDate > r.endDate) {
      await tx.update(invoiceRecurrence).set({ status: "ended", updatedAt: new Date() }).where(eq(invoiceRecurrence.id, r.id))
      if (opts.now) throw new Error("La date de fin est dépassée : modifiez-la pour créer une nouvelle facture.")
      return null
    }
    const totals = computeTotals(r.items, r.applyStamp ? Number(settings.stampAmount) : 0, decimals)
    if (totals.total <= 0) throw new Error("Le total doit être supérieur à zéro")
    const rate = Number(r.withholdingRate)
    const withholding = withholdingAmount(totals.subtotal, totals.taxTotal, rate, decimals)
    const [counter] = await tx
      .update(billingSettings)
      .set({ nextNumber: sql`${billingSettings.nextNumber} + 1` })
      .where(eq(billingSettings.organizationId, orgId))
      .returning({ next: billingSettings.nextNumber, prefix: billingSettings.prefix })
    if (!counter) throw new Error("Réglages de facturation introuvables")
    const invoiceId = newId()
    const number = `${counter.prefix}-${issueDate.slice(0, 4)}-${String(counter.next - 1).padStart(4, "0")}`
    await tx.insert(invoice).values({
      id: invoiceId,
      organizationId: orgId,
      number,
      status: r.mode === "send" ? "sent" : "draft",
      companyId: r.companyId,
      contactId: r.contactId,
      clientName: r.clientName,
      clientAddress: r.clientAddress,
      clientTaxId: r.clientTaxId,
      clientEmail: r.clientEmail,
      issueDate,
      dueDate: addDays(issueDate, r.termsDays),
      template: r.template,
      currency: org.currency,
      subtotal: String(totals.subtotal),
      taxTotal: String(totals.taxTotal),
      stamp: String(totals.stamp),
      total: String(totals.total),
      withholdingRate: String(withholding > 0 ? rate : 0),
      withholding: String(withholding),
      notes: r.notes,
      shareToken: newId().replace(/-/g, ""),
      recurrenceId: r.id,
    })
    await tx.insert(invoiceItem).values(
      r.items.map((i, position) => ({
        id: newId(),
        invoiceId,
        position,
        description: i.description,
        quantity: String(i.quantity),
        unitPrice: String(i.unitPrice),
        taxRate: String(i.taxRate),
      })),
    )
    const next = addMonthsAnchored(r.nextDate, r.intervalMonths, r.anchorDay)
    const ended = !!r.endDate && next > r.endDate
    await tx
      .update(invoiceRecurrence)
      .set({
        nextDate: next,
        status: ended ? "ended" : r.status,
        generatedCount: sql`${invoiceRecurrence.generatedCount} + 1`,
        lastInvoiceId: invoiceId,
        lastRunAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(invoiceRecurrence.id, r.id))
    return { r, invoiceId, number, total: totals.total }
  })
  if (!made) return null

  // Envoi automatique : la facture est émise même si l'e-mail échoue (l'erreur est affichée sur la récurrence).
  let emailed = false
  let error: string | null = null
  if (made.r.mode === "send") {
    if (!made.r.clientEmail) error = "Pas d'adresse e-mail pour ce client : facture créée mais non envoyée."
    else {
      try {
        const owner = await ownerOf(orgId)
        await deliverInvoiceEmail(orgId, { id: made.invoiceId, to: made.r.clientEmail, message: null, lang: owner?.lang ?? "fr", today })
        emailed = true
      } catch (e) {
        error = `E-mail non envoyé : ${e instanceof Error ? e.message : "erreur"}`.slice(0, 300)
      }
    }
    if (error) await db.update(invoiceRecurrence).set({ lastError: error }).where(eq(invoiceRecurrence.id, made.r.id))
  }
  return { invoiceId: made.invoiceId, number: made.number, total: made.total, currency: org.currency, clientName: made.r.clientName, mode: made.r.mode, emailed, error }
}

/** Tâche du matin : crée les factures arrivées à échéance (au plus 3 échéances en retard par récurrence) et prévient le propriétaire. */
export async function runRecurringInvoices(today = todayTunis()) {
  const due = await db
    .select({ id: invoiceRecurrence.id, orgId: invoiceRecurrence.organizationId })
    .from(invoiceRecurrence)
    .innerJoin(organization, eq(organization.id, invoiceRecurrence.organizationId))
    .where(and(eq(invoiceRecurrence.status, "active"), lte(invoiceRecurrence.nextDate, today), eq(organization.isDemo, false), isNull(organization.suspendedAt)))
  const byOrg = new Map<string, GeneratedInvoice[]>()
  const failed: { recurrence: string; error: string }[] = []
  for (const d of due) {
    for (let i = 0; i < 3; i++) {
      try {
        const g = await generateRecurringInvoice(d.id, d.orgId, today)
        if (!g) break
        byOrg.set(d.orgId, [...(byOrg.get(d.orgId) ?? []), g])
      } catch (e) {
        const msg = e instanceof Error ? e.message.slice(0, 200) : "erreur"
        failed.push({ recurrence: d.id, error: msg })
        await db.update(invoiceRecurrence).set({ lastError: msg, lastRunAt: new Date() }).where(eq(invoiceRecurrence.id, d.id))
        break
      }
    }
  }
  let created = 0
  let emailed = 0
  for (const [orgId, list] of byOrg) {
    created += list.length
    emailed += list.filter((g) => g.emailed).length
    await notifyOwner(orgId, list)
  }
  return { due: due.length, created, emailed, failed }
}

async function notifyOwner(orgId: string, list: GeneratedInvoice[]) {
  const owner = await ownerOf(orgId)
  if (!owner) return
  const fr = owner.lang === "fr"
  const money = (g: GeneratedInvoice) => new Intl.NumberFormat(fr ? "fr-FR" : "en-GB", { style: "currency", currency: g.currency }).format(g.total)
  const state = (g: GeneratedInvoice) =>
    g.error ? (fr ? `à vérifier : ${g.error}` : `check: ${g.error}`) : g.emailed ? (fr ? "envoyée au client" : "sent to the client") : fr ? "brouillon à vérifier puis envoyer" : "draft to check and send"
  const lines = list.map((g) => `${g.number} — ${g.clientName} — ${money(g)} — ${state(g)}`)
  const link = `${publicBaseUrl()}/billing/recurring`
  const subject = fr
    ? `${list.length} facture${list.length > 1 ? "s" : ""} récurrente${list.length > 1 ? "s" : ""} créée${list.length > 1 ? "s" : ""}`
    : `${list.length} recurring invoice${list.length > 1 ? "s" : ""} created`
  const intro = fr ? `Bonjour ${owner.name},\n\nVoici les factures créées automatiquement ce matin :` : `Hello ${owner.name},\n\nHere are the invoices created automatically this morning:`
  await sendPlatformMail({
    to: owner.email,
    subject,
    text: [intro, "", ...lines, "", link].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.5"><p>${esc(intro).replace(/\n/g, "<br>")}</p><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><p><a href="${esc(link)}">${fr ? "Voir les factures récurrentes" : "See recurring invoices"}</a></p></div>`,
  })
}
