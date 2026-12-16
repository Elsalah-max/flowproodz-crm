// Lancer : node --test src/lib/agent-intent.test.ts   (depuis apps/web)
// Intentions déterministes : identité et salutation seule, dans les 5 langues/formes du produit.
import assert from "node:assert/strict"
import { test } from "node:test"
import { detectDeterministicIntent, deterministicReply, isGreetingOnly, isIdentityQuestion } from "./agent-intent.ts"

test("Identité : formes réelles FR/EN/arabe-tunisien détectées, orthographes comprises", () => {
  for (const t of [
    "qui es-tu",
    "qui est tu",
    "tu est qui",
    "dit moi tu est qui",
    "ton nom",
    "Quel est ton nom ?",
    "comment tu t'appelle",
    "c'est qui ?",
    "who are you",
    "what is your name?",
    "what's your name",
    "chkoun enti",
    "chismek",
    "شكون انت",
    "شنو اسمك؟",
  ])
    assert.equal(isIdentityQuestion(t), true, t)
})

test("Identité : « humain ou IA ? » n'est JAMAIS une réponse fixe (reste le chemin ask_owner du propriétaire)", () => {
  for (const t of ["tu es un humain ou une IA ?", "es-tu une IA ?", "are you a robot?", "are you human?", "انت بشري ولا روبوت؟"])
    assert.equal(isIdentityQuestion(t), false, t)
})

test("Identité : pas de faux positif sur une vraie demande", () => {
  for (const t of ["qui est le patron de l'entreprise ?", "bonjour, je voudrais un devis", "what are your opening hours?", "vous livrez à Tunis ?"])
    assert.equal(isIdentityQuestion(t), false, t)
})

test("Salutation seule : détectée ; salutation + demande : laissée au modèle", () => {
  for (const t of ["bonjour", "Bonjour 👋", "hello", "comment ça va ?", "how are you", "aslema", "salam labes ?", "مرحبا", "عسلامة، كيفاش؟"])
    assert.equal(isGreetingOnly(t), true, t)
  for (const t of ["bonjour, je voudrais un devis", "hello, what are your opening hours?", "aslema, 9addech el prix mta3 site web ?", "salam, chnoua les services ?"])
    assert.equal(isGreetingOnly(t), false, t)
})

test("Réponse déterministe : identité dans chaque langue, avec nom réglé et entreprise", () => {
  assert.equal(detectDeterministicIntent("ton nom"), "identity")
  assert.equal(deterministicReply("identity", "fr", { agentName: "Omar", orgName: "Energy Car" }), "Je suis Omar, le commercial de Energy Car. En quoi puis-je vous aider ?")
  assert.equal(deterministicReply("identity", "en", { agentName: "Omar", orgName: "Energy Car" }), "I'm Omar, the sales rep at Energy Car. How can I help you?")
  assert.equal(deterministicReply("identity", "tn-latn", { agentName: "Youssef", orgName: "Proodz" }), "Ena Youssef, el commercial mte3 Proodz. Kifech najjem n3awnek ?")
  assert.equal(deterministicReply("identity", "tn-arab", { agentName: "Youssef", orgName: "Proodz" }), "أنا Youssef، الكومرسيال متاع Proodz. كيفاش نجم نعاونك؟")
  assert.equal(deterministicReply("identity", "ar", { agentName: "Omar", orgName: "Energy Car" }), "أنا Omar، مسؤول المبيعات في Energy Car. كيف يمكنني مساعدتك؟")
  // Sans prénom réglé : aucun nom inventé, l'entreprise suffit.
  assert.equal(deterministicReply("identity", "fr", { orgName: "Energy Car" }), "Je suis le commercial de Energy Car. En quoi puis-je vous aider ?")
  assert.equal(deterministicReply("identity", "fr", {}), "Je suis votre commercial. En quoi puis-je vous aider ?")
})

test("Réponse déterministe : salutation seule, présentation seulement au premier message", () => {
  assert.equal(detectDeterministicIntent("bonjour"), "greeting")
  assert.equal(detectDeterministicIntent("bonjour, je voudrais un devis"), null)
  assert.equal(deterministicReply("greeting", "fr", { agentName: "Omar", orgName: "Energy Car", firstReply: true }), "Bonjour 👋 je suis Omar, le commercial de Energy Car. Comment puis-je vous aider ?")
  assert.equal(deterministicReply("greeting", "fr", { agentName: "Omar", orgName: "Energy Car", firstReply: false }), "Bonjour 👋 Comment puis-je vous aider ?")
  assert.equal(deterministicReply("greeting", "en", { agentName: "Omar", orgName: "Energy Car", firstReply: true }), "Hello 👋 I'm Omar, the sales rep at Energy Car. How can I help you?")
  assert.equal(deterministicReply("greeting", "tn-latn", { firstReply: false }), "Aslema 👋 Kifech najjem n3awnek ?")
  assert.equal(deterministicReply("greeting", "tn-arab", { agentName: "Youssef", orgName: "Proodz", firstReply: true }), "عسلامة 👋 أنا Youssef، الكومرسيال متاع Proodz. كيفاش نجم نعاونك؟")
})
