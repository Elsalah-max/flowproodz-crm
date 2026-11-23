// Lancer : node --test src/server/owner-answer.test.ts   (depuis apps/web)
import assert from "node:assert/strict"
import { test } from "node:test"
import { questionRef, relayAnswer, routeOwnerMessage } from "./owner-answer.ts"
import type { PendingQuestion, RelayDeps } from "./owner-answer.ts"

const KARIM: PendingQuestion = { id: "a3f9b2c1-0000-4000-8000-000000000001", conversationId: "conv-karim", question: "Karim demande -10 % sur le devis de 2 000 TND" }
const SARA: PendingQuestion = { id: "77de1111-0000-4000-8000-000000000002", conversationId: "conv-sara", question: "Sara demande si on livre à Sfax" }

/** Fausses dépendances qui enregistrent tout ce qui est fait. */
function fakeDeps(over: Partial<RelayDeps> = {}) {
  const log = { sent: [] as { conv: string; text: string }[], released: [] as string[], notes: [] as string[], claimed: [] as string[] }
  const deps: RelayDeps = {
    claim: async (id) => (log.claimed.push(id), true),
    release: async (id) => void log.released.push(id),
    rewrite: async (_q, answer) => `Bonne nouvelle : ${answer}`,
    send: async (conv, text) => (log.sent.push({ conv, text }), true),
    noteInternal: async (_c, t) => void log.notes.push(t),
    contactName: async () => "Karim",
    ...over,
  }
  return { deps, log }
}

test("1. « où en est Karim ? » avec une question en attente : rien ne part au client", async () => {
  const { deps, log } = fakeDeps()
  const route = routeOwnerMessage("où en est Karim ?", [KARIM, SARA])
  assert.equal(route.kind, "internal")
  // Même un message qui ressemble à une réponse mais sans référence reste interne.
  assert.equal(routeOwnerMessage("oui 10 % c'est ok", [KARIM]).kind, "internal")
  assert.equal(routeOwnerMessage("Oui", [KARIM]).kind, "internal")
  assert.deepEqual(log.sent, [])
  assert.deepEqual(log.claimed, []) // la question reste ouverte
  void deps
})

test("2. Réponse claire avec le bon identifiant : seule cette réponse part, vers le bon client", async () => {
  const { deps, log } = fakeDeps()
  const route = routeOwnerMessage(`REPONSE ${questionRef(KARIM.id)} : oui, 10 % c'est ok`, [KARIM, SARA])
  assert.equal(route.kind, "answer")
  if (route.kind !== "answer") return
  assert.equal(route.question.id, KARIM.id)
  assert.equal(route.answer, "oui, 10 % c'est ok")
  const result = await relayAnswer(deps, route.question, route.answer)
  assert.equal(result, "Transmis à Karim.")
  assert.deepEqual(log.sent, [{ conv: "conv-karim", text: "Bonne nouvelle : oui, 10 % c'est ok" }])
  assert.deepEqual(log.claimed, [KARIM.id]) // Sara n'est pas touchée
  assert.deepEqual(log.released, [])
})

test("3. La reformulation échoue : aucun texte brut ne part, la question reste à traiter", async () => {
  for (const rewrite of [
    async () => {
      throw new Error("timeout OpenAI")
    },
    async () => "",
    async () => "   ",
    async () => "A_CLARIFIER",
  ] as RelayDeps["rewrite"][]) {
    const { deps, log } = fakeDeps({ rewrite })
    const result = await relayAnswer(deps, KARIM, "oui 10 % ok")
    assert.deepEqual(log.sent, [], "rien ne doit partir au client")
    assert.deepEqual(log.released, [KARIM.id], "la question est remise en attente")
    assert.equal(log.notes.length, 1, "une note interne visible est laissée")
    assert.ok(log.notes[0]!.includes(KARIM.question))
    assert.ok(!result.includes("oui 10 % ok"), "le texte brut n'est pas renvoyé comme message client")
    assert.ok(result.includes("Rien n'a été envoyé"))
  }
})

test("Échec d'envoi (canal indisponible) : la question reste à traiter", async () => {
  const { deps, log } = fakeDeps({ send: async () => false })
  const result = await relayAnswer(deps, KARIM, "oui")
  assert.deepEqual(log.released, [KARIM.id])
  assert.ok(result.includes("canal indisponible"))
})

test("Référence inconnue, absente de la réponse ou ambiguë : demande de préciser, rien n'est envoyé", () => {
  const unknown = routeOwnerMessage("REPONSE ok", [KARIM])
  assert.equal(unknown.kind, "clarify") // pas d'identifiant : on demande de préciser
  const missing = routeOwnerMessage("REPONSE 0000 : ok", [KARIM])
  assert.equal(missing.kind, "clarify")
  const empty = routeOwnerMessage(`REPONSE ${questionRef(KARIM.id)} :`, [KARIM])
  assert.equal(empty.kind, "clarify")
  const twin: PendingQuestion = { ...SARA, id: `${KARIM.id.slice(0, 4)}ffff-0000-4000-8000-000000000003` }
  const ambiguous = routeOwnerMessage(`REPONSE ${questionRef(KARIM.id)} : ok`, [KARIM, twin])
  assert.equal(ambiguous.kind, "clarify")
})

test("Question déjà prise par un autre message : rien n'est envoyé", async () => {
  const { deps, log } = fakeDeps({ claim: async () => false })
  await relayAnswer(deps, KARIM, "oui")
  assert.deepEqual(log.sent, [])
})
