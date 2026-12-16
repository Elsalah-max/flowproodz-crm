// Lancer : node --test src/lib/verified-info.test.ts   (depuis apps/web)
// Sélection des informations vérifiées dans la fiche, par mots du message du client.
import assert from "node:assert/strict"
import { test } from "node:test"
import { selectVerifiedInfo } from "./verified-info.ts"

const FICHE = [
  '<entreprise nom="Energy Car">',
  "Offre Citadine : 90 TND par jour, caution de 500 TND, âge minimum 21 ans.",
  "Offre SUV : 150 TND par jour, caution de 500 TND, livraison gratuite à l'aéroport Tunis-Carthage.",
  "Notre atelier ferme dimanche ; l'agence de voyage organise des circuits en Turquie.",
  "Paiement à la livraison, échange sous 7 jours pour les chaussures.",
  "</entreprise>",
].join("\n")

test("La ligne pertinente pour la question est remontée en premier, l'irrelevante reste dehors", () => {
  const bloc = selectVerifiedInfo("salam, 9addech el prix mta3 SUV ?", FICHE)
  assert.match(bloc, /<informations_verifiees>/)
  assert.match(bloc, /Offre SUV : 150 TND par jour/)
  assert.equal(bloc.includes("circuits en Turquie"), false)
  assert.equal(bloc.includes("Citadine"), false, "la citadine aussi parle de prix, mais « SUV » départage")
})

test("Requête en français et en arabe : la bonne ligne ressort dans les deux cas", () => {
  assert.match(selectVerifiedInfo("Quel est l'âge minimum pour louer une citadine ?", FICHE), /Citadine : 90 TND/)
  assert.match(selectVerifiedInfo("كم سعر إيجار سيارة SUV ؟", "Offre SUV : 150 TND par jour\nOffre Citadine : 90 TND par jour\nPrix des circuits en Turquie : 1500 TND"), /Offre SUV/)
})

test("Aucun mot commun : bloc vide (le modèle garde la fiche complète comme avant)", () => {
  assert.equal(selectVerifiedInfo("bonjour", FICHE), "")
  assert.equal(selectVerifiedInfo("", FICHE), "")
  assert.equal(selectVerifiedInfo("question sur le SUV", ""), "")
})

test("Bornes : nombre de blocs et taille totale respectés", () => {
  const longue = Array.from({ length: 20 }, (_, i) => `Ligne SUV numero ${i} avec un texte suffisamment long pour passer.`)
  const bloc = selectVerifiedInfo("SUV", longue.join("\n"), { maxBlocks: 3, maxChars: 200 })
  const lignes = bloc.split("\n").filter((l) => l.startsWith("Ligne SUV"))
  assert.ok(lignes.length >= 1 && lignes.length <= 3, `${lignes.length} blocs`)
  assert.ok(bloc.length <= 200 + 60, "taille bornée (hors balises d'en-tête)")
})
