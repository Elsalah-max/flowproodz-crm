// Lancer : node --test src/server/contact-brief.test.ts   (depuis apps/web)
// Dossier commercial vivant : validation des mises à jour du modèle, promesses jamais oubliées, dates posées par le logiciel, mise en forme.
import assert from "node:assert/strict"
import { test } from "node:test"
import { applyBriefUpdate, applyOwnerEdit, briefFromRow, conversationContextBlock, emptyBrief, extractAmountFacts, formatBrief, isEmptyBrief, isRepeatQuestion, leadTemperature, mergeCodeFacts, sameText } from "./contact-brief-core.ts"

const NOW = new Date("2026-11-24T10:00:00Z")
const LATER = new Date("2026-11-26T10:00:00Z")

test("Première mise à jour : le dossier se remplit, les dates des promesses sont posées par le logiciel", () => {
  const b = applyBriefUpdate(emptyBrief(), { wants: "Voyage en Turquie", known: [{ text: "Turquie en juillet", source: "client" }, { text: "4 personnes", source: "client" }], promises: [{ text: "Revenir avec la remise de groupe", done: false }], pending: ["Accord du responsable pour -20 %"], next_action: "Attendre la réponse du responsable" }, NOW)
  assert.equal(b.wants, "Voyage en Turquie")
  assert.deepEqual(b.known, [{ text: "Turquie en juillet", source: "client" }, { text: "4 personnes", source: "client" }])
  assert.equal(b.promises.length, 1)
  assert.equal(b.promises[0].since, NOW.toISOString())
  assert.deepEqual(b.pending, ["Accord du responsable pour -20 %"])
  assert.equal(b.nextAction, "Attendre la réponse du responsable")
  assert.equal(isEmptyBrief(b), false)
})

test("Une réponse invalide ou vide du modèle n'efface JAMAIS le dossier", () => {
  const prev = applyBriefUpdate(emptyBrief(), { wants: "Site vitrine", known: [{ text: "Boutique de chaussures", source: "client" }], promises: [{ text: "Envoyer le devis", done: false }], pending: [], next_action: "Envoyer le devis" }, NOW)
  for (const bad of [null, undefined, "n'importe quoi", 42, [], {}]) assert.deepEqual(applyBriefUpdate(prev, bad, LATER).promises, prev.promises)
  const empty = applyBriefUpdate(prev, { wants: "", known: [], promises: [], pending: [], next_action: "" }, LATER)
  assert.equal(empty.wants, "Site vitrine", "wants vide : on garde l'ancien")
  assert.deepEqual(empty.known, [{ text: "Boutique de chaussures", source: "client" }], "known vide : on garde l'ancien")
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
  const a = applyBriefUpdate(emptyBrief(), { pending: ["Accord du responsable"], known: Array.from({ length: 30 }, (_, i) => ({ text: `Fait ${i} <b>x</b>\nligne`, source: "client" })) }, NOW)
  assert.equal(a.pending.length, 1)
  assert.equal(a.known.length, 12)
  assert.doesNotMatch(a.known.map((k) => k.text).join(" "), /[<>\n]/)
  const b = applyBriefUpdate(a, { pending: [] }, LATER)
  assert.deepEqual(b.pending, [])
})

test("Qualité commerciale : source de chaque fait proposée par le modèle, jamais 'client' par défaut si invalide ou absente", () => {
  const a = applyBriefUpdate(emptyBrief(), { known: [{ text: "Budget 800 TND", source: "client" }, { text: "Déjà client chez nous", source: "crm" }, { text: "Semble pressé", source: "deduit" }] }, NOW)
  assert.deepEqual(a.known, [{ text: "Budget 800 TND", source: "client" }, { text: "Déjà client chez nous", source: "crm" }, { text: "Semble pressé", source: "deduit" }])
  // Source absente, ou valeur inventée ("proprietaire" n'est jamais une source que LE MODÈLE peut déclarer) : jamais affirmée "client", toujours "deduit".
  const b = applyBriefUpdate(emptyBrief(), { known: [{ text: "Sans source" }, { text: "Source bidon", source: "n'importe quoi" }, { text: "Usurpe le propriétaire", source: "proprietaire" }] }, NOW)
  assert.deepEqual(b.known.map((k) => k.source), ["deduit", "deduit", "deduit"])
  // Une entrée sans texte, ou qui n'est pas un objet : ignorée, jamais de plantage.
  const c = applyBriefUpdate(emptyBrief(), { known: ["juste une chaîne", null, 42, { source: "client" }, { text: "" }] }, NOW)
  assert.deepEqual(c.known, [])
})

