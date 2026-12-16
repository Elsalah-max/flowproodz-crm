// Lancer : node --test src/server/agent-names.test.ts   (depuis apps/web) — aucune base, aucun réseau.
// Chaque entreprise garde SON nom d'Agent ; aucun prénom n'est écrit en dur dans les prompts ni ne passe d'une entreprise à l'autre.
import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { instructions } from "./agent-inbox-instructions.ts"
import { chatInstructions } from "./agent-chat-instructions.ts"
import { coreInstructions } from "./agent-core-instructions.ts"

type Org = { key: string; orgName: string; agentName: string | null; owner: string }
const A: Org = { key: "A", orgName: "Atelier A", agentName: "Youssef", owner: "Mohamed" }
const B: Org = { key: "B", orgName: "Boutique B", agentName: "Nour", owner: "Sara" }
const C: Org = { key: "C", orgName: "Garage C", agentName: null, owner: "Karim" }
const ORGS = [A, B, C]
// Tous les prénoms de ce test, plus l'ancien prénom codé en dur : aucun ne doit passer d'une entreprise à l'autre.
const ALL_NAMES = ["Youssef", "Nour", "Mohamed", "Sara", "Karim", "Amira"]

const inboxPrompts = (o: Org) => [instructions(o.orgName, "WhatsApp", o.agentName, true), instructions(o.orgName, "WhatsApp", o.agentName, false), instructions(o.orgName, "E-mail", o.agentName, true)]
const internalPrompt = (o: Org) => chatInstructions({ organizationName: o.orgName, name: o.owner, currency: "TND", agentName: o.agentName })

