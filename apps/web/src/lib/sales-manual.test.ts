// Lancer : node --test src/lib/sales-manual.test.ts   (depuis apps/web)
// Manuel du commercial v1 : des dossiers bien formés, qui n'apprennent jamais à l'Agent à inventer, et qu'il reçoit bien.
import assert from "node:assert/strict"
import { test } from "node:test"
import { SALES_MANUAL, salesManualBlock } from "./sales-manual.ts"
import { instructions } from "../server/agent-inbox-instructions.ts"

test("STRUCTURE : chaque dossier a un identifiant unique, une situation, des étapes, des exemples et des interdits", () => {
  assert.ok(SALES_MANUAL.length >= 10 && SALES_MANUAL.length <= 25, `${SALES_MANUAL.length} dossiers`)
  const ids = SALES_MANUAL.map((f) => f.id)
  assert.equal(new Set(ids).size, ids.length, "identifiants uniques")
  for (const f of SALES_MANUAL) {
    assert.match(f.id, /^[a-z_]+$/, f.id)
    assert.ok(f.titre && f.quand, f.id)
    assert.ok(f.faire.length >= 1 && f.phrases.length >= 1 && f.jamais.length >= 1, f.id)
  }
})

test("LES SITUATIONS DEMANDÉES SONT COUVERTES : prix, trop cher, négociation, réfléchir, conclure, relance, méfiance, client difficile", () => {
  for (const id of ["prix_demande", "trop_cher", "negociation", "reflechir", "conclure", "bloque", "relance", "mefiance", "client_difficile", "decouverte", "commande", "retour_remboursement", "reclamation", "paiement_probleme", "parler_humain"])
    assert.ok(SALES_MANUAL.some((f) => f.id === id), id)
})

test("EXEMPLES SÛRS : aucun chiffre (l'Agent ne doit pas recopier un prix ou un délai), aucun faux témoignage, aucune fausse urgence, réponses courtes", () => {
  for (const f of SALES_MANUAL)
    for (const p of f.phrases) {
      assert.doesNotMatch(p, /\d/, `chiffre dans un exemple : ${f.id} — ${p}`)
      assert.doesNotMatch(p, /(d'autres|nos|beaucoup de|la plupart de(s| nos)) clients? (ont|disent|trouvent|sont)/i, `témoignage : ${p}`)
      assert.doesNotMatch(p, /plus que|derni[eè]res? places?|expire|jusqu'à (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)|aujourd'hui seulement/i, `fausse urgence : ${p}`)
      assert.ok(p.length <= 160, `exemple trop long pour WhatsApp : ${p}`)
    }
})

test("PRIORITÉ ET TAILLE : le manuel rappelle que les règles de base passent avant, interdit d'inventer, et reste de taille raisonnable", () => {
  const block = salesManualBlock()
  assert.match(block, /règles de base ci-dessus passent TOUJOURS avant/)
  assert.match(block, /JAMAIS par une invention/)
  assert.ok(block.length < 14_000, `${block.length} caractères`)
  assert.equal(block.match(/📁/g)?.length, SALES_MANUAL.length)
})

test("BRANCHEMENT : l'Agent qui répond aux clients reçoit tout le manuel (v1 : tous les dossiers)", () => {
  const text = instructions("Proodz", "WhatsApp", "Youssef", false)
  assert.ok(text.includes("=== MANUEL DU COMMERCIAL"))
  for (const f of SALES_MANUAL) assert.ok(text.includes(`📁 ${f.titre}`), f.id)
})
