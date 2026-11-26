// Google Agenda : fonctions appelées par l'écran Intégrations (le travail serveur est dans gcal.ts).
import { createServerFn } from "@tanstack/react-start"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationGoogleCalendar } from "@/db/schema"
import { auditS } from "./audit"
import { googleEnabled } from "./auth"
import { revokeCalendar } from "./gcal"
import { authed, ownerNotDemo } from "./session"

export const getGoogleCalendarStatus = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const [r] = await db.select({ email: integrationGoogleCalendar.email }).from(integrationGoogleCalendar).where(eq(integrationGoogleCalendar.organizationId, context.session.organizationId)).limit(1)
    return { available: googleEnabled(), connected: !!r, email: r?.email ?? "", owner: context.session.role === "owner" && !context.session.demo }
  })

export const disconnectGoogleCalendar = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await revokeCalendar(context.session.organizationId)
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.gcal_removed", "Google Agenda déconnecté")
    return { ok: true }
  })
