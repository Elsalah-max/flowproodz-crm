// Lancer : node --test src/server/contact-brief.test.ts   (depuis apps/web)
// Dossier commercial vivant : validation des mises à jour du modèle, promesses jamais oubliées, dates posées par le logiciel, mise en forme.
import assert from "node:assert/strict"
import { test } from "node:test"
import { applyBriefUpdate, applyOwnerEdit, briefFromRow, emptyBrief, formatBrief, isEmptyBrief, sameText } from "./contact-brief-core.ts"

const NOW = new Date("2026-11-24T10:00:00Z")
const LATER = new Date("2026-11-26T10:00:00Z")

test("Première mise à jour : le dossier se remplit, les dates des promesses sont posées par le logiciel", () => {
  const b = applyBriefUpdate(emptyBrief(), { wants: "Voyage en Turquie", known: ["Turquie en juillet", "4 personnes"], promises: [{ text: "Revenir avec la remise de groupe", done: false }], pending: ["Accord du responsable pour -20 %"], next_action: "Attendre la réponse du responsable" }, NOW)
  assert.equal(b.wants, "Voyage en Turquie")
  assert.deepEqual(b.known, ["Turquie en juillet", "4 personnes"])
  assert.equal(b.promises.length, 1)
  assert.equal(b.promises[0].since, NOW.toISOString())
  assert.deepEqual(b.pending, ["Accord du responsable pour -20 %"])
  assert.equal(b.nextAction, "Attendre la réponse du responsable")
  assert.equal(isEmptyBrief(b), false)
})

test("Une réponse invalide ou vide du modèle n'efface JAMAIS le dossier", () => {
  const prev = applyBriefUpdate(emptyBrief(), { wants: "Site vitrine", known: ["Boutique de chaussures"], promises: [{ text: "Envoyer le devis", done: false }], pending: [], next_action: "Envoyer le devis" }, NOW)
  for (const bad of [null, undefined, "n'importe quoi", 42, [], {}]) assert.deepEqual(applyBriefUpdate(prev, bad, LATER).promises, prev.promises)
  const empty = applyBriefUpdate(prev, { wants: "", known: [], promises: [], pending: [], next_action: "" }, LATER)
  assert.equal(empty.wants, "Site vitrine", "wants vide : on garde l'ancien")
  assert.deepEqual(empty.known, ["Boutique de chaussures"], "known vide : on garde l'ancien")
  assert.equal(empty.promises.length, 1, "une promesse non reprise n'est pas oubliée")
  assert.equal(empty.promises[0].done, false)
  assert.equal(empty.nextAction, "", "next_action vide = rien à faire : accepté")
})

test("Promesse reprise avec une autre formulation : même promesse, date d'origine conservée ; tenue seulement si done = true", () => {
  const prev = applyBriefUpdate(emptyBrief(), { promises: [{ text: "Revenir avec la remise de groupe", done: false }] }, NOW)
  const same = applyBriefUpdate(prev, { promises: [{ text: "revenir vers vous avec la remise pour le groupe", done: false }] }, LATER)
  assert.equal(same.promises.length, 1)
  assert.equal(same.promises[0].since, NOW.toISOString(), "date d'origine")
  assert.equal(same.promises[0].done, false)
  const done = applyBriefUpdate(same, { promises: [{ text: "Revenir avec la remise de groupe", done: true }] }, LATER)
  assert.equal(done.promises[0].done, true)
  // Une promesse tenue ne se rouvre pas par erreur.
  const again = applyBriefUpdate(done, { promises: [{ text: "Revenir avec la remise de groupe", done: false }] }, LATER)
  assert.equal(again.promises[0].done, true)
})

test("Les promesses déjà tenues ne s'accumulent pas (3 au plus), celles en cours restent toutes", () => {
  let b = emptyBrief()
  for (let i = 1; i <= 6; i++) b = applyBriefUpdate(b, { promises: [...b.promises.map((p) => ({ text: p.text, done: true })), { text: `Promesse numéro ${i} unique${"x".repeat(i)}`, done: false }] }, NOW)
  assert.ok(b.promises.filter((p) => p.done).length <= 3)
  assert.ok(b.promises.some((p) => !p.done))
})

