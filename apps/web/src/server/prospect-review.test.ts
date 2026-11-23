// Lancer : node --test src/server/prospect-review.test.ts   (depuis apps/web)
// Analyse des prospects (module pur) : niveaux, ordre, exclusion des prospects déjà travaillés, jamais « les premiers de la liste ».
import assert from "node:assert/strict"
import { test } from "node:test"
import { assess, selectProspects } from "./prospect-review-core.ts"
import type { ProspectFacts } from "./prospect-review-core.ts"

const NOW = new Date("2026-11-24T08:00:00Z")
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000)

let n = 0
/** Prospect fictif : par défaut jamais contacté, ajouté il y a 10 jours. */
const P = (name: string, over: Partial<ProspectFacts> = {}): ProspectFacts => ({
  id: `p${++n}`,
  name,
  phone: "+21650000000",
  email: null,
  source: null,
  createdAt: ago(10),
  notes: 0,
  docs: 0,
  campaigns: 0,
  messagesOut: 0,
  messagesIn: 0,
  lastOutAt: null,
  lastInAt: null,
  callsDone: 0,
  lastCallAt: null,
  openTasks: 0,
  overdueTasks: 0,
  openDealStage: null,
  quotesSent: 0,
  ...over,
})
const names = (xs: { facts: ProspectFacts }[]) => xs.map((x) => x.facts.name)

test("Niveaux : jamais contacté, chaud (a écrit), chaud (devis / négociation), tiède, froid", () => {
  assert.equal(assess(P("A"), NOW).level, "jamais")
  assert.equal(assess(P("B", { messagesIn: 2, lastInAt: ago(3), messagesOut: 1, lastOutAt: ago(5) }), NOW).level, "chaud")
  assert.equal(assess(P("C", { messagesOut: 1, lastOutAt: ago(20), openDealStage: "Négociation" }), NOW).level, "chaud")
  assert.equal(assess(P("D", { callsDone: 1, lastCallAt: ago(20), quotesSent: 1 }), NOW).level, "chaud")
  assert.equal(assess(P("E", { callsDone: 1, lastCallAt: ago(10), messagesIn: 1, lastInAt: ago(30) }), NOW).level, "tiede")
  assert.equal(assess(P("F", { callsDone: 2, messagesOut: 1, lastOutAt: ago(6), lastCallAt: ago(9) }), NOW).level, "froid", "3 tentatives sans aucune réponse")
  assert.equal(assess(P("G", { callsDone: 1, lastCallAt: ago(60), messagesIn: 1, lastInAt: ago(70) }), NOW).level, "froid", "silence de plus de 45 jours")
})

