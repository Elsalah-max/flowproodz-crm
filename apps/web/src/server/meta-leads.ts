// Import des prospects des formulaires publicitaires Facebook / Instagram (Lead Ads) de la Page connectée.
// Lancé à la demande (Intégrations) et chaque jour par la tâche planifiée ; chaque prospect n'est importé qu'une fois.
import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { contact, contactNote, integrationMeta, metaLead } from "@/db/schema"
import { countryFromPhone } from "@/lib/countries"
import { decryptSecret } from "./crypto"
import { graph } from "./meta-oauth"
import { newId } from "./util"
import { emitEvent } from "./webhooks"
import { onNewLead } from "./automations-core"

type FieldData = { name: string; values?: string[] }
type Lead = { id: string; created_time?: string; field_data?: FieldData[]; ad_name?: string; campaign_name?: string; platform?: string }

const STANDARD = new Set(["full_name", "first_name", "last_name", "email", "phone_number", "phone"])
const pretty = (k: string) => {
  const s = k.replace(/[_-]+/g, " ").trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export async function syncMetaLeads(orgId: string) {
  const rows = await db.select().from(integrationMeta).where(and(eq(integrationMeta.organizationId, orgId), inArray(integrationMeta.kind, ["facebook", "instagram"])))
  const conn = rows.find((r) => r.kind === "facebook") ?? rows[0]
  if (!conn) throw new Error("Connectez d'abord votre Page Facebook (Intégrations > Réseaux sociaux).")
  const pageId = (JSON.parse(conn.extra ?? "{}") as { pageId?: string }).pageId ?? conn.accountId
  const token = decryptSecret(conn.tokenEnc)
  const forms = (await graph<{ data?: { id: string; name?: string }[] }>(`/${pageId}/leadgen_forms`, { access_token: token, fields: "id,name", limit: "100" })).data ?? []
  let imported = 0
  let existing = 0
  for (const form of forms) {
    const leads = (await graph<{ data?: Lead[] }>(`/${form.id}/leads`, { access_token: token, fields: "id,created_time,field_data,ad_name,campaign_name,platform", limit: "100" })).data ?? []
    const seen = new Set(
      leads.length
        ? (await db.select({ id: metaLead.leadId }).from(metaLead).where(and(eq(metaLead.organizationId, orgId), inArray(metaLead.leadId, leads.map((l) => l.id))))).map((r) => r.id)
        : [],
    )
    for (const lead of leads) {
      if (seen.has(lead.id)) continue
      const f = Object.fromEntries((lead.field_data ?? []).map((d) => [d.name, (d.values ?? []).join(", ").trim()]))
      const full = f.full_name ?? ""
      const firstName = (f.first_name || full.split(/\s+/)[0] || "Prospect").slice(0, 100)
      const lastName = (f.last_name || full.split(/\s+/).slice(1).join(" ")).slice(0, 100)
      const email = f.email?.toLowerCase() || null
      const phone = f.phone_number || f.phone || null
      const custom: Record<string, string> = {}
      for (const [k, v] of Object.entries(f)) if (!STANDARD.has(k) && v) custom[pretty(k).slice(0, 60)] = v.slice(0, 1000)
      if (form.name) custom["Formulaire"] = form.name.slice(0, 1000)
      if (lead.ad_name) custom["Publicité"] = lead.ad_name.slice(0, 1000)
      const source = lead.platform === "ig" ? "Instagram" : "Facebook"
      const campaign = lead.campaign_name?.slice(0, 100) ?? null

      // Déjà connu (même e-mail ou mêmes 8 derniers chiffres) : on ajoute la demande en note au lieu d'un doublon.
      const d = (phone ?? "").replace(/\D/g, "")
      const conds = [email ? sql`lower(${contact.email}) = ${email}` : undefined, d.length >= 8 ? sql`right(regexp_replace(coalesce(${contact.phone}, ''), '\D', '', 'g'), 8) = ${d.slice(-8)}` : undefined].filter(Boolean)
      const [known] = conds.length
        ? await db.select({ id: contact.id }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), sql.join(conds as ReturnType<typeof sql>[], sql` or `))).limit(1)
        : []
      let contactId: string
      if (known) {
        contactId = known.id
        const lines = Object.entries(custom).map(([k, v]) => `${k} : ${v}`)
        await db.insert(contactNote).values({ id: newId(), organizationId: orgId, contactId, content: [`Nouvelle demande via ${source}${campaign ? ` (campagne « ${campaign} »)` : ""}.`, ...lines].join("\n"), authorName: source })
        existing++
      } else {
        contactId = newId()
        await db.insert(contact).values({ id: contactId, organizationId: orgId, firstName, lastName, email, phone, country: countryFromPhone(phone), status: "prospect", source, campaign, origin: "meta", customFields: Object.keys(custom).length ? custom : null })
        emitEvent(orgId, "contact.created", { id: contactId, firstName, lastName, email, source, campaign })
        await onNewLead(orgId, contactId, "meta")
        imported++
      }
      await db.insert(metaLead).values({ organizationId: orgId, leadId: lead.id, contactId }).onConflictDoNothing()
    }
  }
  return { forms: forms.length, imported, existing }
}

/** Tâche quotidienne : tous les espaces qui ont une Page connectée. */
export async function syncAllMetaLeads() {
  const orgs = await db.selectDistinct({ id: integrationMeta.organizationId }).from(integrationMeta).where(inArray(integrationMeta.kind, ["facebook", "instagram"]))
  const results: { orgId: string; imported?: number; existing?: number; error?: string }[] = []
  for (const o of orgs) {
    try {
      results.push({ orgId: o.id, ...(await syncMetaLeads(o.id)) })
    } catch (e) {
      results.push({ orgId: o.id, error: e instanceof Error ? e.message.slice(0, 200) : "erreur" })
    }
  }
  return results
}
