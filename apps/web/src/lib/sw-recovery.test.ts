import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const worker = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8")
const origin = "https://recette.invalid"
type Query = { url: string; mode: string; method: string }
type FetchEvent = { request: Query; respondWith: (pending: Promise<Response>) => void }

function simulate(reply: () => Promise<Response>) {
  const writes: string[] = []
  let calls = 0
  let handle: (event: FetchEvent) => void
  runInNewContext(worker, {
    URL, Response,
    self: {
      location: { origin },
      addEventListener: (name: string, fn: typeof handle) => { if (name === "fetch") handle = fn },
    },
    caches: {
      match: async () => new Response("offline"),
      open: async () => ({
        match: async () => undefined,
        put: async (req: Query) => { writes.push(req.url) },
      }),
    },
    fetch: () => { calls++; return reply() },
  })
  return {
    writes,
    calls: () => calls,
    async request(path: string, mode = "navigate", method = "GET") {
      let result: Promise<Response> | undefined
      handle({ request: { url: new URL(path, origin).href, mode, method }, respondWith: (p) => { result = p } })
      return result
    },
  }
}

test("429 de navigation vide : affiche la reprise sans masquer le statut ni relancer", async () => {
  const sw = simulate(async () => new Response(null, { status: 429, headers: { "Retry-After": "85" } }))
  const res = await sw.request("/agent?org=prive")
  assert.equal(res?.status, 429)
  assert.equal(res.headers.get("Retry-After"), "85")
  assert.equal(res.headers.get("Cache-Control"), "no-store")
  const html = await res.text()
  assert.match(html, /85 s/)
  assert.match(html, /Rouvrir la page/)
  assert.doesNotMatch(html, /prive|<script|http-equiv|<form/i)
  assert.equal(sw.calls(), 1)
  assert.deepEqual(sw.writes, [])
})

test("jamais de rejeu du chat, des API, des fonctions serveur ou de trafic tiers", async () => {
  const sw = simulate(async () => new Response())
  for (const path of ["/_serverFn/lecture", "/api/auth", "/api/export/contacts", "https://tiers.invalid/agent"]) {
    assert.equal(await sw.request(path), undefined)
  }
  assert.equal(await sw.request("/agent", "cors", "POST"), undefined)
  assert.equal(sw.calls(), 0)
})

test("module de page refusé puis disponible : seule la réponse valide est mise en cache", async () => {
  const path = "/assets/_app.agent-test.js"
  let response = new Response(null, { status: 429 })
  const sw = simulate(async () => response)
  assert.equal((await sw.request(path, "cors"))?.status, 429)
  assert.deepEqual(sw.writes, [])
  response = new Response("challenge", { headers: { "Content-Type": "text/html" } })
  await sw.request(path, "cors")
  response = new Response("private", { headers: { "Cache-Control": "private" } })
  await sw.request(path, "cors")
  assert.deepEqual(sw.writes, [])
  response = new Response("export {}", { headers: { "Content-Type": "application/javascript" } })
  assert.equal((await sw.request(path, "cors"))?.status, 200)
  assert.deepEqual(sw.writes, [origin + path])
})

test("la protection du fournisseur, la navigation normale et la page hors ligne restent disponibles", async () => {
  for (const reply of [
    new Response("protection", { status: 429, headers: { "Content-Type": "text/html" } }),
    new Response("challenge", { status: 429, headers: { "cf-mitigated": "challenge" } }),
    new Response("ok"),
  ]) {
    const sw = simulate(async () => reply)
    assert.equal(await sw.request("/agent"), reply)
    assert.deepEqual(sw.writes, [])
  }
  const sw = simulate(async () => { throw new Error("offline") })
  assert.equal(await (await sw.request("/agent"))?.text(), "offline")
})
