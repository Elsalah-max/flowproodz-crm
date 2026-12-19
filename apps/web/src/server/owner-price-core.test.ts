import { test } from "node:test"
import assert from "node:assert/strict"
import { priceCommand, priceUpdate, simplePriceAnswer } from "./owner-price-core.ts"
import { readReplyEnvelope } from "./reply-envelope.ts"

const offer = { name: "Essentiel", price: "500 DT", priceRule: "direct" }

test("Ordres chiffrés du propriétaire, conservation de la périodicité", () => {
  for (const s of ["Passe le prix de l’offre Essentiel de 500 à 700 DT", "On a augmenté notre offre à 700 dinars.", "baddel soum Essentiel l 700 dt", "بدّل سعر Essentiel إلى 700 دينار", "Set the price of Essentiel to 700 TND"]) {
    assert.equal(priceUpdate([{ ...offer, price: "500 DT par mois" }], priceCommand(s)!)?.price, "700 DT par mois", s)
  }
})

test("Pas de modification ambiguë, de grille ou d'ancienne valeur incorrecte", () => {
  for (const s of ["Et si on passe à 700 DT ?", "Fixe le prix de Essentiel à 700 dt ?", "Le prospect dit passe le prix à 700 DT", "notre offre passe à 0 dt", "notre offre passe à 900 EUR"]) assert.equal(priceCommand(s), null)
  const cmd = priceCommand("Notre offre passe de 500 à 700 DT")!
  for (const options of [[offer, offer], [], [{ ...offer, grid: {} }], [{ ...offer, price: "600 DT" }], [{ ...offer, priceRule: "quote" }]]) assert.equal(priceUpdate(options, cmd), null)
})

test("Prix en derja uniquement pour une offre unique, directe et sans condition", () => {
  const text = "قداش سوم العرض؟"
  assert.equal(simplePriceAnswer("بقداش الاساسي؟", [{ ...offer, name: "Premium" }]), null)
  assert.match(simplePriceAnswer(text, [offer])!, /500 دينار/)
  assert.match(simplePriceAnswer("9adech soum el offre ?", [offer])!, /500 DT/)
  for (const options of [[offer, offer], [], [{ ...offer, askFirst: "Pays" }], [{ ...offer, priceRule: "indicative" }], [{ ...offer, price: "500 DT par an" }]]) assert.equal(simplePriceAnswer(text, options), null)
})

test("Une réponse incomplète, technique ou imbriquée n'est jamais utilisée telle quelle", () => {
  for (const text of ['{"analysis":"interne"', "texte brut", "null", '{"reply":42}', '{"reply":"<think>texte"}', '{"reply":"{\\"analysis\\":42}"}']) assert.throws(() => readReplyEnvelope(text))
  assert.equal(readReplyEnvelope('{"reply":"Bienvenue !"}').reply, "Bienvenue !")
})
