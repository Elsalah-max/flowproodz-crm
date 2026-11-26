import { createFileRoute } from "@tanstack/react-router"

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } })

// Anti-abus simple (mémoire du processus) : 10 envois par minute et par adresse IP.
const hits = new Map<string, { n: number; since: number }>()
function limited(key: string) {
  const now = Date.now()
  const h = hits.get(key)
  if (!h || now - h.since > 60_000) {
    hits.set(key, { n: 1, since: now })
    return false
  }
  h.n += 1
  return h.n > 10
}

export const Route = createFileRoute("/api/lead/$token")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      POST: async ({ request, params }) => {
        const [{ z }, { db }, { contact, integrationLeadForm }, { eq }, { newId }, { emitEvent }, { detectSource }] = await Promise.all([
          import("zod"),
          import("@/db"),
          import("@/db/schema"),
          import("drizzle-orm"),
          import("@/server/util"),
          import("@/server/webhooks"),
          import("@/lib/marketing"),
        ])
        const { onNewLead } = await import("@/server/automations-core")
        const { matchContact } = await import("@/server/contact-match")
        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local"
        if (limited(`${params.token}:${ip}`)) return json({ error: "Trop de demandes" }, 429)

        const [form] = await db.select().from(integrationLeadForm).where(eq(integrationLeadForm.token, params.token)).limit(1)
        if (!form) return json({ error: "Formulaire introuvable" }, 404)

        const raw = await request.json().catch(() => null)
        if (!raw || typeof raw !== "object") return json({ error: "Données invalides" }, 400)
        const b = raw as Record<string, unknown>
        // Champ piège invisible : un robot le remplit, un humain non.
        if (typeof b.hp === "string" && b.hp.trim() !== "") return json({ ok: true })

        const str = (k: string, max: number) => (typeof b[k] === "string" ? (b[k] as string).trim().slice(0, max) : "")
        let firstName = str("firstName", 100)
        let lastName = str("lastName", 100)
        const fullName = str("name", 200)
        if (!firstName && fullName) {
          const parts = fullName.split(/\s+/)
          firstName = parts[0] ?? ""
          lastName = parts.slice(1).join(" ")
        }
        const email = str("email", 200).toLowerCase()
        const phone = str("phone", 40)
        if (email && !z.string().email().safeParse(email).success) return json({ error: "E-mail invalide" }, 400)
        if (!firstName) firstName = email.split("@")[0] ?? ""
        if (!firstName) return json({ error: "Nom ou e-mail requis" }, 400)

        const clicks = { gclid: str("gclid", 250), fbclid: str("fbclid", 250), ttclid: str("ttclid", 250) }
        const source = detectSource({ utmSource: str("utm_source", 60), utmMedium: str("utm_medium", 60), ...clicks }) ?? "Site web"
        // Identifiants de clic gardés : quand la vente est gagnée, Google et Meta apprennent quelle publicité a amené un vrai client.
        const { adClickFrom } = await import("@/server/ad-conversions-core")
        const adClick = adClickFrom(clicks)
        const campaign = str("utm_campaign", 100) || null

        if (email) {
          // Même rapprochement que partout ailleurs (e-mail sans tenir compte des majuscules, fiches archivées ignorées) :
          // une demande déjà connue n'est jamais rattachée à une fiche choisie au hasard, elle est simplement ignorée comme avant.
          const dup = await matchContact(form.organizationId, { email })
          if (dup.kind !== "none") return json({ ok: true })
        }
        const id = newId()
        await db.insert(contact).values({
          id,
          organizationId: form.organizationId,
          firstName,
          lastName,
          email: email || null,
          phone: phone || null,
          status: "prospect",
          source,
          campaign,
          origin: "form",
          adClick,
        })
        emitEvent(form.organizationId, "contact.created", { id, firstName, lastName, email: email || null, source, campaign })
        await onNewLead(form.organizationId, id, "form")
        return json({ ok: true }, 201)
      },
    },
  },
})
