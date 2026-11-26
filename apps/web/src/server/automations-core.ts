// Moteur des automatisations (e-mail ou WhatsApp selon ce que le contact a et ce que l'entreprise a connecté), appelé par
// les formulaires, l'API, l'Inbox, les opportunités et la tâche du matin. Une erreur d'envoi n'empêche jamais l'action
// d'origine : elle est notée dans l'historique, et une relance WhatsApp qui bute sur la fenêtre de 24 h (voir
// meta-messaging.ts) devient une tâche pour l'équipe au lieu de disparaître en silence.
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, notExists, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, automation, automationLog, contact, conversation, deal, integrationEmail, message, organization } from "@/db/schema"
import { AUTO_ORIGINS, renderTemplate } from "@/lib/automations"
import type { AutomationKind, TemplateVars } from "@/lib/automations"
import { addDays } from "@/lib/invoice-math"
import { todayTunis } from "@/lib/subscription"
import { orgHasAgent } from "./agent-llm"
import { sendOrgMail } from "./mailer"
import { newId } from "./util"

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Corps HTML simple à partir du texte (retours à la ligne conservés). */
export function automationHtml(text: string) {
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#222">${esc(text).replace(/\n/g, "<br>")}</div>`
}

type ActiveAutomation = typeof automation.$inferSelect & { orgName: string }
type AutomationContact = { id: string; email: string | null; phone: string | null; firstName: string; lastName: string }

/** Automatisation active pour cet espace (espace réel, non suspendu), sinon null. Le canal (e-mail ou WhatsApp) se décide ensuite, par contact. */
async function activeAutomation(orgId: string, kind: AutomationKind): Promise<ActiveAutomation | null> {
  const [row] = await db
    .select({ a: automation, orgName: organization.name })
    .from(automation)
    .innerJoin(organization, eq(organization.id, automation.organizationId))
    .where(and(eq(automation.organizationId, orgId), eq(automation.kind, kind), eq(automation.enabled, true), eq(organization.isDemo, false), isNull(organization.suspendedAt)))
    .limit(1)
  return row ? { ...row.a, orgName: row.orgName } : null
}

const varsOf = (c: { firstName: string; lastName: string }, orgName: string): TemplateVars => ({
  prenom: c.firstName.trim() || c.lastName.trim(),
  nom: c.lastName.trim(),
  entreprise: orgName,
})

type Channel = { via: "whatsapp" | "email"; to: string }

/** WhatsApp si le contact a un numéro ET que l'espace a connecté WhatsApp (préféré : plus direct) ; sinon e-mail si les deux existent ; sinon aucun. */
async function channelFor(orgId: string, c: { email: string | null; phone: string | null }): Promise<Channel | null> {
  if (c.phone) {
    const { whatsappConnection } = await import("./meta-messaging")
    if (await whatsappConnection(orgId)) return { via: "whatsapp", to: c.phone }
  }
  if (c.email) {
    const [row] = await db.select({ id: integrationEmail.organizationId }).from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
    if (row) return { via: "email", to: c.email }
  }
  return null
}

/**
 * Envoie une fois (et une seule) le message d'une automatisation pour un déclencheur donné, par WhatsApp ou e-mail.
 * Retourne l'objet et le texte envoyés, ou null si aucun canal n'est disponible (rien n'est marqué envoyé : un essai
 * ultérieur, par exemple après connexion de WhatsApp, pourra réussir), ou si l'envoi a échoué.
 */
async function sendOnce(a: ActiveAutomation, ref: string, c: AutomationContact) {
  const channel = await channelFor(a.organizationId, c)
  if (!channel) return null
  const id = newId()
  const vars = varsOf(c, a.orgName)
  const subject = renderTemplate(a.subject, vars).slice(0, 250)
  const text = renderTemplate(a.body, vars)
  // L'index unique (espace, type, déclencheur) garantit un seul envoi, même si deux requêtes arrivent ensemble.
  const claimed = await db
    .insert(automationLog)
    .values({ id, organizationId: a.organizationId, kind: a.kind, ref, contactId: c.id, sentTo: channel.to, subject })
    .onConflictDoNothing()
    .returning({ id: automationLog.id })
  if (claimed.length === 0) return null
  try {
    if (channel.via === "whatsapp") {
      const { sendWhatsAppText } = await import("./meta-messaging")
      await sendWhatsAppText(a.organizationId, channel.to, text)
    } else {
      await sendOrgMail(a.organizationId, { to: channel.to, subject, text, html: automationHtml(text) })
    }
    await db.update(automationLog).set({ status: "sent" }).where(eq(automationLog.id, id))
    return { subject, text }
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : "erreur"
    await db.update(automationLog).set({ status: "failed", error: msg }).where(eq(automationLog.id, id))
    // Fenêtre WhatsApp de 24 h dépassée (voir meta-messaging.ts) : le contact n'est jamais perdu en silence,
    // une tâche prévient l'équipe de le relancer autrement (téléphone, e-mail, ou attendre qu'il écrive).
    if (channel.via === "whatsapp" && /24 h/.test(msg)) {
      await db.insert(activity).values({
        id: newId(),
        organizationId: a.organizationId,
        type: "Tâche",
        title: `Relance à faire à la main : ${`${c.firstName} ${c.lastName}`.trim() || "Contact"}`.slice(0, 200),
        description: `La relance automatique n'a pas pu partir sur WhatsApp (${msg}). Contactez-le autrement, ou attendez qu'il écrive pour que l'Agent reprenne la main.`,
        dueDate: new Date(),
        contactId: c.id,
      })
    }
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

async function contactFor(orgId: string, contactId: string): Promise<AutomationContact | null> {
  const [c] = await db
    .select({ id: contact.id, email: contact.email, phone: contact.phone, firstName: contact.firstName, lastName: contact.lastName })
    .from(contact)
    .where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId), eq(contact.archived, false)))
    .limit(1)
  return c && (c.email || c.phone) ? c : null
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

