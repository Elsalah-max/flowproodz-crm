import { readFileSync } from "node:fs"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import * as schema from "./schema"

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error("DATABASE_URL n'est pas défini")

/**
 * TLS vers la base : chiffré dès que DATABASE_SSL=true. La vérification du certificat
 * est activée dès que DATABASE_CA_PATH pointe sur le certificat CA officiel de la base
 * (téléchargé depuis Supabase) — sans ça, la connexion reste chiffrée mais l'identité
 * du serveur n'est pas prouvée, d'où l'avertissement explicite au démarrage.
 */
function dbSsl() {
  if (process.env.DATABASE_SSL !== "true") return undefined
  const caPath = process.env.DATABASE_CA_PATH?.trim()
  if (caPath) {
    try {
      return { ca: readFileSync(caPath), rejectUnauthorized: true }
    } catch {
      throw new Error(`DATABASE_CA_PATH illisible : ${caPath} (déposez le certificat CA de la base sur le serveur, ou retirez la variable)`)
    }
  }
  console.warn("[db] DATABASE_SSL=true sans DATABASE_CA_PATH : connexion chiffrée mais certificat NON vérifié. Définissez DATABASE_CA_PATH (certificat CA téléchargé depuis Supabase) pour activer la vérification.")
  return { rejectUnauthorized: false }
}

const globalForDb = globalThis as unknown as { __pool?: Pool }
const pool = (globalForDb.__pool ??= new Pool({ connectionString, max: 10, ssl: dbSsl() }))

export const db = drizzle(pool, { schema })
