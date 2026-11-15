import { defineConfig, loadEnv } from "vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { nitro } from "nitro/vite"

export default defineConfig(({ mode }) => {
  // Les variables serveur (DATABASE_URL, secrets) ne sont pas exposées au navigateur :
  // on les charge dans process.env pour le dev. En production, elles viennent de l'environnement.
  const env = loadEnv(mode, process.cwd(), "")
  for (const [key, value] of Object.entries(env)) {
    if (process.env[key] === undefined) process.env[key] = value
  }

  return {
    base: "/",
    resolve: { tsconfigPaths: true },
    server: { port: 4002 },
    // Sur Vercel (VERCEL=1), Nitro produit des fonctions Vercel ; ailleurs, sortie Node pour server.mjs.
// Cron Vercel : rappels d'abonnement et import des prospects Facebook chaque jour à 7 h UTC (8 h à Tunis).
    // Mêmes en-têtes de sécurité que server.mjs (serveur Node), appliqués aussi sur Vercel.
    plugins: [
      tailwindcss(),
      tanstackStart(),
      ...(process.env.VERCEL
        ? [
            nitro({
              vercel: { config: { version: 3, crons: [{ path: "/api/cron/daily", schedule: "0 7 * * *" }] } },
              routeRules: {
                "/**": {
                  headers: {
                    "X-Content-Type-Options": "nosniff",
                    "X-Frame-Options": "DENY",
                    "Referrer-Policy": "strict-origin-when-cross-origin",
                    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                    "Content-Security-Policy":
                      "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://www.googletagmanager.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
                  },
                },
              },
            }),
          ]
        : []),
      viteReact(),
    ],
  }
})