test("Ce qui attend une validation disparaît quand le modèle ne le liste plus ; les faits sont bornés et nettoyés", () => {
  const a = applyBriefUpdate(emptyBrief(), { pending: ["Accord du responsable"], known: Array.from({ length: 30 }, (_, i) => `Fait ${i} <b>x</b>\nligne`) }, NOW)
  assert.equal(a.pending.length, 1)
  assert.equal(a.known.length, 12)
  assert.doesNotMatch(a.known.join(" "), /[<>\n]/)
  const b = applyBriefUpdate(a, { pending: [] }, LATER)
  assert.deepEqual(b.pending, [])
})

test("Données abîmées en base : lecture sûre", () => {
  const b = briefFromRow({ wants: 12, known: "pas un tableau", promises: [{ text: "ok", since: "pas une date", done: false }, { text: "bon", since: "2026-11-24T10:00:00Z", done: true }], pending: [null, "x"], next_action: null })
  assert.equal(b.wants, "12")
  assert.deepEqual(b.known, [])
  assert.equal(b.promises.length, 1)
  assert.deepEqual(b.pending, ["x"])
  assert.deepEqual(briefFromRow(null), emptyBrief())
})

test("Mise en forme pour l'Agent : promesse en cours avec sa date et son ancienneté, rien du tout si le dossier est vide", () => {
  assert.equal(formatBrief(emptyBrief(), NOW), "")
  const b = applyBriefUpdate(emptyBrief(), { wants: "Voyage en Turquie", known: ["Turquie en juillet"], promises: [{ text: "Revenir avec la remise", done: false }], pending: ["Accord du responsable"], next_action: "Relancer le responsable" }, NOW)
  const t = formatBrief(b, LATER, NOW)
  assert.match(t, /^<dossier_commercial>/)
  assert.match(t, /Ce qu'il cherche : Voyage en Turquie/)
  assert.match(t, /Promesses faites et PAS ENCORE TENUES :/)
  assert.match(t, /« Revenir avec la remise » \(promis le 24\/11\/2026, il y a 2 jours\)/)
  assert.match(t, /En attente d'une validation : Accord du responsable/)
  assert.match(t, /Prochaine action utile : Relancer le responsable/)
  assert.match(t, /Dossier mis à jour il y a 2 jours/)
})

test("Comparaison de formulations", () => {
  assert.ok(sameText("Envoyer le devis", "envoyer le devis demain"))
  assert.ok(!sameText("Envoyer le devis", "Rappeler le client"))
})

test("Correction du propriétaire : remplace le dossier (peut vider, supprimer une promesse), garde les dates d'origine, marque « corrigé »", () => {
  const prev = applyBriefUpdate(emptyBrief(), { wants: "Voyage", known: ["A", "B"], promises: [{ text: "Envoyer le devis", done: false }, { text: "Rappeler lundi", done: false }], pending: ["X"], next_action: "Y" }, NOW)
  const e = applyOwnerEdit(prev, { known: [], pending: [], promises: [{ text: "Envoyer le devis", done: true }], nextAction: "Appeler demain" }, LATER)
  assert.deepEqual(e.known, [])
  assert.deepEqual(e.pending, [])
  assert.equal(e.promises.length, 1, "« Rappeler lundi » supprimée par le propriétaire")
  assert.equal(e.promises[0].done, true)
  assert.equal(e.promises[0].since, NOW.toISOString())
  assert.equal(e.nextAction, "Appeler demain")
  assert.equal(e.wants, "Voyage", "champ non envoyé : inchangé")
  assert.equal(e.editedByOwner, true)
  assert.match(formatBrief(e, LATER), /corrigé par le propriétaire/)
})
