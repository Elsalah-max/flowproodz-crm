// Moteur des automatisations e-mail (code serveur pur, appelé par les formulaires, l'API, l'Inbox, les opportunités
// et la tâche du matin). Une erreur d'envoi n'empêche jamais l'action d'origine : elle est notée dans l'historique.
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, notExists, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, automation, automationLog, contact, conversation, deal, integrationEmail, message, organization } from "@/db/schema"
import { AUTO_ORIGINS, renderTemplate } from "@/lib/automations"
import type { AutomationKind, TemplateVars } from "@/lib/automations"
import { addDays } from "@/lib/invoice-math"
import { todayTunis } from "@/lib/subscription"
import { sendOrgMail } from "./mailer"
import { newId } from "./util"

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Corps HTML simple à partir du texte (retours à la ligne conservés). */
export function automationHtml(text: string) {
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#222">${esc(text).replace(/\n/g, "<br>")}</div>`
}

type ActiveAutomation = typeof automation.$inferSelect & { orgName: string }

/** Automatisation active pour cet espace (espace réel, non suspendu, envoi d'e-mails configuré), sinon null. */
async function activeAutomation(orgId: string, kind: AutomationKind): Promise<ActiveAutomation | null> {
  const [row] = await db
    .select({ a: automation, orgName: organization.name })
    .from(automation)
    .innerJoin(organization, eq(organization.id, automation.organizationId))
    .innerJoin(integrationEmail, eq(integrationEmail.organizationId, automation.organizationId))
    .where(
      and(
        eq(automation.organizationId, orgId),
        eq(automation.kind, kind),
        eq(automation.enabled, true),
        eq(organization.isDemo, false),
        isNull(organization.suspendedAt),
      ),
    )
    .limit(1)
  return row ? { ...row.a, orgName: row.orgName } : null
}

const varsOf = (c: { firstName: string; lastName: string }, orgName: string): TemplateVars => ({
  prenom: c.firstName.trim() || c.lastName.trim(),
  nom: c.lastName.trim(),
  entreprise: orgName,
})

/**
 * Envoie une fois (et une seule) l'e-mail d'une automatisation pour un déclencheur donné.
 * Retourne l'objet et le texte envoyés, ou null si déjà envoyé / échec.
 */
async function sendOnce(a: ActiveAutomation, ref: string, c: { id: string; email: string; firstName: string; lastName: string }) {
  const id = newId()
  const vars = varsOf(c, a.orgName)
  const subject = renderTemplate(a.subject, vars).slice(0, 250)
  const text = renderTemplate(a.body, vars)
  // L'index unique (espace, type, déclencheur) garantit un seul envoi, même si deux requêtes arrivent ensemble.
  const claimed = await db
    .insert(automationLog)
    .values({ id, organizationId: a.organizationId, kind: a.kind, ref, contactId: c.id, sentTo: c.email, subject })
    .onConflictDoNothing()
    .returning({ id: automationLog.id })
  if (claimed.length === 0) return null
  try {
    await sendOrgMail(a.organizationId, { to: c.email, subject, text, html: automationHtml(text) })
    await db.update(automationLog).set({ status: "sent" }).where(eq(automationLog.id, id))
    return { subject, text }
  } catch (e) {
    await db
      .update(automationLog)
      .set({ status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "erreur" })
      .where(eq(automationLog.id, id))
    return null
  }
}

const safe = async (label: string, fn: () => Promise<unknown>) => {
  try {
    await fn()
  } catch (e) {
    console.error(`[automation] ${label}`, e)
  }
}

async function contactFor(orgId: string, contactId: string) {
  const [c] = await db
    .select({ id: contact.id, email: contact.email, firstName: contact.firstName, lastName: contact.lastName })
    .from(contact)
    .where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId), eq(contact.archived, false)))
    .limit(1)
  return c?.email ? { ...c, email: c.email } : null
}

/** Nouveau prospect : e-mail de remerciement immédiat. */
export function onNewLead(orgId: string, contactId: string, origin: string) {
  return safe("lead_welcome", async () => {
    const a = await activeAutomation(orgId, "lead_welcome")
    if (!a) return
    if (origin === "manual" ? !a.includeManual : !(AUTO_ORIGINS as readonly string[]).includes(origin)) return
    const c = await contactFor(orgId, contactId)
    if (c) await sendOnce(a, contactId, c)
  })
}

