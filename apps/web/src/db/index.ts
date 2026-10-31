import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import * as schema from "./schema"

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error("DATABASE_URL n'est pas défini")

const globalForDb = globalThis as unknown as { __pool?: Pool }
const pool = (globalForDb.__pool ??= new Pool({ connectionString, max: 10, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined }))

export const db = drizzle(pool, { schema })