/** Automatisation « accusé de réception » active, sans exiger l'e-mail connecté (peut n'envoyer que par WhatsApp). */
async function activeMessageAutoreply(orgId: string): Promise<ActiveAutomation | null> {
  const [row] = await db
    .select({ a: automation, orgName: organization.name })
    .from(automation)
    .innerJoin(organization, eq(organization.id, automation.organizationId))
    .where(and(eq(automation.organizationId, orgId), eq(automation.kind, "message_autoreply"), eq(automation.enabled, true), eq(organization.isDemo, false), isNull(organization.suspendedAt)))
    .limit(1)
  return row ? { ...row.a, orgName: row.orgName } : null
}

/** L'Agent (pack ia) est déjà réglé pour répondre lui-même automatiquement sur ce canal : l'accusé de réception générique ferait doublon. */
async function agentWillAutoReply(orgId: string, channel: string) {
  if (channel !== "E-mail" && channel !== "WhatsApp") return false
  if (!(await orgHasAgent(orgId))) return false
  // Import dynamique : agent-inbox-core importe meta-messaging, qui importe inbound, qui importe ce module.
  const { settingsOf } = await import("./agent-inbox-core")
  const st = await settingsOf(orgId)
  return st.inboxEnabled && st.replyMode === "auto"
}

/** Message écrit reçu d'un contact : accusé de réception par e-mail ou WhatsApp (au plus un par conversation et par jour), gardé dans l'Inbox. Jamais si l'Agent va déjà répondre lui-même automatiquement (pas de double réponse). */
export function onMessageReceived(orgId: string, conversationId: string, contactId: string, channel: string) {
  return safe("message_autoreply", async () => {
    if (channel !== "E-mail" && channel !== "WhatsApp") return
    const a = await activeMessageAutoreply(orgId)
    if (!a) return
    if (await agentWillAutoReply(orgId, channel)) return
    const [c] = await db
      .select({ id: contact.id, email: contact.email, phone: contact.phone, firstName: contact.firstName, lastName: contact.lastName })
      .from(contact)
      .where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId), eq(contact.archived, false)))
      .limit(1)
    const dest = channel === "WhatsApp" ? c?.phone : c?.email
    if (!c || !dest) return
    const vars = varsOf(c, a.orgName)
    const subject = renderTemplate(a.subject, vars).slice(0, 250)
    const text = renderTemplate(a.body, vars)
    const id = newId()
    const claimed = await db
      .insert(automationLog)
      .values({ id, organizationId: a.organizationId, kind: a.kind, ref: `${conversationId}:${todayTunis()}`, contactId: c.id, sentTo: dest, subject })
      .onConflictDoNothing()
      .returning({ id: automationLog.id })
    if (claimed.length === 0) return
    try {
      let wamid: string | null = null
      if (channel === "WhatsApp") {
        const { sendWhatsAppText } = await import("./meta-messaging")
        wamid = await sendWhatsAppText(orgId, dest, text)
      } else {
        await sendOrgMail(orgId, { to: dest, subject, text, html: automationHtml(text) })
      }
      await db.update(automationLog).set({ status: "sent" }).where(eq(automationLog.id, id))
      await db.insert(message).values({
        id: newId(),
        conversationId,
        content: text,
        authorId: null,
        authorName: "Réponse automatique",
        fromCustomer: false,
        delivery: channel === "WhatsApp" ? "whatsapp" : "email",
        sentTo: dest,
        externalId: wamid,
        deliveryStatus: wamid ? "sent" : null,
      })
    } catch (e) {
      await db
        .update(automationLog)
        .set({ status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "erreur" })
        .where(eq(automationLog.id, id))
    }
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
      .select({ id: contact.id, email: contact.email, phone: contact.phone, firstName: contact.firstName, lastName: contact.lastName })
      .from(contact)
      .where(
        and(
          eq(contact.organizationId, a.organizationId),
          eq(contact.status, "prospect"),
          eq(contact.archived, false),
          or(isNotNull(contact.email), isNotNull(contact.phone)),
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
      if (await sendOnce(a, c.id, c)) sent++
    }
  }
  return { orgs: autos.length, due, sent }
}
