// Fonctions serveur appelées par l'écran Intégrations pour WhatsApp via Kapso.
import { createServerFn } from "@tanstack/react-start"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { organization } from "@/db/schema"
import { auditS } from "./audit"
import { createKapsoSetupLink, disconnectKapsoOf, kapsoStatusOf, syncKapsoPhoneNumber } from "./kapso-messaging"
import { publicBaseUrl } from "./mailer"
import { authed, ownerNotDemo } from "./session"

type AuditSession = { session: { organizationId: string; userId: string; name: string } }

export const getKapsoStatus = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => kapsoStatusOf(context.session.organizationId))

export const startKapsoConnect = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
    const url = await createKapsoSetupLink(orgId, org?.name ?? "Entreprise", publicBaseUrl())
    await auditS((context as unknown as AuditSession).session, "integrations.kapso_link", "Lien de connexion WhatsApp (Kapso) généré")
    return { url }
  })

export const refreshKapsoStatus = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const res = await syncKapsoPhoneNumber(context.session.organizationId, publicBaseUrl())
    return { status: res?.status ?? null, phoneNumber: res?.phoneNumber ?? null }
  })

export const disconnectKapso = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await disconnectKapsoOf(context.session.organizationId)
    await auditS((context as unknown as AuditSession).session, "integrations.kapso_removed", "WhatsApp (Kapso) déconnecté")
    return { ok: true }
  })
