import { and, eq, isNull, lt, notInArray } from "drizzle-orm"
import { db } from "@/db"
import { agentSettings, company, contact, deal, organization } from "@/db/schema"
import { sendWhatsAppText } from "./meta-messaging"
import { todayTunis } from "@/lib/subscription"
import { reserveDailyOwnerNotice } from "./daily-owner-notice"

// Tâche quotidienne : une seule alerte WhatsApp par espace, listant les opportunités actives
// (pas Gagnée/Perdue) sans mise à jour depuis plus de SILENCE_DAYS jours — ni relance humaine
// enregistrée, ni réponse du prospect (les deux remettent l'horloge à zéro, voir agent-tools.ts et inbound.ts).

const SILENCE_DAYS = 35
const MAX_ITEMS = 15

export async function runDealSilenceWatch(today = todayTunis(), send: typeof sendWhatsAppText = sendWhatsAppText) {
  const orgs = await db
    .select({ orgId: agentSettings.organizationId, ownerWhatsapp: agentSettings.ownerWhatsapp })
    .from(agentSettings)
    .innerJoin(organization, eq(organization.id, agentSettings.organizationId))
    .where(and(eq(organization.isDemo, false), isNull(organization.suspendedAt)))

  let notified = 0
  for (const o of orgs) {
    if (!o.ownerWhatsapp) continue
    const since = new Date(Date.now() - SILENCE_DAYS * 86_400_000)
    const rows = await db
      .select({ stage: deal.stage, updatedAt: deal.updatedAt, contactFirst: contact.firstName, contactLast: contact.lastName, companyName: company.name })
      .from(deal)
      .leftJoin(contact, eq(contact.id, deal.contactId))
      .leftJoin(company, eq(company.id, deal.companyId))
      .where(and(eq(deal.organizationId, o.orgId), eq(deal.archived, false), notInArray(deal.stage, ["Gagnée", "Perdue"]), lt(deal.updatedAt, since)))
      .orderBy(deal.updatedAt)
      .limit(MAX_ITEMS)
    if (!rows.length) continue

    const daysSince = (d: Date) => Math.floor((Date.now() - d.getTime()) / 86_400_000)
    const lines = rows.map((r) => {
      const who = [r.contactFirst, r.contactLast].filter(Boolean).join(" ").trim() || r.companyName || "Contact"
      return `• ${who} — ${r.stage} — ${daysSince(r.updatedAt)}j sans réponse`
    })
    const text = `🔔 ${rows.length} opportunité${rows.length > 1 ? "s" : ""} en silence depuis plus de ${SILENCE_DAYS} jours :\n${lines.join("\n")}`
    try {
      const notice = await reserveDailyOwnerNotice(o.orgId, "agent.deal-silence", today, `Alerte opportunités du ${today}`)
      if (!notice) continue
      // A transport timeout can occur after WhatsApp has accepted the alert.
      // Keep the reservation on failure to avoid resending it automatically.
      await send(o.orgId, o.ownerWhatsapp, text)
      await notice.sent()
      notified++
    } catch (e) {
      console.error("[agent] alerte silence opportunités", e)
    }
  }
  return { orgs: orgs.length, notified }
}
