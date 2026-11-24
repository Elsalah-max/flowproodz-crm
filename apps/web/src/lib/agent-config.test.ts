// Lancer : node --test src/lib/agent-config.test.ts   (depuis apps/web)
// Détection du dialecte (tunisien en lettres latines avec chiffres, ou lettres arabes) : décide du modèle le plus puissant.
import assert from "node:assert/strict"
import { test } from "node:test"
import { isDialectMessage } from "./agent-config.ts"

test("Tunisien en lettres latines : détecté", () => {
  for (const t of [
    "salam, 9addech el prix mta3 site web ?",
    "nheb na3mel page facebook lel restaurant mta3i",
    "3andi budget sghir, nheb prix a9al",
    "chnoua el far9 bin el gestion w el Meta Ads ?",
    "behi, nheb nebda, kifech el 5edma ?",
    "el prix ghali barcha, famma 7al a5or ?",
    "aslema, t7eb t3awenni ?",
  ]) assert.equal(isDialectMessage(t), true, t)
})

test("Arabe en lettres arabes : détecté", () => {
  assert.equal(isDialectMessage("مرحبا، كم سعر إيجار شقة؟"), true)
  assert.equal(isDialectMessage("شنو الخدمات اللي عندكم ؟"), true)
})

test("Français, anglais, prix et nombres : PAS pris pour du dialecte (le modèle rapide suffit)", () => {
  for (const t of [
    "Bonjour, je voudrais un devis pour un site vitrine",
    "Quel est le prix de la gestion des réseaux sociaux ?",
    "Mon budget est de 1800 TND par mois",
    "Je cherche un S+2 à La Soukra pour ma famille",
    "Hello, what are your opening hours?",
    "C'est trop cher pour moi",
    "Appelez-moi au 98 765 432 avant 18h30",
    "Livraison le 25/11/2026 à Sousse ?",
  ]) assert.equal(isDialectMessage(t), false, t)
})

test("Faux positifs connus et sans gravité : « b2b », « 3g »", () => {
  assert.equal(isDialectMessage("nous faisons du b2b"), true)
  assert.equal(isDialectMessage("une connexion 3g"), true)
})

test("« ok » / « merci » : silence si l'échange est clos, MAIS une vraie réponse à une question de l'Agent n'est jamais ignorée", async () => {
  const { shouldStaySilent } = await import("./agent-config.ts")
  // Échange clos (dernier message de l'Agent = une affirmation) : silence.
  assert.equal(shouldStaySilent("merci", "Avec plaisir, bonne journée."), true)
  assert.equal(shouldStaySilent("ok", "Le séjour est à 700 TND par personne."), true)
  assert.equal(shouldStaySilent("ok", null), true, "aucun message avant : rien à continuer")
  // L'Agent venait de poser une question : « ok » est une réponse.
  assert.equal(shouldStaySilent("ok", "Pour quelles dates souhaitez-vous voyager ?"), false)
  assert.equal(shouldStaySilent("👍", "Vous partez de Tunis ?"), false)
  assert.equal(shouldStaySilent("d'accord", "Souhaitez-vous que je prépare le devis ?"), false)
  // Un message qui n'est pas trivial n'est jamais ignoré.
  assert.equal(shouldStaySilent("Je veux partir en août", "Merci."), false)
})

test("Caractère nul glissé par le modèle (brut ou écrit \u0000 dans le JSON) : retiré, car PostgreSQL refuse tout texte qui en contient", async () => {
  const { stripNul } = await import("./agent-config.ts")
  assert.equal(stripNul("cl" + String.fromCharCode(0) + "é"), "clé")
  assert.equal(stripNul('{"reply":"cl\u0000é"}'), '{"reply":"clé"}')
  assert.equal(stripNul("texte normal"), "texte normal")
  assert.equal(JSON.parse(stripNul('{"reply":"un renseignement cl\u0000é"}')).reply, "un renseignement clé")
})
