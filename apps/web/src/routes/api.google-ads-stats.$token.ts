import { createFileRoute } from "@tanstack/react-router"

// Adresse secrète où le script Google Ads de l'espace envoie chaque jour les chiffres des campagnes.
const MAX_BYTES = 6 * 1024 * 1024

export const Route = createFileRoute("/api/google-ads-stats/$token")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const [{ ingestGoogleAdsPush }, { tooMany }] = await Promise.all([import("@/server/google-ads-stats-run"), import("@/server/rate-limit")])
        // Le script tourne une fois par jour : 30 envois par heure suffisent largement (essais compris).
        if (tooMany(`gads-stats:${params.token}`, 30, 3_600_000)) return Response.json({ error: "Trop d'envois, réessayez plus tard" }, { status: 429 })
        if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return Response.json({ error: "Envoi trop volumineux" }, { status: 413 })
        const text = await request.text()
        if (text.length > MAX_BYTES) return Response.json({ error: "Envoi trop volumineux" }, { status: 413 })
        let body: unknown
        try {
          body = JSON.parse(text)
        } catch {
          return Response.json({ error: "Données invalides" }, { status: 400 })
        }
        const r = await ingestGoogleAdsPush(params.token, body)
        return Response.json(r.body, { status: r.status })
      },
    },
  },
})
