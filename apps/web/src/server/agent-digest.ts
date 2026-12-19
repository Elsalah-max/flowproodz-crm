import { and, desc, eq, gte, isNotNull, isNull, like, sql } from "drizzle-orm"
import { db } from "@/db"
import { agentAction, agentOwnerQuestion, agentSettings, auditLog, activity, contact, contactNote, conversation, deal, invoice, invoicePayment, member, message, organization, quote, user } from "@/db/schema"
import { currencyDecimals, netToPay, roundTo } from "@/lib/invoice-math"
import { addDays, todayTunis } from "@/lib/subscription"
import { formatAgentDigest } from "./agent-digest-core"
import type { AgentDigestBusiness, AgentDigestInput } from "./agent-digest-core"
import { gaReport } from "./ganalytics"
import { googleAdsReport } from "./google-ads-stats-run"
import { metaAdsReport } from "./meta-ads-run"
import { sendWhatsAppText, WhatsAppError } from "./meta-messaging"
import { questionRef } from "./owner-answer"
import { platformMailEnabled, sendPlatformMail } from "./platform-mail"
import { reviewProspects } from "./prospect-review"
import { reserveDailyOwnerNotice } from "./daily-owner-notice"

// Tâche quotidienne : un seul rapport WhatsApp par espace au propriétaire (numéro réglé dans les réglages de l'Agent).
// Lecture seule côté clients : le rapport ne répond à personne, ne modifie aucune fiche, ne change aucune conversation.

const LIST = 5
const DIGEST_ACTION = "agent.digest"
// Jour d'échéance vu de Tunis (les dates sont enregistrées en UTC), comme le résumé par e-mail.
const dueDay = sql`((${activity.dueDate}) AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Tunis')::date`