/** Message écrit reçu d'un contact : accusé de réception (au plus un par conversation et par jour), gardé dans l'Inbox. */
export function onMessageReceived(orgId: string, conversationId: string, contactId: string, channel: string) {
  return safe("message_autoreply", async () => {
    // Réponse par e-mail seulement aux messages écrits (pas à un WhatsApp ni à un appel).
    if (channel === "WhatsApp" || channel === "Téléphone") return
    const a = await activeAutomation(orgId, "message_autoreply")
    if (!a) return
    const c = await contactFor(orgId, contactId)
    if (!c) return
    const sent = await sendOnce(a, `${conversationId}:${todayTunis()}`, c)
    if (!sent) return
    await db.insert(message).values({
      id: newId(),
      conversationId,
      content: sent.text,
      authorId: null,
      authorName: "Réponse automatique",
      fromCustomer: false,
      delivery: "email",
      sentTo: c.email,
    })
  })
}

/** Opportunité gagnée : remerciement au contact lié (une seule fois par opportunité). */
export function onDealWon(orgId: string, dealId: string) {
  return safe("deal_won", async () => {
    const a = await activeAutomation(orgId, "deal_won")
    if (!a) return
    const [d] = await db
      .select({ contactId: deal.contactId })
      .from(deal)
      .where(and(eq(deal.id, dealId), eq(deal.organizationId, orgId), eq(deal.stage, "Gagnée")))
      .limit(1)
    if (!d?.contactId) return
    const c = await contactFor(orgId, d.contactId)
    if (c) await sendOnce(a, dealId, c)
  })
}

/** Début de journée à Tunis (UTC+1, sans heure d'été). */
const tunisDayStart = (day: string) => new Date(`${day}T00:00:00+01:00`)

/**
 * Tâche du matin : relance des prospects qui n'ont pas avancé N jours après leur arrivée.
 * Pas de relance si le prospect est devenu client, a une opportunité, a écrit, ou si l'équipe a noté une activité.
 */
export async function runLeadFollowups(today = todayTunis()) {
  const autos = await db
    .select({ a: automation, orgName: organization.name })
    .from(automation)
    .innerJoin(organization, eq(organization.id, automation.organizationId))
    .innerJoin(integrationEmail, eq(integrationEmail.organizationId, automation.organizationId))
    .where(
      and(
        eq(automation.kind, "lead_followup"),
        eq(automation.enabled, true),
        isNotNull(automation.enabledAt),
        eq(organization.isDemo, false),
        isNull(organization.suspendedAt),
      ),
    )
  let due = 0
  let sent = 0
  for (const { a: row, orgName } of autos) {
    const a = { ...row, orgName }
    const origins: string[] = [...AUTO_ORIGINS, ...(a.includeManual ? ["manual"] : [])]
    // Arrivé au plus tard il y a N jours, et après l'activation (jamais les anciens prospects d'un coup).
    const before = tunisDayStart(addDays(today, -a.delayDays + 1))
    const candidates = await db
      .select({ id: contact.id, email: contact.email, firstName: contact.firstName, lastName: contact.lastName })
      .from(contact)
      .where(
        and(
          eq(contact.organizationId, a.organizationId),
          eq(contact.status, "prospect"),
          eq(contact.archived, false),
          isNotNull(contact.email),
          inArray(contact.origin, origins),
          gte(contact.createdAt, a.enabledAt!),
          lt(contact.createdAt, before),
          notExists(
            db
              .select({ x: sql`1` })
              .from(automationLog)
              .where(and(eq(automationLog.organizationId, a.organizationId), eq(automationLog.kind, "lead_followup"), eq(automationLog.ref, contact.id))),
          ),
          notExists(db.select({ x: sql`1` }).from(deal).where(and(eq(deal.contactId, contact.id), eq(deal.archived, false)))),
          notExists(db.select({ x: sql`1` }).from(activity).where(eq(activity.contactId, contact.id))),
          notExists(
            db
              .select({ x: sql`1` })
              .from(message)
              .innerJoin(conversation, eq(conversation.id, message.conversationId))
              .where(and(eq(conversation.contactId, contact.id), eq(message.fromCustomer, true))),
          ),
        ),
      )
      .orderBy(desc(contact.createdAt))
      .limit(200)
    for (const c of candidates) {
      due++
      if (await sendOnce(a, c.id, { ...c, email: c.email! })) sent++
    }
  }
  return { orgs: autos.length, due, sent }
}
