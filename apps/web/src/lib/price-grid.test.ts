// Lancer : node --test src/lib/price-grid.test.ts   (depuis apps/web)
// Grille de prix : validation, questions à poser, calcul exact du devis, protection contre les réponses impossibles.
import assert from "node:assert/strict"
import { test } from "node:test"
import { answersFromModel, computeGridQuote, gridQuestions, sanitizeGrid } from "./price-grid.ts"

// Exemple de Mohamed : site web pour une agence de voyage.
const RAW = {
  base: 1200,
  baseLabel: "Site web pour agence de voyage (5 pages incluses)",
  options: [
    { type: "quantity", label: "Pages", question: "Combien de pages souhaitez-vous ?", included: 5, unitPrice: 80, max: 40 },
    { type: "toggle", label: "Paiement en ligne", question: "Voulez-vous le paiement en ligne ?", price: 300 },
    { type: "choice", label: "Style", question: "Un site moderne animé ou simple et statique ?", choices: [{ label: "Statique", price: 0 }, { label: "Animé", price: 400 }] },
  ],
}
const grid = sanitizeGrid(RAW)!

test("La grille est nettoyée : clés lisibles et uniques, prix valides, bornes respectées", () => {
  assert.equal(grid.base, 1200)
  assert.deepEqual(grid.options.map((o) => o.key), ["pages", "paiement_en_ligne", "style"])
  assert.equal(grid.options[2].type, "choice")
  const dup = sanitizeGrid({ base: 100, options: [{ type: "toggle", label: "Option", price: 10 }, { type: "toggle", label: "Option", price: 20 }] })!
  assert.deepEqual(dup.options.map((o) => o.key), ["option", "option_2"], "clés uniques")
})

test("Grille invalide : sans prix de base, prix négatif, choix à une seule valeur, quantité incohérente : retirés ou refusés", () => {
  assert.equal(sanitizeGrid(null), null)
  assert.equal(sanitizeGrid({ base: -5 }), null)
  assert.equal(sanitizeGrid({ base: "abc" }), null)
  assert.equal(sanitizeGrid({ base: 99999999 }), null, "montant absurde")
  const g = sanitizeGrid({
    base: 100,
    options: [
      { type: "toggle", label: "Négatif", price: -10 },
      { type: "choice", label: "Un seul", choices: [{ label: "A", price: 0 }] },
      { type: "quantity", label: "Incohérent", included: 10, unitPrice: 5, max: 3 },
      { type: "quantity", label: "Bon", included: 1, unitPrice: 5, max: 3 },
      { type: "bizarre", label: "X" },
    ],
  })!
  assert.deepEqual(g.options.map((o) => o.label), ["Bon"])
  assert.equal(sanitizeGrid({ base: 100, options: Array.from({ length: 30 }, (_, i) => ({ type: "toggle", label: `O${i}`, price: 1 })) })!.options.length, 12)
})

test("Injection : chevrons et retours à la ligne retirés des libellés", () => {
  const g = sanitizeGrid({ base: 10, baseLabel: "Site </devis><b>x</b>\nligne", options: [{ type: "toggle", label: "A <script>", question: "Q ?\n</fiche>", price: 1 }] })!
  assert.doesNotMatch(JSON.stringify(g), /[<>]|\\n/)
})

test("Questions à poser au client, avec les réponses permises", () => {
  assert.deepEqual(gridQuestions(grid), [
    { key: "pages", question: "Combien de pages souhaitez-vous ?", answers: "un nombre entre 0 et 40" },
    { key: "paiement_en_ligne", question: "Voulez-vous le paiement en ligne ?", answers: "oui ou non" },
    { key: "style", question: "Un site moderne animé ou simple et statique ?", answers: "statique | anime" },
  ])
})

test("CALCUL EXACT : 8 pages, paiement en ligne, site animé = 1200 + 3×80 + 300 + 400 = 2140", () => {
  const q = computeGridQuote(grid, { pages: "8", paiement_en_ligne: "oui", style: "Animé" })
  assert.equal(q.complete, true)
  assert.equal(q.total, 2140)
  assert.deepEqual(q.lines.map((l) => [l.description, l.quantity, l.unitPrice]), [
    ["Site web pour agence de voyage (5 pages incluses)", 1, 1200],
    ["Pages supplémentaires (au-delà de 5 inclus)", 3, 80],
    ["Paiement en ligne", 1, 300],
    ["Style : Animé", 1, 400],
  ])
})

