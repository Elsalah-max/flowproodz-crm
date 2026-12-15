// Après « vite build » : vérifie qu'AUCUN code serveur n'a été envoyé au navigateur (base de données, chiffrement, secrets, appels
// aux plateformes). Un tel code fait planter la page (« Buffer is not defined ») et pourrait exposer des détails internes.
// Lancer : node scripts/check-client-bundle.mjs   (depuis apps/web, après le build). Code de sortie 1 si un fichier est suspect.
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"

const dir = join(import.meta.dirname, "..", "dist", "client", "assets")
// Marqueurs qui n'existent QUE dans le code serveur du CRM (pas dans les bibliothèques du navigateur).
const MARKERS = [
  ["createCipheriv", "chiffrement (crypto.ts)"],
  ["DATABASE_URL", "connexion à la base"],
  ["BETTER_AUTH_SECRET", "secret d'authentification"],
  ["META_GRAPH_BASE", "appels serveur à Meta"],
  ["FLOUCI_API_BASE", "passerelle Flouci"],
  ["CLICTOPAY_API_BASE", "passerelle ClicToPay"],
  ["GCAL_API_BASE", "Google Agenda (serveur)"],
  ["GA_ADMIN_API_BASE", "Google Analytics (serveur)"],
  ["system_generated", "conversions Meta (serveur)"],
  ["Parameters:TimeZone", "fichier Google Ads (serveur)"],
  ["OPENAI_API_KEY", "clé OpenAI"],
  ["LOCAL_LLM_API_KEY", "clé LLM local"],
  ["KAPSO_API_KEY", "clé Kapso"],
  ["COMPOSIO_API_KEY", "clé Composio"],
  ["SENTRY_DSN", "DSN Sentry"],
  ["CRON_SECRET", "secret cron"],
  ["KONNECT_API_KEY", "clé Konnect"],
]
const files = (await readdir(dir)).filter((f) => f.endsWith(".js"))
const bad = []
for (const f of files) {
  const s = await readFile(join(dir, f), "utf8")
  for (const [m, what] of MARKERS) if (s.includes(m)) bad.push(`${f} : ${what} (« ${m} »)`)
}
if (bad.length) {
  console.error("CODE SERVEUR ENVOYÉ AU NAVIGATEUR :\n" + bad.map((b) => "  - " + b).join("\n"))
  console.error("Cause habituelle : un fichier de fonctions serveur (createServerFn) exporte aussi une fonction ordinaire qui utilise la base ou le chiffrement. Déplacez-la dans un fichier « -run » ou « -core ».")
  process.exit(1)
}
console.log(`Navigateur propre : ${files.length} fichiers vérifiés, aucun code serveur.`)
