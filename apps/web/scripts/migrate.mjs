// Applique les migrations SQL de db/migrations dans l'ordre, une seule fois chacune.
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
const client = new pg.Client({
  connectionString: url,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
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