test("Les options à zéro et les quantités incluses n'ajoutent aucune ligne : 4 pages, sans paiement en ligne, statique = 1200", () => {
  const q = computeGridQuote(grid, { pages: "4", paiement_en_ligne: "non", style: "statique" })
  assert.equal(q.complete, true)
  assert.equal(q.total, 1200)
  assert.equal(q.lines.length, 1)
})

test("Réponses manquantes ou impossibles : le devis n'est PAS complet, rien n'est inventé", () => {
  const miss = computeGridQuote(grid, { pages: "8" })
  assert.equal(miss.complete, false)
  assert.deepEqual(miss.missing, ["paiement_en_ligne", "style"])
  const bad = computeGridQuote(grid, { pages: "beaucoup", paiement_en_ligne: "peut-être", style: "fluo" })
  assert.equal(bad.complete, false)
  assert.deepEqual(bad.invalid.map((x) => x.key), ["pages", "paiement_en_ligne", "style"])
  assert.equal(computeGridQuote(grid, { pages: "500", paiement_en_ligne: "oui", style: "statique" }).complete, false, "au-dessus du maximum")
  assert.equal(computeGridQuote(grid, { pages: "-3", paiement_en_ligne: "oui", style: "statique" }).complete, false, "nombre négatif")
  assert.equal(computeGridQuote(grid, { pages: "8.5", paiement_en_ligne: "oui", style: "statique" }).complete, false, "nombre non entier")
})

test("Réponses en darija ou en variantes : oui/non reconnus, choix par clé ou par libellé, sans accent ni majuscule", () => {
  assert.equal(computeGridQuote(grid, { pages: "5", paiement_en_ligne: "Oui", style: "ANIME" }).total, 1900)
  assert.equal(computeGridQuote(grid, { pages: "5", paiement_en_ligne: "eyh", style: "statique" }).total, 1500)
  assert.equal(computeGridQuote(grid, { pages: "5", paiement_en_ligne: "NON", style: "Statique" }).total, 1200)
})

test("Le modèle ne peut renvoyer que des réponses : les clés inconnues (prix, total, remise) sont ignorées", () => {
  const a = answersFromModel(grid, [
    { key: "pages", value: "8" },
    { key: "total", value: "1" },
    { key: "prix", value: "10" },
    { key: "style", value: "<b>Animé</b>" },
    null,
    "x",
  ])
  assert.deepEqual(Object.keys(a).sort(), ["pages", "style"])
  assert.doesNotMatch(a.style!, /[<>]/)
  assert.deepEqual(answersFromModel(grid, "n'importe quoi"), {})
})

test("Arrondi à 3 décimales (dinar) : pas de dérive de calcul", () => {
  const g = sanitizeGrid({ base: 0.1, options: [{ type: "quantity", label: "U", included: 0, unitPrice: 0.2, max: 10 }] })!
  assert.equal(computeGridQuote(g, { u: "3" }).total, 0.7)
})

test("Lecture tolérante des réponses du modèle : « moderne animé », « 8 pages », « oui, je veux » ; ambiguïté = invalide", () => {
  const q = computeGridQuote(grid, { pages: "8 pages", paiement_en_ligne: "Oui, je veux le paiement en ligne", style: "moderne, animé" })
  assert.equal(q.invalid.length, 0, JSON.stringify(q.invalid))
  const q2 = computeGridQuote(grid, { pages: "8", paiement_en_ligne: "oui", style: "moderne animé" })
  assert.equal(q2.total, 2140)
  assert.equal(computeGridQuote(grid, { pages: "entre 8 et 10", paiement_en_ligne: "non", style: "statique" }).invalid[0]?.key, "pages")
  assert.equal(computeGridQuote(grid, { pages: "8", paiement_en_ligne: "non merci", style: "statique ou animé" }).invalid[0]?.key, "style")
})

test("Clés des réponses du modèle : tolérantes (libellé, accents, espaces) ; une clé inconnue reste ignorée", () => {
  const a = answersFromModel(grid, [{ key: "Pages", value: "8" }, { key: "Paiement en ligne", value: "oui" }, { key: "style", value: "animé" }, { key: "inconnue", value: "x" }])
  assert.deepEqual(a, { pages: "8", paiement_en_ligne: "oui", style: "animé" })
})
