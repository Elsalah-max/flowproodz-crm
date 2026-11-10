import { createServerFn } from "@tanstack/react-start"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { organization, user } from "@/db/schema"
import { ONBOARDING_STEPS, onboardingSteps } from "./onboarding-core"
import type { OnboardingStep } from "./onboarding-core"
import { authed, ownerNotDemo } from "./session"

// Guide de démarrage : étapes cochées d'après les vraies données de l'espace (rien à cocher à la main).
export type { OnboardingStep }

type Ctx = { session: { organizationId: string; userId: string; role: string; demo: boolean } }

export const getOnboarding = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const { organizationId: orgId, userId, role, demo } = (context as unknown as Ctx).session
    const [u] = await db.select({ welcomedAt: user.welcomedAt }).from(user).where(eq(user.id, userId)).limit(1)
    const welcome = !demo && !u?.welcomedAt
    // La carte n'est montrée qu'au propriétaire, hors démo, tant qu'il ne l'a pas masquée.
    if (demo || role !== "owner") return { welcome, show: false, steps: [] as { key: OnboardingStep; done: boolean }[], done: 0, total: ONBOARDING_STEPS.length }
    const [org] = await db.select({ hidden: organization.onboardingHiddenAt }).from(organization).where(eq(organization.id, orgId)).limit(1)
    const steps = await onboardingSteps(orgId, userId)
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
