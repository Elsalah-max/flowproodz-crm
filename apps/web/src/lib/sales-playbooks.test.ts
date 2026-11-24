// Lancer : node --test src/lib/sales-playbooks.test.ts   (depuis apps/web)
// Modèles de déroulé de vente : taille, sécurité du texte, contenu clé de la méthode « diagnostic avant proposition ».
import assert from "node:assert/strict"
import { test } from "node:test"
import { PLAYBOOK_MAX, SALES_PLAYBOOKS, playbookFor } from "./sales-playbooks.ts"

test("Chaque modèle tient dans la limite d'une réponse de la fiche et ne contient aucune balise", () => {
  for (const [sector, text] of Object.entries(SALES_PLAYBOOKS)) {
    assert.ok(text && text.length > 300, `${sector} : trop court`)
    assert.ok(text.length <= PLAYBOOK_MAX, `${sector} : ${text.length} caractères (max ${PLAYBOOK_MAX})`)
    assert.doesNotMatch(text, /[<>]/, `${sector} : chevrons interdits`)
    assert.match(text, /^Déroulé d'une vente/, `${sector} : doit commencer par le titre`)
  }
})

test("Les cinq métiers prioritaires ont un modèle, les autres secteurs n'en ont pas (encore)", () => {
  for (const s of ["agence_services", "voyages", "location_voitures", "immobilier", "ecommerce"] as const) assert.ok(playbookFor(s), s)
  assert.equal(playbookFor("sante"), null)
  assert.equal(playbookFor(null), null)
  assert.equal(playbookFor(undefined), null)
})

test("Méthode agence : accrocher par le résultat, diagnostic avant toute proposition, objectif et budget ensemble, jamais de prix en premier, repère interne jamais dit", () => {
  const t = playbookFor("agence_services")!
  assert.match(t, /ACCROCHER/)
  assert.match(t, /plus de réservations/)
  assert.match(t, /DIAGNOSTIC/)
  assert.match(t, /je dois analyser votre site et vos réseaux sociaux/)
  assert.match(t, /OBJECTIF ET BUDGET ENSEMBLE/)
  assert.match(t, /60 réservations/)
  assert.match(t, /NE DONNE JAMAIS NOS PRIX EN PREMIER/)
  assert.match(t, /SANS SITE WEB/)
  assert.match(t, /à ne JAMAIS dire au client/)
  assert.match(t, /Ne commente JAMAIS un site que tu n'as pas vu/)
})

test("Les autres modèles reprennent les règles de sécurité : jamais de prix définitif, de disponibilité ni de confirmation inventés", () => {
  assert.match(playbookFor("voyages")!, /Tu ne confirmes jamais une disponibilité ni un prix final/)
  assert.match(playbookFor("location_voitures")!, /Tu ne dis jamais « c'est réservé »/)
  assert.match(playbookFor("immobilier")!, /ne confirmes AUCUN créneau/)
  assert.match(playbookFor("ecommerce")!, /n'affirmes jamais qu'un article est en stock/)
})