/** Rassemble ce que le rapport doit dire pour un espace. Lectures seulement, toutes limitées à l'espace. */
export async function collectAgentDigest(orgId: string, today: string, opts: { since?: Date } = {}): Promise<AgentDigestInput> {
  const since = opts.since ?? new Date(Date.now() - 24 * 3_600_000)
  const [org] = await db.select({ name: organization.name, currency: organization.currency }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [st] = await db.select({ inboxEnabled: agentSettings.inboxEnabled, replyMode: agentSettings.replyMode }).from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
  const count = sql<number>`count(*)::int`

  const sentByChannel = await db
    .select({ channel: conversation.channel, n: count })
    .from(message)
    .innerJoin(conversation, eq(conversation.id, message.conversationId))
    .where(and(eq(conversation.organizationId, orgId), eq(message.byAgent, true), isNotNull(message.delivery), gte(message.createdAt, since)))
    .groupBy(conversation.channel)

  const [{ n: notesAdded } = { n: 0 }] = await db
    .select({ n: count })
    .from(contactNote)
    .where(and(eq(contactNote.organizationId, orgId), eq(contactNote.authorName, "Agent"), gte(contactNote.createdAt, since)))

  // Les réponses approuvées sont déjà comptées dans « réponses envoyées » : on ne garde ici que les autres actions.
  const doneWhere = and(eq(agentAction.organizationId, orgId), eq(agentAction.status, "done"), sql`${agentAction.kind} <> 'reply'`, gte(agentAction.decidedAt, since))
  const doneRows = await db.select({ summary: agentAction.summary }).from(agentAction).where(doneWhere).orderBy(desc(agentAction.decidedAt)).limit(LIST)
  const [{ n: doneCount } = { n: 0 }] = await db.select({ n: count }).from(agentAction).where(doneWhere)

  const pendingWhere = and(eq(agentAction.organizationId, orgId), eq(agentAction.status, "pending"), eq(agentAction.kind, "reply"), eq(agentAction.source, "inbox"))
  const pendingRows = await db
    .select({ subject: conversation.subject })
    .from(agentAction)
    .innerJoin(conversation, eq(conversation.id, agentAction.conversationId))
    .where(pendingWhere)
    .orderBy(desc(agentAction.createdAt))
    .limit(LIST)
  const [{ n: pendingCount } = { n: 0 }] = await db.select({ n: count }).from(agentAction).where(pendingWhere)

  const qWhere = and(eq(agentOwnerQuestion.organizationId, orgId), eq(agentOwnerQuestion.status, "pending"))
  const qRows = await db.select({ id: agentOwnerQuestion.id, question: agentOwnerQuestion.question }).from(agentOwnerQuestion).where(qWhere).orderBy(desc(agentOwnerQuestion.createdAt)).limit(LIST)
  const [{ n: qCount } = { n: 0 }] = await db.select({ n: count }).from(agentOwnerQuestion).where(qWhere)

  // Conversations que l'Agent a passées à l'équipe (en pause) et encore ouvertes.
  const handWhere = and(eq(conversation.organizationId, orgId), eq(conversation.agentPaused, true), eq(conversation.status, "open"), isNotNull(conversation.contactId))
  const handRows = await db.select({ subject: conversation.subject }).from(conversation).where(handWhere).orderBy(desc(conversation.updatedAt)).limit(LIST)
  const [{ n: handCount } = { n: 0 }] = await db.select({ n: count }).from(conversation).where(handWhere)

  const [{ n: unmatched } = { n: 0 }] = await db
    .select({ n: count })
    .from(conversation)
    .where(and(eq(conversation.organizationId, orgId), eq(conversation.status, "open"), isNull(conversation.contactId), like(conversation.subject, "À rapprocher%")))

  const open = and(eq(activity.organizationId, orgId), eq(activity.done, false))
  const [{ n: tasksToday } = { n: 0 }] = await db.select({ n: count }).from(activity).where(and(open, sql`${dueDay} = ${today}::date`))
  const [{ n: overdue } = { n: 0 }] = await db.select({ n: count }).from(activity).where(and(open, sql`${dueDay} < ${today}::date`))

  const currency = org?.currency ?? "TND"
  const business = await collectBusinessSection(orgId, today, since, currency).catch((e) => {
    console.error("[agent] section business du rapport", e)
    return undefined
  })

  return {
    orgName: org?.name ?? "",
    today,
    inboxEnabled: st?.inboxEnabled ?? false,
    replyMode: st?.replyMode ?? "validation",
    sentByChannel,
    notesAdded,
    actionsDone: { count: doneCount, items: doneRows.map((r) => r.summary) },
    pendingReplies: { count: pendingCount, items: pendingRows.map((r) => r.subject) },
    questions: { count: qCount, items: qRows.map((r) => ({ ref: questionRef(r.id), text: r.question })) },
    handoffs: { count: handCount, items: handRows.map((r) => r.subject) },
    unmatched,
    tasksToday,
    overdue,
    business,
  }
}

async function collectBusinessSection(orgId: string, today: string, since: Date, currency: string): Promise<AgentDigestBusiness> {
  const count = sql<number>`count(*)::int`
  const month = today.slice(0, 7)
  const decimals = currencyDecimals(currency)
  const [
    [{ n: newLeads24h } = { n: 0 }],
    [{ n: quotesSent24h } = { n: 0 }],
    [{ n: quotesAccepted24h } = { n: 0 }],
    [{ n: dealsWon24h } = { n: 0 }],
    invs,
    pays,
    prospects,
    ga,
    metaAds,
    gAds,
  ] = await Promise.all([
    db.select({ n: count }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), gte(contact.createdAt, since))),
    db.select({ n: count }).from(quote).where(and(eq(quote.organizationId, orgId), sql`${quote.status} <> 'draft'`, gte(quote.updatedAt, since))),
    db.select({ n: count }).from(quote).where(and(eq(quote.organizationId, orgId), eq(quote.status, "accepted"), gte(quote.decidedAt, since))),
    db.select({ n: count }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.stage, "Gagnée"), gte(deal.updatedAt, since))),
    db.select().from(invoice).where(and(eq(invoice.organizationId, orgId), eq(invoice.status, "sent"))),
    db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount, paidAt: invoicePayment.paidAt }).from(invoicePayment).where(eq(invoicePayment.organizationId, orgId)),
    reviewProspects(orgId, { count: 3, focus: "tous" }).catch(() => null),
    gaReport(orgId, addDays(today, -7), today).catch(() => null),
    metaAdsReport(orgId, "last_7d", currency).catch(() => null),
    googleAdsReport(orgId, "last_7d", currency, today).catch(() => null),
  ])

  const paidByInv = new Map<string, number>()
  for (const p of pays) paidByInv.set(p.invoiceId, (paidByInv.get(p.invoiceId) ?? 0) + Number(p.amount))
  const cashedMonth = roundTo(
    pays.filter((p) => p.paidAt.startsWith(month)).reduce((a, p) => a + Number(p.amount), 0),
    decimals,
  )
  const overdueInvs = invs
    .map((i) => ({ dueDate: i.dueDate, balance: roundTo(netToPay(Number(i.total), Number(i.withholding), decimals) - (paidByInv.get(i.id) ?? 0), decimals) }))
    .filter((x) => x.balance > 0 && x.dueDate < today)

  const adsParts: string[] = []
  if (metaAds && metaAds.connected && !("error" in metaAds && metaAds.error) && "totals" in metaAds && metaAds.totals) {
    adsParts.push(`Meta ${roundTo(metaAds.totals.spend, 2)} ${metaAds.currency} → ${metaAds.totals.crmLeads} prospects CRM`)
  }
  if (gAds && gAds.connected && "totals" in gAds && gAds.totals) {
    adsParts.push(`Google ${roundTo(gAds.totals.spend, 2)} ${gAds.currency} → ${gAds.totals.crmLeads} prospects CRM`)
  }

  const hotList = (prospects && "selection" in prospects && prospects.selection ? prospects.selection : []).slice(0, 3).map((p) => `${p.nom} (${p.niveau})`)

  return {
    currency,
    newLeads24h,
    quotesSent24h,
    quotesAccepted24h,
    dealsWon24h,
    cashedMonth,
    overdueInvoicesCount: overdueInvs.length,
    overdueInvoicesTotal: roundTo(overdueInvs.reduce((a, x) => a + x.balance, 0), decimals),
    hotProspects: hotList,
    siteUsers7d: ga ? ga.totals.users : null,
    adsSummary7d: adsParts.length ? adsParts.join(" · ") : null,
  }
}

