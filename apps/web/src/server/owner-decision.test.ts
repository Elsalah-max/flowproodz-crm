import { test } from "node:test"
import assert from "node:assert/strict"
import { canDecideChatAction, matchesOwnerNumber, ownerDecision } from "./owner-decision.ts"

const first = { id: "abc12345-aaaa-4000-8000-000000000000", summary: "Devis A" }
const second = { id: "def67890-bbbb-4000-8000-000000000000", summary: "Devis B" }

test("Numéro propriétaire : forme tunisienne locale, internationale et indicatif différent", () => {
  assert.equal(matchesOwnerNumber("22 345 678", "+21622345678"), true)
  assert.equal(matchesOwnerNumber("00216 22 345 678", "21622345678"), true)
  assert.equal(matchesOwnerNumber("+21622345678", "+33322345678"), false)
  assert.equal(matchesOwnerNumber(null, "22345678"), false)
  assert.equal(matchesOwnerNumber("1122", "1122"), false)
})

test("Deux demandes simultanées exigent un choix explicite, y compris pour l’annulation", () => {
  for (const word of ["OUI", "NON", "ok", "vas-y", "cancel"]) {
    assert.equal(ownerDecision(word, [first, second])?.action, undefined)
  }
  assert.equal(ownerDecision("OUI ABC12345", [second, first])?.action, first)
  assert.deepEqual(ownerDecision("NON #def67890", [first, second]), { action: second, approve: false })
  assert.equal(ownerDecision("OUI 12345678", [first])?.action, undefined)
  assert.equal(ownerDecision("OUI abc12345", [first, { ...second, id: "abc12345-eeee-4000-8000-000000000000" }])?.action, undefined)
  assert.equal(ownerDecision("oui", [first])?.action, first)
  assert.equal(ownerDecision("je pense que oui", [first]), null)
})

test("Le membre peut préparer un brouillon mais seul le propriétaire confirme le devis", () => {
  for (const kind of ["quote_send", "create_and_send_quote", "send_existing_quote", "invoice_send"]) {
    assert.equal(canDecideChatAction("member", kind), false)
    assert.equal(canDecideChatAction("owner", kind), true)
  }
  assert.equal(canDecideChatAction("member", "quote_draft"), true)
})
