// Local CRM capacity, Node 24. From the repo root:
// npm install --no-save --package-lock=false @electric-sql/pglite@0.5.17
// node apps/web/scripts/launch-capacity.mjs
// FLOWPROODZ_CAPACITY_PGLITE can point to the entry file of an existing installation.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { registerHooks } from "node:module"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath, pathToFileURL } from "node:url"

const source = new URL("../src/", import.meta.url)
const migrationDir = new URL("../db/migrations/", import.meta.url)
for (const key of Object.keys(process.env)) {
  if (/^(LOCAL_LLM_|OPENAI_|KAPSO_|COMPOSIO_|SMTP_|GOOGLE_|META_|KONNECT_|DATABASE_)/.test(key)) delete process.env[key]
}
process.env.BETTER_AUTH_SECRET = "synthetic-capacity-secret-32-characters"
process.env.BETTER_AUTH_URL = "https://capacity.example.test"
const originalFetch = globalThis.fetch
globalThis.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.hostname !== "127.0.0.1") throw new Error("Capacity fixture blocks external requests")
  return originalFetch(input, { ...options, redirect: "error" })
}

const emulator = process.env.FLOWPROODZ_CAPACITY_PGLITE
const dependency = emulator ? registerHooks({
  resolve(name, context, next) {
    if (name === "@electric-sql/pglite") return { url: pathToFileURL(emulator).href, shortCircuit: true }
    return next(name, context)
  },
}) : null
const { PGlite } = await import("@electric-sql/pglite")
const { drizzle } = await import("drizzle-orm/pglite")
const pglite = new PGlite()
await pglite.exec("CREATE TABLE _migrations (name text PRIMARY KEY, applied_at timestamp NOT NULL DEFAULT now())")
for (const file of readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort()) {
  await pglite.exec(readFileSync(new URL(file, migrationDir), "utf8"))
  await pglite.query("INSERT INTO _migrations (name) VALUES ($1)", [file])
}
const databaseKey = Symbol.for("flowproodz.capacity.database")
globalThis[databaseKey] = drizzle(pglite)
const databaseModule = `data:text/javascript,${encodeURIComponent('export const db = globalThis[Symbol.for("flowproodz.capacity.database")]')}`

// Exercise the application handlers with a synthetic session, without TanStack's HTTP transport.
const adapter = `
  export const createServerFn = () => {
    let validator;
    const chain = {
      middleware: () => chain,
      validator: (value) => { validator = value; return chain },
      handler: (run) => (session, data) => run({context:{session},data:validator ? validator.parse(data) : data}),
    };
    return chain;
  };
  export const createMiddleware = () => {
    const chain = { middleware: () => chain, server: () => chain };
    return chain;
  };
`
const frameworkModule = `data:text/javascript,${encodeURIComponent(adapter)}`
const modules = registerHooks({
  resolve(name, context, next) {
    if (!context.parentURL?.startsWith(source.href)) return next(name, context)
    if (name === "@tanstack/react-start") return { url: frameworkModule, shortCircuit: true }
    if (name === "@/db") return { url: databaseModule, shortCircuit: true }
    const base = name.startsWith("@/") ? new URL(name.slice(2), source) :
      /^\.\.?\//.test(name) ? new URL(name, context.parentURL) : null
    if (base) {
      for (const suffix of ["", ".ts", ".tsx", "/index.ts"]) {
        const href = base.href + suffix
        if (/\.tsx?$/.test(href) && existsSync(fileURLToPath(href))) return { url: href, shortCircuit: true }
      }
    }
    return next(name, context)
  },
})

const sent = []
let modelCalls = 0
let activeModels = 0
let peakModels = 0
const modelDelayMs = 350
async function serve(handler) {
  const instance = createServer(async (req, res) => {
    try {
      let body = ""
      for await (const chunk of req) body += chunk
      const value = await handler(body ? JSON.parse(body) : {})
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value))
    } catch {
      res.writeHead(500).end()
    }
  })
  await new Promise((resolve, reject) => instance.listen(0, "127.0.0.1", resolve).once("error", reject))
  return instance
}
const model = await serve(async () => {
  modelCalls++
  peakModels = Math.max(peakModels, ++activeModels)
  await delay(modelDelayMs)
  activeModels--
  const content = JSON.stringify({
    analysis: "Recette fictive", reply: "Pour préciser votre besoin, quel délai souhaitez-vous ?", handoff: false,
    reason: "", ask_owner: "", note: "", important: false, media: [], opt_out: false,
  })
  return { choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 10 } }
})
const whatsapp = await serve((body) => {
  if (body.type === "text") sent.push({ to: body.to, message: body.text?.body })
  return { messages: [{ id: `mock-wa-${sent.length}` }] }
})
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${model.address().port}/v1`
process.env.OPENAI_API_KEY = "synthetic-capacity-token"
process.env.META_GRAPH_BASE = `http://127.0.0.1:${whatsapp.address().port}`
process.env.AGENT_REPLY_DELAY_MIN_MS = "0"
process.env.AGENT_REPLY_DELAY_MAX_MS = "0"

const server = (name) => import(new URL(`server/${name}.ts`, source))
const q = async (sql, args = []) => (await pglite.query(sql, args)).rows
const orgs = Array.from({ length: 50 }, (_, n) => ({ organizationId: `capacite-${n + 1}`, index: n + 1 }))
const marker = "Prospect-capacite"
const ms = (value) => Math.round(value)
const report = (times, elapsed, extra) => {
  const ordered = [...times].sort((a, b) => a - b)
  return { ...extra, p50Ms: ms(ordered[Math.ceil(ordered.length * 0.5) - 1]), p95Ms: ms(ordered[Math.ceil(ordered.length * 0.95) - 1]), maxMs: ms(ordered.at(-1)), perSecond: Math.round(1000 * times.length / elapsed * 10) / 10 }
}

