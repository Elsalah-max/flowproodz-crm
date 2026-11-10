import { and, count, eq, isNull, lt, ne } from "drizzle-orm"
import { db } from "@/db"
import {
  automation,
  billingSettings,
  contact,
  deal,
  integrationApiKey,
  integrationEmail,
  integrationLeadForm,
  integrationMeta,
  invoice,
  member,
  organization,
  quote,
  user,
} from "@/db/schema"
import { extraEn } from "@/i18n/extra.en"
import { extraFr } from "@/i18n/extra.fr"
import { daysBetween, todayTunis } from "@/lib/subscription"
import { publicBaseUrl } from "./mailer"
import { contactEmail, sendPlatformMail } from "./platform-mail"

// Guide de démarrage côté serveur : étapes d'après les vraies données, et e-mails de rappel à J+2, J+5 et J+10.

export const ONBOARDING_STEPS = ["company", "email", "contacts", "deal", "billing", "automation", "team"] as const
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]
export const STEP_PATHS: Record<OnboardingStep, string> = {
  company: "/billing/settings",
  email: "/integrations",
  contacts: "/contacts",
  deal: "/deals",
  billing: "/billing/quotes/new",
  automation: "/automations",
  team: "/team",
}

const has = async (q: Promise<{ n: number }[]>) => ((await q)[0]?.n ?? 0) > 0

/** État des 7 étapes d'un espace (ownerId : le propriétaire, pour savoir s'il a invité quelqu'un). */
export async function onboardingSteps(orgId: string, ownerId: string) {
  const [bs] = await db.select({ legalName: billingSettings.legalName, taxId: billingSettings.taxId }).from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
  const n = { n: count() }
  const [email, contacts, deals, invoices, quotes, autos, members, form, meta, keys] = await Promise.all([
    has(db.select(n).from(integrationEmail).where(eq(integrationEmail.organizationId, orgId))),
    has(db.select(n).from(contact).where(eq(contact.organizationId, orgId))),
    has(db.select(n).from(deal).where(eq(deal.organizationId, orgId))),
    has(db.select(n).from(invoice).where(eq(invoice.organizationId, orgId))),
    has(db.select(n).from(quote).where(eq(quote.organizationId, orgId))),
    has(db.select(n).from(automation).where(and(eq(automation.organizationId, orgId), eq(automation.enabled, true)))),
    has(db.select(n).from(member).where(and(eq(member.organizationId, orgId), ne(member.userId, ownerId)))),
    has(db.select(n).from(integrationLeadForm).where(eq(integrationLeadForm.organizationId, orgId))),
    has(db.select(n).from(integrationMeta).where(eq(integrationMeta.organizationId, orgId))),
    has(db.select(n).from(integrationApiKey).where(eq(integrationApiKey.organizationId, orgId))),
  ])
  const doneMap: Record<OnboardingStep, boolean> = {
    company: !!(bs?.legalName?.trim() && bs?.taxId?.trim()),
    email,
    contacts,
    deal: deals,
    billing: invoices || quotes,
    automation: autos,
    team: members || form || meta || keys,
  }
  return ONBOARDING_STEPS.map((key) => ({ key, done: doneMap[key] }))
}

