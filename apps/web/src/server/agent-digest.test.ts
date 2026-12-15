// Lancer : node --test src/server/agent-digest.test.ts   (depuis apps/web)
// Mise en forme du rapport du matin (module pur). Le même rapport sur une vraie base est testé dans les essais d'intégration PGlite.
import assert from "node:assert/strict"
import { test } from "node:test"
import { formatAgentDigest } from "./agent-digest-core.ts"
import type { AgentDigestInput } from "./agent-digest-core.ts"

const EMPTY: AgentDigestInput = {
  orgName: "Entreprise Fictive",
  today: "2026-11-24",
  inboxEnabled: true,
  replyMode: "validation",
  sentByChannel: [],
  notesAdded: 0,
  actionsDone: { count: 0, items: [] },
  pendingReplies: { count: 0, items: [] },
  questions: { count: 0, items: [] },
  handoffs: { count: 0, items: [] },
  unmatched: 0,
  tasksToday: 0,
  overdue: 0,
}

test("Rien à signaler : le rapport part quand même, avec les trois parties", () => {
  const t = formatAgentDigest(EMPTY)
  assert.match(t, /Rapport du 24\/11 — Entreprise Fictive/)
  assert.match(t, /Fait par l'Agent/)
  assert.match(t, /Aucune réponse envoyée aux clients/)
  assert.match(t, /Rien ne t'attend/)
  assert.match(t, /État de l'Agent/)
  assert.match(t, /attend ta validation/)
})

test("Ce que l'Agent a fait : réponses par canal, notes, actions", () => {
  const t = formatAgentDigest({ ...EMPTY, sentByChannel: [{ channel: "WhatsApp", n: 3 }, { channel: "E-mail", n: 1 }], notesAdded: 2, actionsDone: { count: 1, items: ["Tâche créée : rappeler Sara"] } })
  assert.match(t, /4 réponses envoyées aux clients \(WhatsApp 3, E-mail 1\)/)
  assert.match(t, /2 notes ajoutées aux fiches/)
  assert.match(t, /1 action exécutée : Tâche créée : rappeler Sara/)
  assert.doesNotMatch(t, /Aucune réponse envoyée/)
})

test("Au singulier quand il n'y en a qu'une", () => {
  const t = formatAgentDigest({ ...EMPTY, sentByChannel: [{ channel: "WhatsApp", n: 1 }], notesAdded: 1 })
  assert.match(t, /1 réponse envoyée aux clients/)
  assert.match(t, /1 note ajoutée aux fiches/)
})

test("Ce qui attend le propriétaire : question avec la forme exacte REPONSE <identifiant> : …, brouillons, transmises, à rapprocher, tâches", () => {
  const t = formatAgentDigest({
    ...EMPTY,
    questions: { count: 1, items: [{ ref: "A3F9", text: "Karim demande -10 % sur 2 000 TND" }] },
    pendingReplies: { count: 2, items: ["WhatsApp — Sara", "E-mail — Karim"] },
    handoffs: { count: 1, items: ["WhatsApp — Nour"] },
    unmatched: 3,
    tasksToday: 2,
    overdue: 4,
  })
  assert.match(t, /Karim demande -10 % sur 2 000 TND/)
  assert.match(t, /REPONSE A3F9 : <ta réponse>/)
  assert.match(t, /2 réponses proposées à valider dans l'Inbox : WhatsApp — Sara, E-mail — Karim/)
  assert.match(t, /1 conversation transmise à reprendre : WhatsApp — Nour/)
  assert.match(t, /3 messages à rapprocher/)
  assert.match(t, /2 tâches aujourd'hui, 4 en retard/)
  assert.doesNotMatch(t, /Rien ne t'attend/)
})

test("État de l'Agent selon le mode : désactivé, manuel, validation, automatique", () => {
  assert.match(formatAgentDigest({ ...EMPTY, inboxEnabled: false }), /désactivé : il ne répond à aucun client/)
  assert.match(formatAgentDigest({ ...EMPTY, replyMode: "manual" }), /mode manuel : il ne répond à personne/)
  assert.match(formatAgentDigest({ ...EMPTY, replyMode: "validation" }), /attend ta validation/)
  assert.match(formatAgentDigest({ ...EMPTY, replyMode: "auto" }), /répond seul aux nouveaux messages/)
})

test("Longues listes : 4 éléments au plus puis « +N autres » ; textes longs coupés ; total sous la limite WhatsApp", () => {
  const many = Array.from({ length: 9 }, (_, i) => `Conversation numéro ${i + 1}`)
  const t = formatAgentDigest({
    ...EMPTY,
    handoffs: { count: 9, items: many },
    questions: { count: 9, items: Array.from({ length: 5 }, (_, i) => ({ ref: `R00${i}`, text: "x".repeat(400) })) },
  })
  assert.match(t, /\(\+5 autres\)/)
  assert.doesNotMatch(t, /Conversation numéro 5/)
  assert.match(t, /… et 5 autre\(s\) question\(s\) en attente/)
  assert.ok(!t.includes("x".repeat(200)), "un texte très long est coupé")
  assert.ok(t.length <= 3500)
  assert.ok(formatAgentDigest({ ...EMPTY, orgName: "N".repeat(5000), handoffs: { count: 1, items: ["a".repeat(5000)] } }).length <= 3500)
})

test("Aucun nom de personne ou d'entreprise écrit en dur : le nom vient des données", () => {
  const a = formatAgentDigest({ ...EMPTY, orgName: "Société A" })
  const b = formatAgentDigest({ ...EMPTY, orgName: "Société B" })
  assert.match(a, /Société A/)
  assert.doesNotMatch(a, /Société B/)
  assert.match(b, /Société B/)
  for (const forbidden of ["Youssef", "Amira", "Mohamed", "Nour", "Sara"]) assert.ok(!a.includes(forbidden) && !b.includes(forbidden), forbidden)
})

test("Briefing PDG complet (business, pub, visiteurs site, prospects chauds)", () => {
  const t = formatAgentDigest({
    ...EMPTY,
    business: {
      currency: "TND",
      newLeads24h: 5,
      quotesSent24h: 2,
      quotesAccepted24h: 1,
      dealsWon24h: 1,
      cashedMonth: 4200,
      overdueInvoicesCount: 2,
      overdueInvoicesTotal: 1500,
      hotProspects: ["Karim Ben Ali (chaud)", "Leila Trabelsi (tiède)"],
      siteUsers7d: 340,
      adsSummary7d: "Meta 120 USD → 14 prospects CRM",
    },
  })
  assert.match(t, /💰 Business & Cash/)
  assert.match(t, /Nouveaux prospects \(24 h\) : 5/)
  assert.match(t, /2 envoyés, 1 accepté · Deals gagnés : 1/)
  assert.match(t, /Encaissé ce mois : 4 200 TND/)
  assert.match(t, /2 factures en retard \(1 500 TND\)/)
  assert.match(t, /340 visiteurs actifs/)
  assert.match(t, /Meta 120 USD → 14 prospects CRM/)
  assert.match(t, /Karim Ben Ali \(chaud\)/)
  assert.match(t, /🎯 Ordres du jour \(priorités commerciales\)/)
  assert.match(t, /1\. Closer en priorité : appelle ou envoie un devis aujourd'hui à Karim Ben Ali/)
  assert.match(t, /2\. Sécuriser le cash : relance les 2 factures en retard \(1 500 TND\)/)
  assert.match(t, /Réponds ici « qui relancer »/)
})
