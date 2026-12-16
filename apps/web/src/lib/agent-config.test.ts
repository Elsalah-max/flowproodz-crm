// Lancer : node --test src/lib/agent-config.test.ts   (depuis apps/web)
// Détection du dialecte (tunisien en lettres latines avec chiffres, ou lettres arabes) : décide du modèle le plus puissant.
import assert from "node:assert/strict"
import { test } from "node:test"
import { detectLanguage, isDialectMessage, resolveConversationLanguage } from "./agent-config.ts"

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

test("Détection de langue : français, anglais, arabe standard", () => {
  assert.deepEqual({ l: detectLanguage("Bonjour, je voudrais un devis pour un site vitrine").language, c: detectLanguage("Bonjour, je voudrais un devis pour un site vitrine").confident }, { l: "fr", c: true })
  assert.equal(detectLanguage("Hello, what are your opening hours?").language, "en")
  assert.equal(detectLanguage("I am looking for a car to rent next week. How much is it?").language, "en")
  assert.equal(detectLanguage("C'est trop cher pour moi, vous pouvez faire un geste ?").language, "fr")
  assert.equal(detectLanguage("مرحبا، كم سعر إيجار شقة؟").language, "ar")
})

test("Détection de langue : tunisien en lettres latines (arabizi) et en lettres arabes", () => {
  for (const t of [
    "salam, 9addech el prix mta3 site web ?",
    "nheb na3mel page facebook lel restaurant mta3i",
    "3andi budget sghir, nheb prix a9al",
    "behi, nheb nebda, kifech el 5edma ?",
    "aslema, t7eb t3awenni ?",
    "3amal 7aja ma3ak ?",
  ]) assert.equal(detectLanguage(t).language, "tn-latn", t)
  assert.equal(detectLanguage("شنو الخدمات اللي عندكم ؟").language, "tn-arab")
  assert.equal(detectLanguage("عسلامة، قداش السوم متاع الكرهبة ؟").language, "tn-arab")
  // Message mixte : la partie tunisienne (la vraie question) l'emporte.
  assert.equal(detectLanguage("Salut, comment ça va ? 3amal 7aja ma3ak ?").language, "tn-latn")
})

test("Détection de langue : message ambigu = indéterminé, jamais deviné", () => {
  for (const t of ["ok", "merci", "thanks", "prix ?", "1800 TND", "👍", "La Soukra ?"]) {
    const d = detectLanguage(t)
    assert.equal(d.language, "und", t)
    assert.equal(d.confident, false, t)
  }
})

test("Langue de la conversation : repli sur le message précédent, bascule seulement si le nouveau message est clair", () => {
  // « ok » après une conversation anglaise reste anglais (pas de français par défaut).
  const en = resolveConversationLanguage("ok", ["Hello, what are your opening hours?"])
  assert.equal(en.language, "en")
  assert.equal(en.source, "history")
  assert.equal(resolveConversationLanguage("merci", ["Bonjour, je voudrais un devis"]).language, "fr")
  assert.equal(resolveConversationLanguage("شكرا", ["مرحبا، كم سعر إيجار شقة؟"]).language, "ar")
  // Le client change clairement de langue : on le suit immédiatement.
  const switched = resolveConversationLanguage("Hello, what is the price?", ["Bonjour, je voudrais un devis pour un site vitrine"])
  assert.equal(switched.language, "en")
  assert.equal(switched.source, "message")
  assert.equal(resolveConversationLanguage("9addech el prix mta3ek ?", ["Hello, what are your opening hours?"]).language, "tn-latn")
  // Aucun signal nulle part : indéterminé (le prompt garde sa règle « langue du client », sans défaut forcé).
  assert.equal(resolveConversationLanguage("ok", []).language, "und")
  assert.equal(resolveConversationLanguage("ok", ["merci"]).language, "und")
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
