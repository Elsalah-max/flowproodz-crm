import assert from "node:assert/strict"
import { test } from "node:test"
import { integrationStatusMessage } from "./integration-status.ts"

test("erreur de table : message utilisateur sans SQL brut", () => {
  const message = integrationStatusMessage("Composio", new Error('relation "integration_composio" does not exist'))
  assert.equal(message, "Composio : la base de données n'est pas à jour. Lancez les migrations puis réessayez.")
  assert.equal(message.includes("integration_composio"), false)
})

test("erreur API : message générique sans exposer la réponse externe", () => {
  const message = integrationStatusMessage("Kapso", new Error("HTTP 401 secret=hidden-token"))
  assert.equal(message, "Kapso : service momentanément indisponible. Réessayez.")
  assert.equal(message.includes("hidden-token"), false)
})
