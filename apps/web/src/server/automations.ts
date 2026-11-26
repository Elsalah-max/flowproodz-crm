import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { automation, automationLog, billingSettings, contact, integrationEmail, integrationMeta } from "@/db/schema"
import { AUTOMATION_KINDS, DEFAULT_TEMPLATES, renderTemplate } from "@/lib/automations"
import type { AutomationKind } from "@/lib/automations"
import { automationHtml } from "./automations-core"
import { sendOrgMail } from "./mailer"
import { authed, notDemo, ownerOnly } from "./session"

type Ctx = { session: { organizationId: string; organizationName: string; role: string; email: string; name: string } }

export type AutomationSetting = {
  kind: AutomationKind
  enabled: boolean
  subject: string
  body: string
  delayDays: number
  includeManual: boolean
  /** false = jamais enregistrée : le navigateur affiche le modèle dans sa langue. */
  saved: boolean
}

/** Réglages des automatisations (modèles par défaut dans la langue de l'interface si jamais enregistrés). */
export const getAutomations = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ lang: z.enum(["fr", "en"]).default("fr") }).optional())
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const lang = data?.lang ?? "fr"
    const rows = await db.select().from(automation).where(eq(automation.organizationId, orgId))
    const byKind = new Map(rows.map((r) => [r.kind, r]))
    const settings: AutomationSetting[] = AUTOMATION_KINDS.map((kind) => {
      const r = byKind.get(kind)
      const def = DEFAULT_TEMPLATES[lang][kind]
      return {
        kind,
        enabled: r?.enabled ?? false,
        subject: r?.subject ?? def.subject,
        body: r?.body ?? def.body,
        delayDays: r?.delayDays ?? 3,
        includeManual: r?.includeManual ?? false,
        saved: !!r,
      }
    })
    const [mail] = await db.select({ from: integrationEmail.fromEmail }).from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
    const [wa] = await db.select({ id: integrationMeta.organizationId }).from(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), eq(integrationMeta.kind, "whatsapp"))).limit(1)
    const [bill] = await db
      .select({ autoRemind: billingSettings.autoRemind, every: billingSettings.remindEveryDays, max: billingSettings.remindMax })
      .from(billingSettings)
      .where(eq(billingSettings.organizationId, orgId))
      .limit(1)
    const log = await db
      .select({
        id: automationLog.id,
        kind: automationLog.kind,
        contactId: automationLog.contactId,
        firstName: contact.firstName,
        lastName: contact.lastName,
        sentTo: automationLog.sentTo,
        subject: automationLog.subject,
        status: automationLog.status,
        error: automationLog.error,
        createdAt: automationLog.createdAt,
      })
      .from(automationLog)
      .leftJoin(contact, eq(contact.id, automationLog.contactId))
      .where(eq(automationLog.organizationId, orgId))
      .orderBy(desc(automationLog.createdAt))
      .limit(50)
    return {
      settings,
      emailFrom: mail?.from ?? null,
      whatsappConnected: !!wa,
      invoiceReminders: bill ? { enabled: bill.autoRemind, every: bill.every, max: bill.max } : { enabled: false, every: 7, max: 3 },
      log: log.map((l) => ({ ...l, contactName: l.firstName ? `${l.firstName} ${l.lastName ?? ""}`.trim() : null, createdAt: l.createdAt.toISOString() })),
      canEdit: c.session.role === "owner",
      userEmail: c.session.email,
    }
  })

const automationInput = z.object({
  kind: z.enum(AUTOMATION_KINDS),
  enabled: z.boolean(),
  subject: z.string().trim().min(1, "L'objet de l'e-mail est requis.").max(200),
  body: z.string().trim().min(1, "Le texte de l'e-mail est requis.").max(5000),
  delayDays: z.number().int().min(1, "Entre 1 et 60 jours.").max(60, "Entre 1 et 60 jours."),
  includeManual: z.boolean(),
})

/** Enregistre une automatisation (réservé au propriétaire). */
export const saveAutomation = createServerFn({ method: "POST" })
  .middleware([ownerOnly])
  .validator(automationInput)
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const [before] = await db
      .select({ enabled: automation.enabled, enabledAt: automation.enabledAt })
      .from(automation)
      .where(and(eq(automation.organizationId, orgId), eq(automation.kind, data.kind)))
      .limit(1)
    // Date d'activation remise à maintenant à chaque (ré)activation : seuls les prospects arrivés ensuite sont relancés.
    const enabledAt = data.enabled ? (before?.enabled && before.enabledAt ? before.enabledAt : new Date()) : null
    const values = { ...data, enabledAt, updatedAt: new Date() }
    await db
      .insert(automation)
      .values({ organizationId: orgId, ...values })
      .onConflictDoUpdate({ target: [automation.organizationId, automation.kind], set: values })
    return { ok: true }
  })

/** Envoie l'e-mail de l'automatisation à l'utilisateur lui-même, avec des exemples à la place des variables. */
export const sendTestAutomation = createServerFn({ method: "POST" })
  .middleware([notDemo])
  .validator(automationInput.pick({ subject: true, body: true }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const first = c.session.name.trim().split(/\s+/)[0] || "Sami"
    const vars = { prenom: first, nom: c.session.name.trim().split(/\s+/).slice(1).join(" "), entreprise: c.session.organizationName }
    const text = renderTemplate(data.body, vars)
    await sendOrgMail(c.session.organizationId, { to: c.session.email, subject: `[Test] ${renderTemplate(data.subject, vars)}`, text, html: automationHtml(text) })
    return { to: c.session.email }
  })