async function crmPass(session, { listContacts, setContactStatus }) {
  const from = performance.now()
  const rows = await listContacts(session, { q: marker })
  assert.equal(rows.length, 100)
  assert.ok(rows.every((row) => row.id.startsWith(`${session.organizationId}:`)))
  const id = `${session.organizationId}:1`
  await setContactStatus(session, { id, status: "actif" })
  const [saved] = await q("select status from contact where id=$1 and organization_id=$2", [id, session.organizationId])
  assert.equal(saved.status, "actif")
  return performance.now() - from
}

try {
  const [contacts, { receiveMessage }, { encryptSecret }] = await Promise.all([
    server("contacts"), server("inbound"), server("crypto"),
  ])
  for (const { organizationId: org, index } of orgs) {
    await q("insert into organization (id,name,slug,plan) values ($1,$1,$1,$2)", [org, index <= 5 ? "ia" : "essentiel"])
    await q("insert into contact (id,organization_id,first_name) select $1||':'||n,$1,$2 from generate_series(1,100) n", [org, `${marker}-${index}`])
    if (index > 5) continue
    await q("insert into agent_settings (organization_id,inbox_enabled,reply_mode,agent_name) values ($1,true,'auto','Agent de test')", [org])
    await q("insert into agent_profile (organization_id,sector,tone,languages,offers,faq,summary,summary_validated_at) values ($1,'agence_services','vous_chaleureux','[\"fr\"]','[]','[]','Une agence de création de sites.',now())", [org])
    await q("insert into agent_audit (id,organization_id,status,verdict,profile_updated_at,finished_at) select organization_id,organization_id,'done','ready',updated_at,now() from agent_profile where organization_id=$1", [org])
    await q("insert into integration_meta (organization_id,kind,account_id,account_name,token_enc) values ($1,'whatsapp',$1,'Démo locale',$2)", [org, encryptSecret("jeton-fictif")])
  }
  for (const concurrency of [20, 30, 50]) {
    const start = performance.now()
    const timings = await Promise.all(orgs.slice(0, concurrency).map((session) => crmPass(session, contacts)))
    console.log(JSON.stringify(report(timings, performance.now() - start, { scenario: "crm", concurrency, completed: timings.length, errors: 0, orgIsolation: true })))
  }

  for (const concurrency of [1, 2, 3, 5]) {
    peakModels = 0
    const before = sent.length
    const beforeModels = modelCalls
    const start = performance.now()
    const times = []
    for (let wave = 0; wave < 2; wave++) {
      const batch = orgs.slice(0, concurrency).map(({ organizationId, index }) => ({
        organizationId,
        input: { channel: "WhatsApp", phone: `+2169${String(concurrency * 100 + wave * 10 + index).padStart(7, "0")}`, text: "Notre équipe prépare un nouveau site pour une agence de dix personnes. Pouvez-vous nous aider à organiser le projet ?", externalId: `cap-${concurrency}-${wave}-${index}` },
      }))
      times.push(...await Promise.all(batch.map(async ({ organizationId, input }) => {
        const from = performance.now()
        await receiveMessage(organizationId, input)
        return performance.now() - from
      })))
      await Promise.all(batch.map(async ({ organizationId, input }) => {
        await receiveMessage(organizationId, input)
        const records = await q("select c.organization_id as org from message m join conversation c on c.id=m.conversation_id where m.external_id=$1", [input.externalId])
        assert.deepEqual(records, [{ org: organizationId }])
        assert.equal(sent.filter((item) => item.to === input.phone.slice(1)).length, 1)
      }))
    }
    assert.equal(sent.length - before, times.length)
    assert.equal(modelCalls - beforeModels, times.length)
    console.log(JSON.stringify(report(times, performance.now() - start, { scenario: "agent-simule", concurrency, modelDelayMs, peakModels, completed: times.length, retries: times.length, errors: 0, losses: 0, duplicateSends: 0, orgIsolation: true, pendingAtEnd: activeModels })))
  }

  const start = performance.now()
  const sentBefore = sent.length
  const modelsBefore = modelCalls
  const [crm, agent] = await Promise.all([
    Promise.all(orgs.slice(5, 35).map((session) => crmPass(session, contacts))),
    Promise.all(orgs.slice(0, 3).map(async ({ organizationId, index }) => {
      const from = performance.now()
      const phone = `+2169000100${index}`
      const externalId = `mix-${index}`
      await receiveMessage(organizationId, { channel: "WhatsApp", phone, text: "Notre agence souhaite un site bilingue pour présenter ses services en ligne. Quel serait le processus ?", externalId })
      const records = await q("select c.organization_id as org from message m join conversation c on c.id=m.conversation_id where m.external_id=$1", [externalId])
      assert.deepEqual(records, [{ org: organizationId }])
      assert.equal(sent.filter((item) => item.to === phone.slice(1)).length, 1)
      return performance.now() - from
    })),
  ])
  assert.equal(sent.length - sentBefore, 3)
  assert.equal(modelCalls - modelsBefore, 3)
  const duration = performance.now() - start
  console.log(JSON.stringify({ scenario: "pilote-mixte", crm: report(crm, duration, { completed: crm.length }), agent: report(agent, duration, { completed: agent.length, modelDelayMs }), errors: 0, losses: 0, duplicateSends: 0 }))
} finally {
  modules.deregister()
  dependency?.deregister()
  delete globalThis[databaseKey]
  globalThis.fetch = originalFetch
  await pglite.close()
  for (const instance of [model, whatsapp]) {
    instance.closeAllConnections()
    instance.close()
  }
}
