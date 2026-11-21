// Tâche fréquente (toutes les 5-10 min) : importe les nouveaux e-mails reçus sur les boîtes Gmail connectées
// dans l'Inbox du CRM, comme WhatsApp/Messenger/Instagram. Sans ça, un client qui répond par e-mail n'apparaît
// jamais dans le CRM — contrairement à WhatsApp qui est reçu en direct par webhook.
import { and, eq, isNotNull, isNull } from "drizzle-orm"
import { db } from "@/db"
import { integrationEmail, message, organization } from "@/db/schema"
import { fetchInboundEmails } from "./gmail-oauth"
import { receiveMessage } from "./inbound"

export async function runMailInbound() {
  const accounts = await db
    .select({ organizationId: integrationEmail.organizationId, oauthRefreshEnc: integrationEmail.oauthRefreshEnc, oauthEmail: integrationEmail.oauthEmail, connectedAt: integrationEmail.updatedAt })
    .from(integrationEmail)
    .innerJoin(organization, eq(organization.id, integrationEmail.organizationId))
    .where(and(eq(integrationEmail.provider, "gmail"), isNotNull(integrationEmail.oauthRefreshEnc), isNull(organization.suspendedAt), eq(organization.isDemo, false)))
  let checked = 0
  let created = 0
  const failed: { org: string; error: string }[] = []
  for (const acc of accounts) {
    if (!acc.oauthRefreshEnc || !acc.oauthEmail) continue
    checked++
    try {
      const mails = await fetchInboundEmails({ organizationId: acc.organizationId, oauthRefreshEnc: acc.oauthRefreshEnc, oauthEmail: acc.oauthEmail, since: acc.connectedAt ?? new Date() })
      for (const mail of mails) {
        // Idempotence : si on a déjà importé ce message Gmail (id stocké en externalId), on ne le refait pas.
        const [exists] = await db.select({ id: message.id }).from(message).where(eq(message.externalId, mail.id)).limit(1)
        if (exists) continue
        await receiveMessage(acc.organizationId, { channel: "E-mail", email: mail.email, name: mail.name, text: mail.text, subject: mail.subject, externalId: mail.id })
        created++
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "erreur"
      // "gmail_scope" : connexion faite avant l'ajout de la lecture de boîte — l'utilisateur doit reconnecter Gmail.
      if (msg !== "gmail_scope") failed.push({ org: acc.organizationId, error: msg.slice(0, 160) })
    }
  }
  return { accounts: accounts.length, checked, created, failed }
}
