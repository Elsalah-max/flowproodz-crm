import { createFileRoute } from "@tanstack/react-router"

// Fichier des conversions hors ligne relu chaque jour par Google Ads (Outils > Conversions > Importer > Importations planifiées > HTTPS).
// Adresse secrète : /api/conversions/google/<jeton>.csv. Aucune donnée personnelle : seulement l'identifiant de clic Google, la date et le montant.
export const Route = createFileRoute("/api/conversions/google/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const token = params.token.replace(/\.csv$/i, "")
        const { googleFeed } = await import("@/server/ad-conversions-run")
        const csv = await googleFeed(token)
        if (csv === null) return new Response("Introuvable", { status: 404 })
        return new Response(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'inline; filename="conversions-google.csv"',
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        })
      },
    },
  },
})
