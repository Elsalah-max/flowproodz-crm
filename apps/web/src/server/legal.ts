import { createServerFn } from "@tanstack/react-start"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { billingSettings, organization } from "@/db/schema"
import type { LegalInfo } from "@/lib/legal-content"
import { contactEmail } from "./platform-mail"
import { platformOrgId } from "./subscription-pay"

/** Informations de l'éditeur pour les pages légales : réglages de facturation de l'espace Flowproodz. */
export const getLegalInfo = createServerFn({ method: "GET" }).handler(async (): Promise<LegalInfo> => {
  const email = contactEmail()
  const orgId = await platformOrgId()
  if (!orgId) return { name: "Flowproodz", taxId: null, address: null, email }
  const [s] = await db.select({ legalName: billingSettings.legalName, taxId: billingSettings.taxId, address: billingSettings.address, email: billingSettings.email }).from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
  const [o] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
  return { name: s?.legalName?.trim() || o?.name || "Flowproodz", taxId: s?.taxId?.trim() || null, address: s?.address?.trim() || null, email: s?.email?.trim() || email }
})