/** Respecte aussi les rapports envoyés avant l'ajout de la réservation. */
const alreadySent = async (orgId: string, today: string) => {
  const [r] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.organizationId, orgId), eq(auditLog.action, DIGEST_ACTION), eq(auditLog.summary, `Rapport du ${today}`)))
    .limit(1)
  return !!r
}

/** Envoie le rapport du matin à chaque propriétaire qui a réglé son numéro WhatsApp. Ne lève jamais d'erreur d'un espace vers les autres. */
export async function runAgentDigest(today = todayTunis(), send: typeof sendWhatsAppText = sendWhatsAppText) {
  const orgs = await db
    .select({ orgId: agentSettings.organizationId, ownerWhatsapp: agentSettings.ownerWhatsapp })
    .from(agentSettings)
    .innerJoin(organization, eq(organization.id, agentSettings.organizationId))
    .where(and(eq(organization.isDemo, false), isNull(organization.suspendedAt), isNotNull(agentSettings.ownerWhatsapp)))

  let sent = 0
  let skipped = 0
  const failed: string[] = []
  for (const o of orgs) {
    if (!o.ownerWhatsapp) continue
    try {
      if (await alreadySent(o.orgId, today)) {
        skipped++
        continue
      }
      const digestData = await collectAgentDigest(o.orgId, today)
      const text = formatAgentDigest(digestData)
      const notice = await reserveDailyOwnerNotice(o.orgId, DIGEST_ACTION, today, `Rapport du ${today}`)
      if (!notice) {
        skipped++
        continue
      }
      try {
        await send(o.orgId, o.ownerWhatsapp, text)
      } catch (waErr) {
        // Après un délai dépassé, WhatsApp peut avoir accepté le rapport.
        // Le secours e-mail et la réémission exigent un refus certain.
        if (!(waErr instanceof WhatsAppError && waErr.rejected)) throw waErr
        const delivery = await sendDigestFallbackEmail(o.orgId, digestData.orgName, today, text)
        if (delivery === "rejected") await notice.release()
        if (delivery !== "sent") throw waErr
      }
      await notice.sent()
      sent++
    } catch (e) {
      // Cause fréquente : WhatsApp n'autorise un message libre que dans les 24 h après le dernier message du propriétaire.
      console.error("[agent] rapport du matin", e)
      failed.push(o.orgId)
    }
  }
  return { orgs: orgs.length, sent, skipped, failed: failed.length }
}

async function sendDigestFallbackEmail(orgId: string, orgName: string, today: string, text: string): Promise<"sent" | "rejected" | "uncertain"> {
  if (!platformMailEnabled()) return "rejected"
  const [owner] = await db
    .select({ email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, orgId), eq(member.role, "owner")))
    .limit(1)
  if (!owner?.email) return "rejected"
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const delivery = await sendPlatformMail({
    to: owner.email,
    subject: `📋 Rapport quotidien Flowproodz (${today}) — ${orgName}`,
    text: `${text}\n\n(Envoyé par e-mail car la fenêtre WhatsApp de 24 h était fermée — envoyez un simple « salut » à votre Agent sur WhatsApp pour réactiver la réception directe sur WhatsApp demain matin.)`,
    html: `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.6;white-space:pre-wrap">${esc(text)}</div><hr style="border:none;border-top:1px solid #eee;margin:16px 0"><p style="color:#666;font-size:13px">Envoyé par e-mail car la fenêtre WhatsApp de 24 h était fermée — envoyez un simple « salut » à votre Agent sur WhatsApp pour recevoir le rapport directement sur WhatsApp demain à 08h00.</p>`,
  })
  if (delivery.sent) return "sent"
  if (/\b535\b/.test(delivery.error ?? "")) return "rejected"
  return "uncertain"
}