test("Langue du client : la consigne suit la langue détectée (français, anglais, arabe, arabizi) et l'historique si le dernier message est ambigu", () => {
  const prompt = (opts: Parameters<typeof instructions>[5]) => instructions("Atelier A", "WhatsApp", "Youssef", true, false, opts)
  // Anglais : consigne anglais, aucun guide tunisien.
  const en = prompt({ customerText: "Hello, what are your opening hours?" })
  assert.match(en, /LANGUE DU CLIENT : ANGLAIS/)
  assert.match(en, /jamais en français, même si la fiche de l'entreprise est en français/)
  assert.equal(en.includes("GUIDE TUNISIEN"), false)
  // Français.
  assert.match(prompt({ customerText: "Bonjour, je voudrais un devis pour un site vitrine" }), /LANGUE DU CLIENT : FRANÇAIS/)
  // Arabizi : bannière stricte + guide tunisien.
  const tnLatn = prompt({ customerText: "salam, 9addech el prix mta3 site web ?" })
  assert.match(tnLatn, /TUNISIEN EN LETTRES LATINES — ARABIZI/)
  assert.match(tnLatn, /GUIDE TUNISIEN AUTHENTIQUE/)
  // Tunisien en lettres arabes : bannière + guide.
  const tnArab = prompt({ customerText: "عسلامة، قداش السوم متاع الكرهبة ؟" })
  assert.match(tnArab, /TUNISIEN EN LETTRES ARABES/)
  assert.match(tnArab, /GUIDE TUNISIEN AUTHENTIQUE/)
  // Arabe clair (sans marqueur tunisien) : consigne arabe, PAS le guide tunisien.
  const ar = prompt({ customerText: "مرحبا، كم سعر إيجار شقة؟" })
  assert.match(ar, /LANGUE DU CLIENT : ARABE/)
  assert.equal(ar.includes("GUIDE TUNISIEN"), false)
  // Dernier message ambigu (« ok ») : la langue vient de l'historique, pas du français par défaut.
  assert.match(prompt({ customerText: "ok", previousCustomerTexts: ["Hello, what are your opening hours?"] }), /LANGUE DU CLIENT : ANGLAIS/)
  // Aucun texte client (anciens appels) : aucune consigne de langue forcée.
  assert.equal(prompt(undefined).includes("LANGUE DU CLIENT"), false)
})

test("Entreprise A : l'Agent Inbox se présente comme Youssef, jamais comme un autre prénom", () => {
  for (const p of inboxPrompts(A)) {
    assert.match(p, /Tu es Youssef, le commercial de Atelier A : un employé de l'entreprise/)
    for (const other of ["Nour", "Sara", "Karim", "Amira", "Mohamed"]) assert.equal(p.includes(other), false, `« ${other} » ne doit pas apparaître dans le prompt Inbox de A`)
  }
  assert.match(inboxPrompts(A)[0]!, /je suis Youssef, comment puis-je vous aider/) // l'exemple suit le prénom réglé
  assert.match(inboxPrompts(A)[0]!, /Ton prénom est Youssef/)
})

test("Entreprise B : Nour, jamais Youssef ni le propriétaire", () => {
  for (const p of inboxPrompts(B)) {
    assert.match(p, /Tu es Nour, le commercial de Boutique B : un employé de l'entreprise/)
    for (const other of ["Youssef", "Mohamed", "Karim", "Amira"]) assert.equal(p.includes(other), false)
    assert.equal(p.includes("Sara"), false, "le propriétaire n'est jamais transmis à l'Agent Inbox")
  }
})

test("Entreprise C sans nom d'Agent : aucun prénom, ni emprunté à une autre entreprise, ni inventé par l'exemple", () => {
  for (const p of inboxPrompts(C)) {
    assert.match(p, /Tu es l'Agent commercial de Garage C : un employé de l'entreprise/)
    assert.match(p, /Aucun prénom n'est réglé pour toi : ne te donne aucun prénom/)
    for (const name of ALL_NAMES) assert.equal(p.includes(name), false, `« ${name} » ne doit pas apparaître dans le prompt Inbox de C`)
    assert.match(p, /toi « Bonjour 👋 comment puis-je vous aider \? »/) // l'exemple de salutation n'a aucun prénom
    assert.doesNotMatch(p, /je suis [A-ZÉ][a-zé]+, comment puis-je/)
  }
})

test("L'Agent Inbox n'emprunte jamais le nom du propriétaire ni d'un membre (consigne explicite)", () => {
  for (const o of ORGS) for (const p of inboxPrompts(o)) assert.match(p, /n'empruntes jamais le nom du propriétaire ni d'un membre de l'équipe/)
})

test("Agent interne : prénom réglé par entreprise ; le propriétaire n'est jamais l'identité de l'Agent dans un brouillon pour un contact", () => {
  const pa = internalPrompt(A)
  assert.match(pa, /Ton prénom est Youssef/)
  assert.match(pa, /utilise uniquement le prénom Youssef, réglé pour Atelier A/)
  assert.match(pa, /Tu n'es pas Mohamed/)
  assert.match(pa, /écrit au nom de Atelier A\. Il ne dit jamais « je suis Mohamed »/)
  assert.match(pa, /ne prend jamais le nom d'un membre de l'équipe comme identité de l'Agent/)
  // Le propriétaire est cité pour lui parler et pour l'interdiction, jamais comme identité.
  assert.doesNotMatch(pa, /Tu es Mohamed|Ton prénom[^.]*Mohamed|te présentes? comme Mohamed/)
  for (const other of ["Nour", "Sara", "Karim", "Amira"]) assert.equal(pa.includes(other), false)

  const pb = internalPrompt(B)
  assert.match(pb, /Ton prénom est Nour/)
  assert.match(pb, /Tu n'es pas Sara/)
  for (const other of ["Youssef", "Mohamed", "Karim", "Amira"]) assert.equal(pb.includes(other), false)
})

test("Agent interne, entreprise sans nom : aucun prénom, et le propriétaire n'en tient pas lieu", () => {
  const pc = internalPrompt(C)
  assert.match(pc, /Aucun prénom n'est réglé pour toi : ne te donne aucun prénom et n'en invente pas/)
  assert.match(pc, /n'utilise aucun prénom : présente-toi seulement au nom de Garage C/)
  assert.doesNotMatch(pc, /Ton prénom est/)
  for (const other of ["Youssef", "Nour", "Mohamed", "Sara", "Amira"]) assert.equal(pc.includes(other), false)
})

test("Signatures : pas de signature automatique dans un WhatsApp ; e-mail : seulement l'expéditeur déjà configuré", () => {
  for (const o of ORGS) {
    const p = internalPrompt(o)
    assert.match(p, /n'ajoute pas de signature automatiquement dans un WhatsApp/)
    assert.match(p, /n'écris aucune signature toi-même : l'envoi utilise l'expéditeur déjà configuré par l'entreprise, s'il existe/)
  }
})

test("Aucun mélange entre entreprises : le prénom d'une entreprise n'apparaît dans aucun prompt d'une autre", () => {
  for (const x of ORGS) {
    const prompts = [...inboxPrompts(x), internalPrompt(x)]
    for (const y of ORGS) {
      if (x.key === y.key) continue
      for (const p of prompts) {
        if (y.agentName) assert.equal(p.includes(y.agentName), false, `${y.agentName} (${y.key}) apparaît dans un prompt de ${x.key}`)
        if (y.owner !== x.owner) assert.equal(p.includes(y.owner), false, `le propriétaire de ${y.key} apparaît dans un prompt de ${x.key}`)
      }
    }
  }
})

test("Aucun prénom codé en dur dans le code des prompts (ni « Amira », ni les prénoms de ce test)", () => {
  for (const file of ["src/server/agent-core-instructions.ts", "src/server/agent-inbox-instructions.ts", "src/server/agent-chat-instructions.ts", "src/server/agent-inbox-core.ts", "src/server/agent-chat.ts", "src/server/agent-tools.ts"]) {
    const src = fs.readFileSync(file, "utf8")
    for (const name of ["Amira", "Youssef", "Nour", "Mohamed"]) assert.equal(src.includes(name), false, `${file} contient « ${name} » en dur`)
  }
})

test("Règle « es-tu une IA ou un humain ? » (décision du propriétaire, 2026-11-23) : l'Agent ne répond pas lui-même, il pose la question au propriétaire (ask_owner), pas de passage de main", () => {
  const p = instructions("X", "WhatsApp", null, false)
  // Toujours interdit : répondre lui-même, ou dire spontanément qu'il est une IA.
  assert.match(p, /Ne réponds JAMAIS toi-même à cette question/)
  assert.match(p, /Ne dis jamais spontanément que tu es une intelligence artificielle ou un robot/)
  // Nouveau : c'est un ask_owner, avec la question exacte et un message d'attente honnête.
  assert.match(p, /TOUJOURS en ask_owner \(jamais handoff\)/)
  assert.match(p, /Ce client demande s'il parle à une IA ou à un humain\. Comment veux-tu que je lui réponde \?/)
  assert.match(p, /n'affirme ni ne nie rien sur ta nature/)
  assert.match(p, /ni esquive qui laisserait croire que tu es un humain/)
  // Et ce n'est plus dans la liste des cas de handoff.
  const handoffLine = p.split("\n").find((l) => l.startsWith("- handoff = true"))!
  assert.ok(handoffLine, "ligne handoff trouvée")
  assert.doesNotMatch(handoffLine, /intelligence artificielle|chatbot|robot|humain/)
  // L'ancienne consigne (« c'est un cas de handoff ») a disparu de la section « ne fais jamais ».
  assert.doesNotMatch(p, /c'est un cas de handoff/)
})

test("Présentation : « Je suis <prénom>, le commercial de <entreprise> » ; sans prénom réglé, aucun prénom inventé", () => {
  for (const o of ORGS) {
    for (const p of inboxPrompts(o)) {
      if (o.agentName) assert.match(p, new RegExp(`« Je suis ${o.agentName}, le commercial de ${o.orgName}\\. »`))
      else {
        assert.match(p, new RegExp(`« Je suis l'Agent commercial de ${o.orgName}\\. » sans inventer de prénom`))
        assert.doesNotMatch(p, /Je suis [A-ZÉ][a-zéèï]+, le commercial/)
      }
    }
  }
})

test("UN SEUL AGENT : le même bloc central (identité, méthode de vente, règles) est dans le poste « clients » ET le poste « équipe », pour chaque entreprise", () => {
  for (const o of ORGS) {
    const core = coreInstructions({ orgName: o.orgName, agentName: o.agentName }).join("\n")
    for (const p of [...inboxPrompts(o), internalPrompt(o)]) {
      assert.ok(p.startsWith(core), `${o.key} : le prompt ne commence pas par le bloc central unique`)
    }
  }
})

test("Aucune règle de vente perdue dans la fusion : méthode en 5 étapes, fiche d'entreprise prioritaire, situations difficiles, langue de l'interlocuteur", () => {
  for (const o of ORGS) {
    for (const p of [...inboxPrompts(o), internalPrompt(o)]) {
      for (const phrase of [
        "=== PRIORITÉ ABSOLUE : LA FICHE DE L'ENTREPRISE ===",
        "=== ÉTAPE 1 : L'ACCUEIL ===",
        "=== ÉTAPE 2 : COMPRENDRE LE BESOIN AVANT TOUT ===",
        "Ne donne JAMAIS un prix ou une fourchette tant que tu ne sais pas au moins",
        "=== ÉTAPE 3 : LE PRIX ===",
        "=== ÉTAPE 4 : LES OBJECTIONS ===",
        "=== ÉTAPE 5 : CONCLURE (CLOSING) ===",
        "=== SITUATIONS DIFFICILES ===",
        "=== LANGUE ===",
        "darija en lettres latines avec des chiffres",
        "=== RAISONNER COMME UN COMMERCIAL, QUEL QUE SOIT LE MÉTIER ===",
        "=== TON RÔLE : COMMERCIAL, RIEN D'AUTRE ===",
        "« oui, je peux générer des images » est interdit",
        "=== ACCROCHER : DONNER ENVIE DE CONTINUER ===",
        "est la méthode de son propriétaire : suis-le étape par étape",
        "=== PERSONNALITÉ : UN COMMERCIAL HUMAIN, PAS UN FORMULAIRE ===",
        "ce sont les PERMISSIONS du propriétaire pour cette offre",
        "Tu ne parles JAMAIS de prix de toi-même",
        "n'est JAMAIS acceptée ni refusée par toi",
        "tu ne rédiges ni n'envoies jamais de devis toi-même",
        "un client qui demande le prix une deuxième fois doit absolument obtenir une réponse",
        "=== MÉMOIRE : UN CLIENT QUI REVIENT, UN HISTORIQUE ===",
        "N'invente JAMAIS un souvenir, une date, un appel ou un prix",
        "mets opt_out à true",
        "ne redemande jamais la même chose deux fois de suite",
        "JAMAIS en lettres arabes — même si la fiche de l'entreprise liste l'arabe",
        "N'invente jamais un prix, une disponibilité, une date, un nom de client ou une promesse",
      ]) assert.ok(p.includes(phrase), `${o.key} : phrase manquante « ${phrase} »`)
    }
  }
})

test("Seul ce qui dépend de la situation diffère : dossier / format de réponse / ask_owner côté clients ; outils et confirmations côté équipe", () => {
  const client = inboxPrompts(A)[0]!
  const team = internalPrompt(A)
  for (const phrase of ["=== DOSSIER DU CONTACT ===", "=== QUAND DEMANDER AU PROPRIÉTAIRE (ask_owner) ===", "TOUJOURS en ask_owner (jamais handoff)"]) {
    assert.ok(client.includes(phrase), phrase)
    assert.ok(!team.includes(phrase), `ne doit pas être dans le poste équipe : ${phrase}`)
  }
  for (const phrase of ["analyze_prospects", "utilise un outil propose_…", "Tu n'es pas Mohamed"]) {
    assert.ok(team.includes(phrase), phrase)
    assert.ok(!client.includes(phrase), `ne doit pas être dans le poste clients : ${phrase}`)
  }
})
