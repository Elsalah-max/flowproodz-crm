// Google Analytics (GA4) par client : fonctions appelées par l'écran Intégrations et la page Statistiques du site
// (le travail serveur est dans ganalytics.ts).
import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { todayTunis } from "@/lib/subscription"
import { GADS_PERIODS, periodRange } from "./google-ads-stats-core"
import { confirmGaChoiceCore, disconnectGaCore, gaReportOf, gaStatusOf, getGaChoicesOf } from "./ganalytics-run"
import { authed, ownerNotDemo, ownerOnly } from "./session"

export const getGoogleAnalyticsStatus = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => gaStatusOf(context.session.organizationId, context.session.role === "owner" && !context.session.demo))

const choiceInput = z.object({ choice: z.string().min(1).max(4000) })

/** Le compte Google gère plusieurs propriétés GA4 : liste à choisir (jamais la première prise au hasard). */
export const getGoogleAnalyticsChoices = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(choiceInput)
  .handler(async ({ data, context }) => getGaChoicesOf(data.choice, context.session.organizationId, context.session.userId))

export const confirmGoogleAnalyticsChoice = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(choiceInput.extend({ id: z.string().min(1).max(200) }))
  .handler(async ({ data, context }) => confirmGaChoiceCore(data.choice, data.id, context.session))

export const disconnectGoogleAnalytics = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => disconnectGaCore(context.session.organizationId))

export const getGoogleAnalyticsReport = createServerFn({ method: "GET" })
  .middleware([ownerOnly])
  .validator(z.object({ period: z.enum(GADS_PERIODS).default("last_30d") }))
  .handler(async ({ data, context }) => {
    const { since, until } = periodRange(data.period, todayTunis())
    return gaReportOf(context.session.organizationId, since, until)
  })
