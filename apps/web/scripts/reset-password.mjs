// Réinitialise le mot de passe d'un compte. À lancer par vous, depuis un terminal :
//   node scripts/reset-password.mjs flowproodz@gmail.com
// La base visée est celle de DATABASE_URL (apps/web/.env en local, ou .env.production).
import { readFileSync, existsSync } from "node:fs"
import { createInterface } from "node:readline"
import { hashPassword } from "better-auth/crypto"
import pg from "pg"

function loadEnv(file) {
  if (!existsSync(file)) return
  for (const line of readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]
  }
}
loadEnv(process.env.ENV_FILE || ".env")

const email = (process.argv[2] || "").trim().toLowerCase()
if (!email || !process.env.DATABASE_URL) {
  console.error("Usage : node scripts/reset-password.mjs <e-mail>   (DATABASE_URL doit être défini)")
  process.exit(1)
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl._writeToOutput = (s) => {
      if (rl.line === undefined || s.includes(question)) process.stdout.write(s)
      else if (s === "\r\n" || s === "\n") process.stdout.write(s)
    }
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer)
    })
  })
}

const host = new URL(process.env.DATABASE_URL).host
console.log(`Base visée : ${host}`)
const pw = await ask("Nouveau mot de passe (8 caractères min.) : ")
const pw2 = await ask("Confirmez le mot de passe : ")
if (pw.length < 8 || pw !== pw2) {
  console.error("\nLes mots de passe sont différents ou trop courts. Rien n'a été modifié.")
  process.exit(1)
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
})
await client.connect()
try {
  const hash = await hashPassword(pw)
  const res = await client.query(
    `update account set password = $1, updated_at = now()
     where provider_id = 'credential' and user_id = (select id from "user" where email = $2)
     returning id`,
    [hash, email],
  )
  if (res.rowCount === 0) {
    console.error(`\nAucun compte trouvé pour ${email}. Rien n'a été modifié.`)
    process.exit(1)
  }
  await client.query(`delete from session where user_id = (select id from "user" where email = $1)`, [email])
  console.log(`\nMot de passe modifié pour ${email}. Vous pouvez vous connecter.`)
} finally {
  await client.end()
}
