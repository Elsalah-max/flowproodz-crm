// Lancer : node --test src/lib/legal-content.test.ts   (depuis apps/web)
// La forme juridique (SUARL) et le capital ne s'affichent QUE si la raison sociale exacte est réglée :
// jamais attachés à un nom par défaut ("Flowproodz") qui ne serait pas encore la vraie raison sociale.
import assert from "node:assert/strict"
import { test } from "node:test"
import { privacy, terms } from "./legal-content.ts"

const SET: Parameters<typeof terms>[0] = { name: "SOCIETE PROODZ", taxId: "1954303Z/A/M000", address: "120 Rue Radhia Haddad, Bab Bhar, Tunis 1000", email: "contact@proodz.com" }
const UNSET: Parameters<typeof terms>[0] = { name: "Flowproodz", taxId: null, address: null, email: "flowproodz@gmail.com" }

test("Raison sociale réglée sur SOCIETE PROODZ : la forme juridique (SUARL) et le capital apparaissent, en français et en anglais", () => {
  const fr = terms(SET, "fr").blocks[0]!.list!.join(" | ")
  assert.match(fr, /Éditeur : SOCIETE PROODZ/)
  assert.match(fr, /Forme juridique : Société Unipersonnelle à Responsabilité Limitée \(SUARL\) au capital de 1 000 dinars tunisiens/)
  assert.match(fr, /Matricule fiscal : 1954303Z\/A\/M000/)
  const en = privacy(SET, "en").blocks[0]!.list!.join(" | ")
  assert.match(en, /Legal form: Single-Member Limited Liability Company \(SUARL\)/)
})

test("Raison sociale PAS encore réglée (nom par défaut) : aucune forme juridique affichée — jamais attachée à un nom non confirmé", () => {
  const fr = terms(UNSET, "fr").blocks[0]!.list!.join(" | ")
  assert.doesNotMatch(fr, /Forme juridique/)
  assert.doesNotMatch(fr, /SUARL/)
})

test("Insensible à la casse et aux espaces autour (orthographe officielle, sans accent) ; jamais pour un autre nom", () => {
  const spaced = terms({ ...UNSET, name: "  Societe proodz  " }, "fr").blocks[0]!.list!.join(" | ")
  assert.match(spaced, /Forme juridique/)
  const other = terms({ ...UNSET, name: "SOCIETE PROODZ DIGITAL" }, "fr").blocks[0]!.list!.join(" | ")
  assert.doesNotMatch(other, /Forme juridique/)
})
