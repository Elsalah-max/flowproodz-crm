// Applique les migrations SQL de db/migrations dans l'ordre, une seule fois chacune.
import { readFileSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const url = process.env.DATABASE_URL
if (!url) {
  console.error("DATABASE_URL manquant")
  process.exit(1)
}

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations")
// Même politique TLS que src/db/index.ts : vérification du certificat si DATABASE_CA_PATH
// est défini (certificat CA officiel de la base), sinon avertissement explicite.
function sslOptions() {
  if (process.env.DATABASE_SSL !== "true") return undefined
  const caPath = process.env.DATABASE_CA_PATH?.trim()
  if (caPath) {
    try {
      return { ca: readFileSync(caPath), rejectUnauthorized: true }
    } catch {
      throw new Error(`DATABASE_CA_PATH illisible : ${caPath} (déposez le certificat CA de la base sur le serveur, ou retirez la variable)`)
    }
  }
  console.warn("[migrate] DATABASE_SSL=true sans DATABASE_CA_PATH : certificat NON vérifié. Définissez DATABASE_CA_PATH pour activer la vérification.")
  return { rejectUnauthorized: false }
}

const client = new pg.Client({
  connectionString: url,
  ssl: sslOptions(),
})
await client.connect()
try {
  await client.query(
    "CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamp NOT NULL DEFAULT now())",
  )
  const done = new Set((await client.query("SELECT name FROM _migrations")).rows.map((r) => r.name))
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()
  for (const file of files) {
    if (done.has(file)) continue
    await client.query("BEGIN")
    try {
      await client.query(await readFile(join(dir, file), "utf8"))
      await client.query("INSERT INTO _migrations (name) VALUES ($1)", [file])
      await client.query("COMMIT")
      console.log("Migration appliquée :", file)
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    }
  }
  console.log("Base à jour.")
} finally {
  await client.end()
}