/** Rappel dû selon l'ancienneté de l'espace : 1 à J+2, 2 à J+5, 3 à J+10 ; rien après J+14 (comptes anciens). */
export function reminderStage(ageDays: number) {
  if (ageDays > 14) return 0
  if (ageDays >= 10) return 3
  if (ageDays >= 5) return 2
  if (ageDays >= 2) return 1
  return 0
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Tâche du matin : e-mail au propriétaire des nouveaux espaces qui n'ont pas fini le guide (une seule fois par étape). */
export async function runOnboardingReminders(today = todayTunis()) {
  const orgs = await db
    .select({ id: organization.id, name: organization.name, createdAt: organization.createdAt, sent: organization.onboardingReminder })
    .from(organization)
    .where(and(eq(organization.isDemo, false), isNull(organization.suspendedAt), isNull(organization.onboardingHiddenAt), lt(organization.onboardingReminder, 3)))
  let sent = 0
  const failed: string[] = []
  for (const o of orgs) {
    const stage = reminderStage(daysBetween(todayTunis(o.createdAt), today))
    if (stage <= o.sent) continue
    const [owner] = await db
      .select({ id: user.id, email: user.email, name: user.name, lang: user.mailLang })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, o.id), eq(member.role, "owner")))
      .limit(1)
    if (!owner) continue
    const steps = await onboardingSteps(o.id, owner.id)
    const left = steps.filter((s) => !s.done)
    // Marqué avant l'envoi : jamais deux fois le même rappel, même si la tâche tourne deux fois.
    const [claimed] = await db
      .update(organization)
      .set({ onboardingReminder: stage })
      .where(and(eq(organization.id, o.id), eq(organization.onboardingReminder, o.sent)))
      .returning({ id: organization.id })
    if (!claimed || left.length === 0) continue
    const r = await sendPlatformMail(reminderMail(owner, o.name, stage, left.map((s) => s.key)))
    if (r.sent) sent++
    else failed.push(`${o.name}: ${r.error ?? "erreur"}`)
  }
  return { checked: orgs.length, sent, failed }
}

function reminderMail(owner: { email: string; name: string; lang: string }, orgName: string, stage: number, left: OnboardingStep[]) {
  const fr = owner.lang !== "en"
  const dict = fr ? extraFr : extraEn
  const first = owner.name.split(" ")[0] || owner.name
  const n = left.length
  const base = publicBaseUrl()
  const subject = fr
    ? [``, `Plus que ${n} étape${n > 1 ? "s" : ""} pour bien démarrer avec Flowproodz`, `${orgName} : où en êtes-vous avec votre CRM ?`, `Besoin d'un coup de main pour démarrer ?`][stage]!
    : [``, `Only ${n} step${n > 1 ? "s" : ""} left to get started with Flowproodz`, `${orgName}: how is your CRM going?`, `Need a hand getting started?`][stage]!
  const intro = fr
    ? [
        ``,
        `Votre espace ${orgName} est prêt. Voici ce qu'il reste pour en tirer le meilleur :`,
        `Les clients qui terminent ces étapes gagnent du temps dès la première semaine. Il vous en reste ${n} :`,
        `Nous pouvons vous aider à mettre en place votre CRM (import de vos contacts, e-mail, factures). Répondez simplement à cet e-mail ou écrivez-nous à ${contactEmail()}. Il vous reste :`,
      ][stage]!
    : [
        ``,
        `Your ${orgName} workspace is ready. Here is what's left to get the most out of it:`,
        `Clients who finish these steps save time from the very first week. You have ${n} left:`,
        `We can help you set up your CRM (importing your contacts, email, invoices). Just reply to this email or write to ${contactEmail()}. Still to do:`,
      ][stage]!
  const items = left.map((k) => ({ title: dict[`onb.step.${k}.title`], hint: dict[`onb.step.${k}.hint`], url: `${base}${STEP_PATHS[k]}` }))
  const hello = fr ? `Bonjour ${first},` : `Hello ${first},`
  const outro = fr
    ? "Pour ne plus recevoir ces conseils, masquez le guide « Bien démarrer » sur votre tableau de bord."
    : "To stop these tips, hide the « Get started » guide on your dashboard."
  const sign = fr ? "L'équipe Flowproodz" : "The Flowproodz team"
  const text = [hello, "", intro, "", ...items.map((i) => `- ${i.title} : ${i.url}`), "", `${base}/dashboard`, "", sign, "", outro].join("\n")
  const html = `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.5;max-width:560px"><p>${esc(hello)}</p><p>${esc(intro)}</p><ol style="padding-left:20px">${items
    .map((i) => `<li style="margin-bottom:8px"><a href="${esc(i.url)}" style="color:#17212B;font-weight:600">${esc(i.title)}</a><br><span style="color:#5B6670;font-size:13px">${esc(i.hint)}</span></li>`)
    .join("")}</ol><p><a href="${esc(base)}/dashboard" style="display:inline-block;background:#FC5F00;color:#17212B;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${fr ? "Ouvrir mon CRM" : "Open my CRM"}</a></p><p>${esc(sign)}</p><p style="color:#5B6670;font-size:12px">${esc(outro)}</p></div>`
  return { to: owner.email, subject, text, html }
}
