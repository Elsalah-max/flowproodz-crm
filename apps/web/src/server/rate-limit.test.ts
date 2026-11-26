// Lancer : node --test src/server/rate-limit.test.ts   (depuis apps/web)
import assert from "node:assert/strict"
import { test } from "node:test"
import { clientIp, cookieKey, resetLimit, tooMany } from "./rate-limit.ts"

test("Limiteur : au-delà de max tentatives dans la fenêtre = bloqué ; après la fenêtre ou une remise à zéro = libre", () => {
  const t0 = 1_000_000
  for (let i = 0; i < 5; i++) assert.equal(tooMany("k", 5, 60_000, t0 + i), false)
  assert.equal(tooMany("k", 5, 60_000, t0 + 10), true, "6e essai bloqué")
  assert.equal(tooMany("k", 5, 60_000, t0 + 120_000), false, "fenêtre passée")
  resetLimit("k")
  assert.equal(tooMany("k", 1, 60_000, t0), false)
  assert.equal(tooMany("autre", 1, 60_000, t0), false, "clés indépendantes")
})

test("Empreinte : x-real-ip, sinon la première adresse de x-forwarded-for ; cookie haché", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 9.9.9.9" })), "1.1.1.1")
  assert.equal(clientIp(new Headers({ "x-real-ip": "2.2.2.2", "x-forwarded-for": "1.1.1.1" })), "2.2.2.2")
  assert.equal(clientIp(new Headers()), "local")
  assert.match(cookieKey(new Headers({ cookie: "a=b" })), /^[0-9a-f]{32}$/)
  assert.notEqual(cookieKey(new Headers({ cookie: "a=b" })), cookieKey(new Headers({ cookie: "a=c" })))
})