test("Correction du propriétaire sur « ce qu'elle a déjà dit » : toujours marquée « proprietaire », jamais affirmée venir du client", () => {
  const prev = applyBriefUpdate(emptyBrief(), { known: [{ text: "Ancien fait", source: "client" }] }, NOW)
  const e = applyOwnerEdit(prev, { known: ["Nouveau fait ajouté à la main", "Nouveau fait ajouté à la main"] }, LATER)
  assert.deepEqual(e.known, [{ text: "Nouveau fait ajouté à la main", source: "proprietaire" }], "remplace l'ancien ; doublon ignoré")
})

test("Données abîmées en base : lecture sûre", () => {
  const b = briefFromRow({ wants: 12, known: "pas un tableau", promises: [{ text: "ok", since: "pas une date", done: false }, { text: "bon", since: "2026-11-24T10:00:00Z", done: true }], pending: [null, "x"], next_action: null })
  assert.equal(b.wants, "12")
  assert.deepEqual(b.known, [])
  assert.equal(b.promises.length, 1)
  assert.deepEqual(b.pending, ["x"])
  assert.deepEqual(briefFromRow(null), emptyBrief())
})

test("Dossier écrit en base AVANT cette fonctionnalité (simples chaînes) : lu sans planter, provenance honnêtement 'deduit' (pas affirmée 'client')", () => {
  const b = briefFromRow({ known: ["Ancien fait écrit avant la fonctionnalité", "Autre ancien fait"] })
  assert.deepEqual(b.known, [{ text: "Ancien fait écrit avant la fonctionnalité", source: "deduit" }, { text: "Autre ancien fait", source: "deduit" }])
  // Le nouveau format (objets) est bien sûr lu normalement, y compris une source invalide ramenée à "deduit".
  const c = briefFromRow({ known: [{ text: "Fait récent", source: "crm" }, { text: "Fait louche", source: "n'importe quoi" }] })
  assert.deepEqual(c.known, [{ text: "Fait récent", source: "crm" }, { text: "Fait louche", source: "deduit" }])
})

