import { createFileRoute } from "@tanstack/react-router"

// Prospects des formulaires publicitaires Google Ads (« Intégration des prospects » > Webhook).
// Adresse : /api/google-ads/<jeton du formulaire> ; clé à indiquer dans Google Ads : le même jeton.
type Column = { column_id?: string; column_name?: string; string_value?: string }
type GoogleLead = { lead_id?: string; google_key?: string; campaign_id?: number | string; form_id?: number | string; is_test?: boolean; gcl_id?: string; user_column_data?: Column[] }

const json = (body: unknown, status = 200) => Response.json(body, { status })

export const Route = createFileRoute("/api/google-ads/$token")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const [{ db }, { activity, contact, contactNote, integrationLeadForm }, { and, eq, sql }, { newId }, { emitEvent }, { safeEqual }, { onNewLead }, { matchContact }] = await Promise.all([
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
          import("@/server/util"),
          import("@/server/webhooks"),
          import("@/server/crypto"),
          import("@/server/automations-core"),
          import("@/server/contact-match"),
        ])
        const [form] = await db.select().from(integrationLeadForm).where(eq(integrationLeadForm.token, params.token)).limit(1)
        if (!form) return json({ error: "Formulaire introuvable" }, 404)
        const b = (await request.json().catch(() => null)) as GoogleLead | null
        if (!b || typeof b !== "object") return json({ error: "Données invalides" }, 400)
        // La clé saisie dans Google Ads doit être le jeton du formulaire.
        if (typeof b.google_key !== "string" || !safeEqual(b.google_key, form.token)) return json({ error: "Clé invalide" }, 401)
        const leadId = String(b.lead_id ?? "").slice(0, 200)
        const orgId = form.organizationId

        // Une alerte renvoyée par Google ne crée jamais deux fois le même prospect.
        if (leadId) {
          const [dup] = await db
            .select({ id: contact.id })
            .from(contact)
            .where(and(eq(contact.organizationId, orgId), sql`${contact.customFields}->>'ID prospect Google Ads' = ${leadId}`))
            .limit(1)
          if (dup) return json({ ok: true, duplicate: true })
        }

        const cols = Array.isArray(b.user_column_data) ? b.user_column_data : []
        const get = (...ids: string[]) => (cols.find((c) => c.column_id && ids.includes(c.column_id))?.string_value ?? "").trim()
        let firstName = get("FIRST_NAME").slice(0, 100)
        let lastName = get("LAST_NAME").slice(0, 100)
        const full = get("FULL_NAME")
        if (!firstName && full) {
          const parts = full.split(/\s+/)
          firstName = (parts[0] ?? "").slice(0, 100)
          lastName = parts.slice(1).join(" ").slice(0, 100)
        }
        const email = get("EMAIL", "WORK_EMAIL").toLowerCase().slice(0, 200)
        const phone = get("PHONE_NUMBER", "WORK_PHONE").slice(0, 40)
        if (!firstName) firstName = email.split("@")[0] || phone || "Prospect Google Ads"

        // Autres réponses (ville, entreprise, questions personnalisées) : gardées dans les informations libres.
        const KNOWN = new Set(["FIRST_NAME", "LAST_NAME", "FULL_NAME", "EMAIL", "WORK_EMAIL", "PHONE_NUMBER", "WORK_PHONE"])
        const LABEL: Record<string, string> = { CITY: "Ville", REGION: "Région", COUNTRY: "Pays", POSTAL_CODE: "Code postal", STREET_ADDRESS: "Adresse", COMPANY_NAME: "Entreprise", JOB_TITLE: "Fonction" }
        const extra: Record<string, string> = {}
        for (const c of cols) {
          if (!c.string_value || (c.column_id && KNOWN.has(c.column_id))) continue
          const key = (c.column_id && LABEL[c.column_id]) || c.column_name || c.column_id || "Réponse"
          extra[key.slice(0, 60)] = c.string_value.slice(0, 500)
        }
        const answers = Object.entries(extra).map(([k, v]) => `${k} : ${v}`)

        // Personne déjà connue : une seule fiche correspond exactement (e-mail). Plusieurs fiches : aucune n'est choisie au hasard,
        // le prospect est créé à part et un humain vérifie le doublon.
        const match = email ? await matchContact(orgId, { email }) : null
        if (match?.kind === "unique") {
          await db.insert(contactNote).values({ id: newId(), organizationId: orgId, contactId: match.id, content: ["Nouvelle demande via un formulaire Google Ads.", ...answers].join("\n"), authorName: "Google Ads" })
          return json({ ok: true, existing: true })
        }
        const id = newId()
        await db.insert(contact).values({
          id,
          organizationId: orgId,
          firstName,
          lastName,
          email: email || null,
          phone: phone || null,
          status: "prospect",
          source: "Google Ads",
          campaign: b.campaign_id ? `Google Ads ${String(b.campaign_id).slice(0, 40)}` : null,
          origin: "form",
          tags: b.is_test ? "test" : null,
          customFields: { ...extra, ...(leadId ? { "ID prospect Google Ads": leadId } : {}) },
          // Clic Google gardé : la vente gagnée sera renvoyée à Google Ads (conversions hors ligne).
          adClick: (await import("@/server/ad-conversions-core")).adClickFrom({ gclid: typeof b.gcl_id === "string" ? b.gcl_id : null }),
        })
        emitEvent(orgId, "contact.created", { id, firstName, lastName, email: email || null, source: "Google Ads" })
        // Données de test envoyées depuis Google Ads : pas d'e-mail automatique.
        if (!b.is_test) await onNewLead(orgId, id, "form")
        if (match?.kind === "ambiguous") {
          const detail = `Rapprochement incertain (${match.reason}). Fiches possibles : ${match.candidateIds.join(", ")}. Aucune fiche existante n'a été modifiée.`
          await db.insert(contactNote).values({ id: newId(), organizationId: orgId, contactId: id, content: detail, authorName: "Google Ads" })
          await db.insert(activity).values({ id: newId(), organizationId: orgId, type: "Tâche", title: `Vérifier un doublon : ${firstName} ${lastName}`.trim().slice(0, 200), description: detail, dueDate: new Date(), contactId: id })
        }
        return json({ ok: true }, 200)
      },
    },
  },
})