test("Un prospect qui a écrit et attend une réponse de notre part passe en premier, avec la raison", () => {
  const a = assess(P("Sara", { messagesIn: 1, lastInAt: ago(2) }), NOW)
  assert.equal(a.level, "chaud")
  assert.equal(a.waitingForUs, true)
  assert.match(a.signals.join(" | "), /a écrit il y a 2 jours et n'a pas eu de réponse/)
})

test("Déjà appelé hier sans réponse : jamais proposé (le défaut que tu as vu)", () => {
  const called = P("Karim", { callsDone: 1, lastCallAt: ago(1) })
  const wrote = P("Nour", { messagesOut: 1, lastOutAt: ago(0), createdAt: ago(1) })
  const fresh = P("Amine", { createdAt: ago(30) })
  const sel = selectProspects([called, wrote, fresh], { count: 3, now: NOW })
  assert.deepEqual(names(sel.picks), ["Amine"])
  assert.equal(sel.skippedRecent, 2)
})

test("S'il a répondu APRÈS notre appel, il n'est plus « déjà travaillé » : il repasse en chaud", () => {
  const p = P("Rania", { callsDone: 1, lastCallAt: ago(1), messagesIn: 1, lastInAt: ago(0) })
  const a = assess(p, NOW)
  assert.equal(a.recentlyWorked, false)
  assert.equal(a.level, "chaud")
  assert.deepEqual(names(selectProspects([p], { now: NOW }).picks), ["Rania"])
})

test("Ordre « tous » : chauds (attend notre réponse d'abord), puis jamais contactés (fiche renseignée d'abord), puis tièdes, puis froids", () => {
  const all = [
    P("froid", { callsDone: 3, lastCallAt: ago(8) }),
    P("tiede", { callsDone: 1, lastCallAt: ago(12), messagesIn: 1, lastInAt: ago(25) }),
    P("jamais-vide", { createdAt: ago(2) }),
    P("jamais-renseigne", { createdAt: ago(40), notes: 2, docs: 1 }),
    P("chaud-devis", { quotesSent: 1, callsDone: 1, lastCallAt: ago(20) }),
    P("chaud-attend", { messagesIn: 1, lastInAt: ago(4) }),
  ]
  const sel = selectProspects(all, { count: 5, now: NOW })
  assert.deepEqual(names(sel.picks), ["chaud-attend", "chaud-devis", "jamais-renseigne", "jamais-vide", "tiede"])
  assert.deepEqual(names(sel.others), ["froid"])
  assert.deepEqual(sel.counts, { chaud: 2, tiede: 1, froid: 1, jamais: 2 })
  assert.equal(sel.total, 6)
})

test("Focus : chauds / tièdes / froids / jamais contactés ne renvoient que ce niveau", () => {
  const all = [P("c1", { messagesIn: 1, lastInAt: ago(1) }), P("j1"), P("f1", { callsDone: 3, lastCallAt: ago(10) }), P("t1", { callsDone: 1, lastCallAt: ago(10), messagesIn: 1, lastInAt: ago(30) })]
  assert.deepEqual(names(selectProspects(all, { focus: "chauds", now: NOW }).picks), ["c1"])
  assert.deepEqual(names(selectProspects(all, { focus: "tiedes", now: NOW }).picks), ["t1"])
  assert.deepEqual(names(selectProspects(all, { focus: "froids", now: NOW }).picks), ["f1"])
  assert.deepEqual(names(selectProspects(all, { focus: "jamais_contactes", now: NOW }).picks), ["j1"])
})

test("Le résultat ne dépend pas de l'ordre de la liste : jamais « les premiers » ni « les derniers »", () => {
  const all = Array.from({ length: 40 }, (_, i) =>
    P(`p${i}`, i % 5 === 0 ? { messagesIn: 1, lastInAt: ago(i % 13) } : i % 5 === 1 ? { callsDone: 3, lastCallAt: ago(5 + i) } : i % 5 === 2 ? { notes: i % 4, createdAt: ago(i) } : { callsDone: 1, lastCallAt: ago(8 + i), messagesIn: 1, lastInAt: ago(20 + i) }),
  )
  const a = names(selectProspects(all, { count: 5, now: NOW }).picks)
  const b = names(selectProspects([...all].reverse(), { count: 5, now: NOW }).picks)
  const c = names(selectProspects([...all].sort((x, y) => (x.name > y.name ? 1 : -1)), { count: 5, now: NOW }).picks)
  assert.deepEqual(a, b)
  assert.deepEqual(a, c)
  assert.ok(!a.includes("p0") || assess(all[0]!, NOW).level === "chaud", "un prospect n'est pas pris parce qu'il est premier de la liste")
})

test("Nombre demandé : entre 1 et 5, 3 par défaut ; liste vide ; focus sans résultat", () => {
  const all = Array.from({ length: 12 }, (_, i) => P(`j${i}`, { createdAt: ago(i + 1) }))
  assert.equal(selectProspects(all, { now: NOW }).picks.length, 3)
  assert.equal(selectProspects(all, { count: 0, now: NOW }).picks.length, 1)
  assert.equal(selectProspects(all, { count: 99, now: NOW }).picks.length, 5)
  assert.equal(selectProspects(all, { count: 2.6, now: NOW }).picks.length, 3)
  const none = selectProspects([], { now: NOW })
  assert.deepEqual([none.picks.length, none.total], [0, 0])
  assert.equal(selectProspects(all, { focus: "chauds", now: NOW }).picks.length, 0)
})

test("Jamais contacté : le plus récent dans le CRM d'abord (un nouveau prospect se contacte vite)", () => {
  const all = [P("vieux", { createdAt: ago(60) }), P("recent", { createdAt: ago(1) }), P("moyen", { createdAt: ago(20) })]
  assert.deepEqual(names(selectProspects(all, { count: 3, now: NOW }).picks), ["recent", "moyen", "vieux"])
})

test("Tiède : le plus en retard de relance d'abord", () => {
  const all = [P("recent", { callsDone: 1, lastCallAt: ago(5), messagesIn: 1, lastInAt: ago(30) }), P("ancien", { callsDone: 1, lastCallAt: ago(25), messagesIn: 1, lastInAt: ago(38) })]
  assert.deepEqual(names(selectProspects(all, { focus: "tiedes", count: 2, now: NOW }).picks), ["ancien", "recent"])
})

test("Les faits cités sont exacts : tentatives, silence, étape, devis, tâches en retard", () => {
  const a = assess(P("X", { callsDone: 2, messagesOut: 1, lastOutAt: ago(6), lastCallAt: ago(9), overdueTasks: 2, openDealStage: "Qualification" }), NOW)
  const text = a.signals.join(" | ")
  assert.match(text, /3 tentatives sans aucune réponse/)
  assert.match(text, /déjà : 2 appels, 1 message envoyé/)
  assert.match(text, /2 tâches en retard/)
  assert.match(text, /opportunité ouverte \(Qualification\)/)
  const q = assess(P("Y", { quotesSent: 2, callsDone: 1, lastCallAt: ago(30) }), NOW)
  assert.match(q.signals.join(" | "), /2 devis envoyés, en attente/)
})