test("Mise en forme pour l'Agent : promesse en cours avec sa date et son ancienneté, rien du tout si le dossier est vide", () => {
  assert.equal(formatBrief(emptyBrief(), NOW), "")
  const b = applyBriefUpdate(emptyBrief(), { wants: "Voyage en Turquie", known: [{ text: "Turquie en juillet", source: "client" }], promises: [{ text: "Revenir avec la remise", done: false }], pending: ["Accord du responsable"], next_action: "Relancer le responsable" }, NOW)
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
  const prev = applyBriefUpdate(emptyBrief(), { wants: "Voyage", known: [{ text: "A", source: "client" }, { text: "B", source: "crm" }], promises: [{ text: "Envoyer le devis", done: false }, { text: "Rappeler lundi", done: false }], pending: ["X"], next_action: "Y" }, NOW)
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

test("BANT : budget, délai et décideur sont retenus ; une valeur vide ne remplace jamais une valeur déjà connue", () => {
  const a = applyBriefUpdate(emptyBrief(), { budget: "environ 500 TND", timeline: "avant fin décembre", decision_maker: "oui" }, NOW)
  assert.equal(a.budget, "environ 500 TND")
  assert.equal(a.timeline, "avant fin décembre")
  assert.equal(a.decisionMaker, "oui")
  assert.equal(isEmptyBrief(a), false)
  const b = applyBriefUpdate(a, { budget: "", timeline: "", decision_maker: "" }, LATER)
  assert.equal(b.budget, "environ 500 TND", "vide : on garde l'ancien")
  assert.equal(b.timeline, "avant fin décembre")
  assert.equal(b.decisionMaker, "oui", "une chaîne vide ne remplace jamais oui/non")
  // decision_maker : seules les valeurs oui/non sont acceptées, jamais une phrase inventée.
  const c = applyBriefUpdate(emptyBrief(), { decision_maker: "peut-être" }, NOW)
  assert.equal(c.decisionMaker, "", "valeur hors oui/non : ignorée")
  assert.match(formatBrief(a, LATER), /Budget évoqué : environ 500 TND/)
  assert.match(formatBrief(a, LATER), /Délai souhaité : avant fin décembre/)
  assert.match(formatBrief(a, LATER), /C'est lui\/elle qui décide\./)
  const d = applyBriefUpdate(emptyBrief(), { decision_maker: "non" }, NOW)
  assert.match(formatBrief(d, LATER), /doit en référer à quelqu'un d'autre/)
})

test("BANT : lu en base de façon sûre même abîmé ; correction du propriétaire remplace budget/délai/décideur", () => {
  const r = briefFromRow({ budget: 42, timeline: null, decision_maker: "PEUT-ETRE" })
  assert.equal(r.budget, "42")
  assert.equal(r.timeline, "")
  assert.equal(r.decisionMaker, "", "valeur invalide en base : ignorée, jamais affichée telle quelle")
  const prev = applyBriefUpdate(emptyBrief(), { budget: "500 TND", decision_maker: "non" }, NOW)
  const e = applyOwnerEdit(prev, { budget: "1000 TND", decisionMaker: "oui" }, LATER)
  assert.equal(e.budget, "1000 TND")
  assert.equal(e.decisionMaker, "oui")
  const kept = applyOwnerEdit(prev, {}, LATER)
  assert.equal(kept.budget, "500 TND", "champ non envoyé par le propriétaire : inchangé")
})

test("Température du prospect : calculée par le logiciel (signaux BANT + étape + fraîcheur), jamais par le modèle", () => {
  assert.equal(leadTemperature({ budget: "", timeline: "", decisionMaker: "", dealStage: null, daysSinceLastContact: null }), "froid", "rien du tout")
  assert.equal(leadTemperature({ budget: "500 TND", timeline: "", decisionMaker: "", dealStage: null, daysSinceLastContact: null }), "tiede", "un seul signal")
  assert.equal(leadTemperature({ budget: "", timeline: "", decisionMaker: "", dealStage: "Qualification", daysSinceLastContact: null }), "tiede", "étape avancée seule")
  assert.equal(leadTemperature({ budget: "500 TND", timeline: "juillet", decisionMaker: "oui", dealStage: "Proposition", daysSinceLastContact: 2 }), "chaud", "2+ signaux et étape avancée")
  assert.equal(leadTemperature({ budget: "500 TND", timeline: "juillet", decisionMaker: "oui", dealStage: "Prospect", daysSinceLastContact: 2 }), "tiede", "signaux forts mais étape pas encore avancée")
  assert.equal(leadTemperature({ budget: "500 TND", timeline: "juillet", decisionMaker: "oui", dealStage: "Proposition", daysSinceLastContact: 40 }), "tiede", "silence > 30 jours : refroidit d'un cran")
  assert.equal(leadTemperature({ budget: "500 TND", timeline: "", decisionMaker: "", dealStage: null, daysSinceLastContact: 45 }), "froid", "déjà tiède + silence : froid")
  assert.equal(leadTemperature({ budget: "500 TND", timeline: "juillet", decisionMaker: "non", dealStage: "Négociation", daysSinceLastContact: 1 }), "chaud", "decision_maker=non n'empêche pas le chaud si 2 autres signaux")
})

test("Mémoire calculée par le logiciel : question répétée détectée (identique ou à une faute près), pas une nouvelle demande", () => {
  assert.equal(isRepeatQuestion("salam, 9addech el prix mta3 site web ?", ["bonjour", "salam, 9addech el prix mta3 site web ?"]), true)
  assert.equal(isRepeatQuestion("9adech el prix mta3 site web ?", ["salam, 9addech el prix mta3 site web ?"]), true)
  assert.equal(isRepeatQuestion("Bonjour, je voudrais un devis", ["merci", "hello"]), false)
  assert.equal(isRepeatQuestion("ok", ["ok"]), false, "message trop court : jamais assimilé à une répétition")
  assert.equal(isRepeatQuestion("9addech el prix ?", []), false)
})

test("Faits de conversation : répétition + retour le lendemain signalés au modèle ; rien à signaler = bloc vide", () => {
  const hier = new Date("2026-11-23T10:00:00Z")
  const bloc = conversationContextBlock({ lastCustomerText: "salam, 9addech el prix mta3 site web ?", previousCustomerTexts: ["salam, 9addech el prix mta3 site web ?"], lastExchangeAt: hier, now: NOW })
  assert.match(bloc, /<faits_conversation>/)
  assert.match(bloc, /repose la même question/)
  assert.match(bloc, /Ne lui redemande pas ce qu'il a déjà dit/)
  assert.match(bloc, /Retour après silence/)
  assert.equal(conversationContextBlock({ lastCustomerText: "bonjour, je cherche un site", previousCustomerTexts: [], lastExchangeAt: null, now: NOW }), "")
  assert.equal(conversationContextBlock({ lastCustomerText: "merci", previousCustomerTexts: ["bonjour"], lastExchangeAt: new Date("2026-11-24T09:00:00Z"), now: NOW }), "")
})

test("Montants cités par le client : extraits par le code (sans modèle) et ajoutés au dossier en source « client »", () => {
  assert.deepEqual(extractAmountFacts("mon budget est 1800 TND par mois"), ["Montant cité par le client : 1800 TND"])
  assert.deepEqual(extractAmountFacts("budget 1 800 dt, et 500 € pour les pubs"), ["Montant cité par le client : 1800 TND", "Montant cité par le client : 500 €"])
  assert.deepEqual(extractAmountFacts("je cherche un S+2 à La Soukra"), [])
  const b = mergeCodeFacts(emptyBrief(), extractAmountFacts("budget 1800 TND"))
  assert.deepEqual(b.known, [{ text: "Montant cité par le client : 1800 TND", source: "client" }])
  const b2 = mergeCodeFacts(b, extractAmountFacts("budget 1800 TND"))
  assert.equal(b2.known.length, 1, "dédoublonné : le même montant n'est pas ajouté deux fois")
})
