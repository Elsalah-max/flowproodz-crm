import { createServerFn } from "@tanstack/react-start"
import { and, count, eq, ne } from "drizzle-orm"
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
import { authed, ownerNotDemo } from "./session"

// Guide de démarrage : étapes cochées d'après les vraies données de l'espace (rien à cocher à la main).

export const ONBOARDING_STEPS = ["company", "email", "contacts", "deal", "billing", "automation", "team"] as const
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]

type Ctx = { session: { organizationId: string; userId: string; role: string; demo: boolean } }

const has = async (q: Promise<{ n: number }[]>) => ((await q)[0]?.n ?? 0) > 0

export const getOnboarding = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const { organizationId: orgId, userId, role, demo } = (context as unknown as Ctx).session
    const [u] = await db.select({ welcomedAt: user.welcomedAt }).from(user).where(eq(user.id, userId)).limit(1)
    const welcome = !demo && !u?.welcomedAt
    // La carte n'est montrée qu'au propriétaire, hors démo, tant qu'il ne l'a pas masquée.
    if (demo || role !== "owner") return { welcome, show: false, steps: [] as { key: OnboardingStep; done: boolean }[], done: 0, total: ONBOARDING_STEPS.length }
    const [org] = await db.select({ hidden: organization.onboardingHiddenAt }).from(organization).where(eq(organization.id, orgId)).limit(1)
    const [bs] = await db.select({ legalName: billingSettings.legalName, taxId: billingSettings.taxId }).from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
    const n = { n: count() }
    const [email, contacts, deals, invoices, quotes, autos, members, form, meta, keys] = await Promise.all([
      has(db.select(n).from(integrationEmail).where(eq(integrationEmail.organizationId, orgId))),
      has(db.select(n).from(contact).where(eq(contact.organizationId, orgId))),
      has(db.select(n).from(deal).where(eq(deal.organizationId, orgId))),
      has(db.select(n).from(invoice).where(eq(invoice.organizationId, orgId))),
      has(db.select(n).from(quote).where(eq(quote.organizationId, orgId))),
      has(db.select(n).from(automation).where(and(eq(automation.organizationId, orgId), eq(automation.enabled, true)))),
      has(db.select(n).from(member).where(and(eq(member.organizationId, orgId), ne(member.userId, userId)))),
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
    const steps = ONBOARDING_STEPS.map((key) => ({ key, done: doneMap[key] }))
    const done = steps.filter((s) => s.done).length
    return { welcome, show: !org?.hidden && done < steps.length, steps, done, total: steps.length }
  })

/** Message de bienvenue vu : il ne s'affiche plus pour cet utilisateur. */
export const markWelcomed = createServerFn({ method: "POST" })
  .middleware([authed])
  .handler(async ({ context }) => {
    await db.update(user).set({ welcomedAt: new Date() }).where(eq(user.id, (context as unknown as Ctx).session.userId))
    return { ok: true }
  })

/** Masquer ou réafficher la carte « Bien démarrer » (propriétaire). */
export const setOnboardingHidden = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator((d: { hidden: boolean }) => ({ hidden: !!d?.hidden }))
  .handler(async ({ data, context }) => {
    await db
      .update(organization)
      .set({ onboardingHiddenAt: data.hidden ? new Date() : null })
      .where(eq(organization.id, (context as unknown as Ctx).session.organizationId))
    return { ok: true }
  })
