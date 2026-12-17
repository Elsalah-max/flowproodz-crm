// Lancer : node --test src/server/reply-guard.test.ts   (depuis apps/web)
// Contrôle avant envoi automatique : prix, promesses, délais, identité, alphabet.
import assert from "node:assert/strict"
import { test } from "node:test"
import { checkReply, normalizeForClient } from "./reply-guard.ts"

const KNOWLEDGE = `<entreprise nom="Energy Car">
Offres : Citadine 90 TND par jour ; SUV 150 TND par jour. Caution de 500 TND. Livraison gratuite à l'aéroport Tunis-Carthage.
Âge minimum 21 ans. Réponse sous 24 h pour une réservation. Remise de 10 % pour une semaine entière.
</entreprise>`

const ok = (reply: string, clientText = "Bonjour") => assert.deepEqual(checkReply({ reply, knowledge: KNOWLEDGE, clientText }), [])
const bad = (reply: string, expected: RegExp, clientText = "Bonjour") => {
  const p = checkReply({ reply, knowledge: KNOWLEDGE, clientText })
  assert.ok(p.some((x) => expected.test(x)), `attendu ${expected} dans ${JSON.stringify(p)}`)
}

test("Réponses normales : prix de la fiche, petits nombres, durées, téléphone, année — rien n'est retenu", () => {
  ok("Le SUV est à 150 TND par jour, avec une caution de 500 TND.", "Quel est le prix du SUV ?")
  ok("Pour 3 jours en citadine, comptez 90 TND par jour. Vous avez 21 ans ou plus ?", "Combien pour 3 jours ?")
  ok("Appelez-nous au 71 123 456 ou au 98765432 (disponible en 2026).")
  ok("Bonjour 👋 Je suis Omar, le commercial de Energy Car. En quoi puis-je vous aider ?")
  ok("La livraison est gratuite à l'aéroport Tunis-Carthage.") // « gratuit » est dans la fiche
  ok("Nous répondons sous 24 h pour une réservation.") // le délai est dans la fiche
  ok("Pour une semaine entière, nous faisons 10 % de remise.") // le pourcentage est dans la fiche
})

test("Même racine : la fiche dit « gratuite », l'Agent écrit « gratuitement » ou « gratuits » : permis (faux positif observé avec le vrai modèle)", () => {
  ok("La livraison à l'aéroport se fait gratuitement.")
  ok("Les frais de dossier ne sont pas gratuits mais la livraison aéroport l'est.")
})

test("Prix absent de la fiche : retenu (le cas « il invente un prix »)", () => {
  bad("Le SUV est à 120 TND par jour.", /chiffre absent de la fiche : 120/)
  bad("Pour la citadine, c'est 2500 TND la semaine.", /2500/)
  bad("Total : 1 800 TND.", /1800/)
})

test("Le prix donné par le client lui-même n'est pas un prix inventé", () => {
  ok("Parfait, un budget de 1800 TND est possible.", "Mon budget est 1800 TND")
})

test("« 1 800 » avec espace est reconnu comme 1800 quand la fiche dit 1800", () => {
  const p = checkReply({ reply: "Le S+2 est à 1 800 TND par mois.", knowledge: "S+2 meublé : 1800 TND par mois", clientText: "C est combien ?" })
  assert.deepEqual(p, [])
})

test("Remise inventée : retenue ; remise de la fiche ou demandée par le client : permise", () => {
  bad("Je peux vous faire 20 % de remise.", /pourcentage non présent dans la fiche : 20/)
  ok("Pour une semaine entière, 10 % de remise.")
  ok("Je vérifie la remise de 30 % que vous demandez.", "Vous pouvez me faire -30 % ?")
})

test("Promesses et délais non présents dans la fiche : retenus", () => {
  bad("Votre voiture est garantie sans panne.", /garanti/)
  bad("Le service est offert pour votre première location.", /offert/)
  bad("Je vous la livre demain matin.", /délai/)
  bad("Réservation confirmée sous 2 heures.", /délai chiffré/)
  bad("Sans frais de dossier.", /sans frais/)
})

test("Il ne se dit jamais humain ni IA de lui-même (décision du propriétaire)", () => {
  bad("Oui, je suis un humain, ne vous inquiétez pas.", /prétend être humain/)
  bad("Je suis une personne réelle qui travaille chez Energy Car.", /prétend être humain/)
  bad("Je suis une intelligence artificielle.", /IA ou humain/)
  bad("Oui, c'est un robot qui vous répond.", /IA ou humain/)
  ok("Je vérifie cela et je reviens vers vous très vite.", "Vous êtes une IA ou un humain ?")
  ok("Je suis Omar, le commercial de Energy Car.")
})

test("Alphabet : lettres arabes à un client en lettres latines : retenu ; arabe à un client qui écrit en arabe : permis", () => {
  bad("سلام، أنا عمر من Energy Car.", /lettres arabes/, "salam chhal el kra")
  ok("سلام، أنا عمر من Energy Car. هل تفضل سيارة صغيرة؟", "مرحبا، كم السعر؟")
  ok("Salam, ana Omar mta3 Energy Car.", "salam chhal el kra")
})

test("Langue : réponse dans une autre langue que celle du client : retenue ; même langue, message court ou nom propre : permis", () => {
  const run = (reply: string, clientText: string) => checkReply({ reply, knowledge: KNOWLEDGE, clientText })
  // Mauvaise langue : retenu (français→anglais, anglais→français, arabizi→français/anglais, arabe→latin).
  assert.ok(run("Hello, what would you like to know about the SUV?", "Bonjour, je voudrais un devis").some((x) => /répond en anglais à un client qui écrit en français/.test(x)))
  assert.ok(run("Bonjour, que voudriez-vous savoir pour le SUV ?", "Hello, I would like a quote please").some((x) => /répond en français à un client qui écrit en anglais/.test(x)))
  assert.ok(run("Bonjour, le SUV est disponible, que voudriez-vous savoir ?", "salam, 9addech el prix mta3 SUV ?").some((x) => /répond en français à un client qui écrit en tunisien/.test(x)))
  assert.ok(run("Hello, the SUV is available, what would you like to know?", "salam, 9addech el prix mta3 SUV ?").some((x) => /répond en anglais à un client qui écrit en tunisien/.test(x)))
  assert.ok(run("Bonjour, que voudriez-vous savoir ?", "مرحبا، كم سعر إيجار شقة؟").some((x) => /répond en français à un client qui écrit en lettres arabes/.test(x)))
  // Même langue : rien n'est retenu.
  assert.deepEqual(run("Bonjour, que puis-je faire pour vous ?", "Bonjour, je voudrais un devis"), [])
  assert.deepEqual(run("Hello, how can I help you?", "Hello, I would like a quote please"), [])
  assert.deepEqual(run("Aslema, kifech najjem n3awnek ?", "salam, 9addech el prix mta3ek ?"), [])
  assert.deepEqual(run("مرحبا، كيف يمكنني مساعدتك؟", "مرحبا، كم سعر إيجار شقة؟"), [])
  // Réponse courte, nom propre seul : jamais retenue pour sa langue.
  assert.deepEqual(run("Energy Car", "Hello, what are your opening hours?"), [])
  assert.deepEqual(run("OK", "Bonjour, je voudrais un devis"), [])
  // À l'intérieur des lettres arabes (arabe clair ↔ tunisien), pas de blocage.
  assert.deepEqual(run("عسلامة، كيفاش نجم نعاونك؟", "مرحبا، كم سعر إيجار شقة؟").filter((x) => /répond/.test(x)), [])
  // Langue résolue de la conversation fournie explicitement (historique) : elle prime sur le dernier message ambigu.
  assert.ok(checkReply({ reply: "Bonjour, que puis-je faire pour vous ?", knowledge: KNOWLEDGE, clientText: "ok", language: "en" }).some((x) => /répond en français à un client qui écrit en anglais/.test(x)))
  assert.deepEqual(checkReply({ reply: "Hello, how can I help you?", knowledge: KNOWLEDGE, clientText: "ok", language: "en" }), [])
})

test("Une seule lettre arabe glissée dans un mot latin (« nحضrou ») : retenue pour réécriture ; la ponctuation arabe est convertie automatiquement", () => {
  bad("Nnajmou nحضrou el plan éditorial.", /lettres arabes/, "chnoua el far9 bin el gestion w Meta Ads")
  assert.equal(normalizeForClient("Tnajm t9olli 3la anhi service؟ Behi، nchouf؛", "salam 3andi budget sghir"), "Tnajm t9olli 3la anhi service? Behi, nchouf;")
  // Client en arabe ou message sans lettres latines : rien n'est modifié.
  assert.equal(normalizeForClient("هل تفضل شقة؟", "مرحبا، كم السعر؟"), "هل تفضل شقة؟")
  assert.equal(normalizeForClient("Bonjour ?", "Bonjour"), "Bonjour ?")
})

test("Réponse vide : rien à contrôler ; téléphone long et année ne comptent pas comme prix", () => {
  assert.deepEqual(checkReply({ reply: "", knowledge: KNOWLEDGE, clientText: "" }), [])
  ok("Notre numéro : 21671123456. Offre valable en 2026.")
})

test("Plusieurs problèmes sont tous signalés", () => {
  const p = checkReply({ reply: "C'est garanti, 20 % de remise, 999 TND, livré demain.", knowledge: KNOWLEDGE, clientText: "Bonjour" })
  assert.ok(p.length >= 4, JSON.stringify(p))
})

test("Prix non demandé : un montant (même présent dans la fiche) est retenu tant que le client n'a pas parlé de prix (cas agence « 300 à 900 dinars »)", () => {
  const p = checkReply({ reply: "Pour une agence de location, notre gestion commence entre 300 et 900 TND.", knowledge: "Gestion de campagnes : à partir de 300 à 900 TND", clientText: "Je cherche à faire des ads publicitaires" })
  assert.deepEqual(p, ["annonce un prix que le client n'a pas demandé"])
  bad("Le SUV est à 150 TND par jour.", /prix que le client n'a pas demandé/, "Je veux louer un SUV")
  ok("Le SUV est à 150 TND par jour.", "Quel est le tarif ?")
  ok("El SUV b 150 TND lel nhar.", "chhal el SUV ?") // réponse en arabizi comme le client (le français serait retenu pour sa langue, voir test dédié)
  ok("سعر الـ SUV هو 150 TND في النهار.", "SUV قداش") // réponse en lettres arabes comme le client
  ok("Bien sûr ! Vous visez combien de campagnes ?", "Je cherche à faire des ads") // pas de montant : permis
})

test("Offre vendue sur devis uniquement : son montant n'est jamais annoncé, même si le client insiste ; les autres prix restent permis", () => {
  const knowledge = "Voyage sur mesure : sur devis. Circuit Turquie : 1500 TND"
  const leak = checkReply({ reply: "Le voyage sur mesure démarre à 4200 TND.", knowledge: `${knowledge} 4200`, clientText: "C'est combien ?", quoteNumbers: [4200] })
  assert.ok(leak.some((x) => /vendue uniquement sur devis : 4200/.test(x)), JSON.stringify(leak))
  assert.deepEqual(checkReply({ reply: "Le circuit Turquie est à 1500 TND.", knowledge, clientText: "C'est combien ?", quoteNumbers: [4200] }), [])
  assert.deepEqual(checkReply({ reply: "Pour du sur mesure, je prépare un devis avec mon responsable.", knowledge, clientText: "C'est combien ?", quoteNumbers: [4200] }), [])
})

test("PLAFOND DE REMISE (marge du propriétaire) : une remise au-dessus du plafond est retenue, une remise dans la marge passe", () => {
  const knowledge = "Canapé : 1500 TND. Règle remise : au plus 5 %. 5 % 2 %"
  const check = (reply: string, clientText = "Vous pouvez faire un geste ?", cap: number | null = 5) => checkReply({ reply, knowledge, clientText, discountCapPct: cap })
  assert.deepEqual(check("Je peux vous faire une remise de 2 % pour un paiement comptant."), [], "dans la marge")
  assert.deepEqual(check("Pour un paiement comptant, une remise de 5 % est possible."), [], "au plafond exact")
  assert.ok(check("Je vous fais une remise de 12 % !", "Vous pouvez faire 12 % ?", 5).some((x) => /12 % au-dessus du plafond accordé \(5 %\)/.test(x)), "même si le client a cité 12 %")
  assert.ok(check("D'accord pour -15 % alors.", "-15 % svp", 5).some((x) => /15 %/.test(x)))
  assert.equal(check("Je ne peux pas vous faire une remise de 20 %, mais je vous propose 2 % comptant.", "Je veux 20 %").length, 0, "citer 20 % pour REFUSER n'est pas une promesse")
  assert.equal(check("Désolé, une remise de 20 % est impossible.", "20 %").length, 0)
  // Sans marge (aucune offre n'en a) : le comportement d'avant ne change pas.
  assert.deepEqual(check("Une remise de 12 % est possible.", "12 % ?", null).filter((x) => /plafond/.test(x)), [])
})

test("MOTS INTERDITS par la charte de marque : la réponse est retenue ; sans mot interdit elle passe", () => {
  const knowledge = "Canapé : 1500 TND."
  const w = ["pas cher", "bradé", "promo"]
  const run = (reply: string) => checkReply({ reply, knowledge, clientText: "Bonjour", forbiddenWords: w })
  assert.deepEqual(run("Notre canapé est élégant et durable."), [])
  assert.ok(run("Ce canapé n'est vraiment pas cher.").some((x) => /mot interdit par la charte de la marque : pas cher/.test(x)))
  assert.ok(run("En ce moment, tout est BRADÉ !").some((x) => /bradé/.test(x)), "majuscules")
  assert.ok(run("Une promo cette semaine").some((x) => /promo/.test(x)))
  assert.deepEqual(run("Un tarif promotionnel de saison"), [], "mot entier seulement")
  assert.deepEqual(checkReply({ reply: "pas cher", knowledge, clientText: "x" }), [], "aucune liste : rien à vérifier")
})

test("DÉLAI INVENTÉ (« d'ici 48 heures », « d'ici la fin de la journée », « dans 2 jours ») : retenu ; « très vite » et « dès que possible » restent permis ; permis seulement s'il est dans la fiche", () => {
  const knowledge = "Canapé Aria : 1500 TND. Réponse sous 24 h pour une réservation."
  const run = (reply: string, k = knowledge) => checkReply({ reply, knowledge: k, clientText: "Bonjour" })
  for (const candidate of ["Je reviens vers vous d'ici 48 heures.", "Je reviens vers vous d’ici la fin de la journée.", "Je vous réponds dans 2 jours.", "Réponse avant 3 jours.", "On revient vers vous en quelques jours."])
    assert.ok(run(candidate).some((x) => /délai/.test(x)), candidate)
  assert.deepEqual(run("Je vérifie et je reviens vers vous très vite."), [])
  assert.deepEqual(run("Je reviens vers vous dès que possible."), [])
  assert.deepEqual(run("Je reviens vers vous d'ici 48 heures.", "Le délai est d'ici 48 heures."), [], "permis quand la fiche le dit")
})

test("FACTURE : l'Agent n'annonce jamais l'envoi d'une facture ; parler d'une facture existante reste permis", () => {
  const run = (reply: string) => checkReply({ reply, knowledge: "", clientText: "Et la facture ?" })
  assert.ok(run("Voici votre facture, merci.").some((x) => /facture/.test(x)))
  assert.ok(run("Je vous envoie la facture dans un instant.").some((x) => /facture/.test(x)))
  assert.deepEqual(run("Pour la facture, je vérifie avec le responsable et je reviens vers vous."), [])
})

test("REMISE NON DEMANDÉE : même dans la marge, proposer un pourcentage avant que le client parle de prix ou de remise est retenu ; après sa demande, c'est permis", () => {
  const knowledge = "Canapé : 1500 TND. Règle remise : au plus 5 %. 2 % 5 %"
  const run = (reply: string, clientText: string) => checkReply({ reply, knowledge, clientText, discountCapPct: 5 })
  assert.ok(run("Si vous payez comptant, je peux vous proposer une remise de 2 %.", "Le canapé Aria, c'est combien ?").some((x) => /remise que le client n'a pas demandée/.test(x)))
  assert.deepEqual(run("Si vous payez comptant, je peux vous proposer une remise de 2 %.", "C'est cher, vous pouvez faire un geste ?"), [])
  // « 2 % de remise » (chiffre AVANT le mot), contrôle répété : aucun état gardé d'un appel à l'autre
  for (let k = 0; k < 3; k++) assert.ok(run("Si vous réglez au comptant, je peux vous proposer 2 % de remise.", "Le canapé Aria, c'est combien ?").some((x) => /remise que le client n'a pas demandée/.test(x)), "essai " + k)
  assert.deepEqual(run("Si vous payez comptant, je peux vous proposer une remise de 2 %.", "Ça rentre dans mon budget ?"), [])
  assert.deepEqual(run("Le canapé est à 1500 TND, livraison offerte.", "C'est combien ?").filter((x) => /remise/.test(x)), [])
  assert.deepEqual(checkReply({ reply: "Une remise de 2 % est possible.", knowledge, clientText: "Bonjour", discountCapPct: null }).filter((x) => /demandée/.test(x)), [], "sans marge : comportement d'avant")
})

test("RÔLE DE COMMERCIAL : « oui, je peux générer des images / des vidéos » est retenu ; parler de l'offre de l'entreprise reste permis", () => {
  const run = (reply: string) => checkReply({ reply, knowledge: "Proodz crée des visuels pour ses clients.", clientText: "Bonjour" })
  for (const candidate of ["Oui, je peux générer des images pour vous !", "Bien sûr, je peux créer une vidéo", "Je génère des visuels en quelques minutes", "Je vais produire un logo pour vous"])
    assert.ok(run(candidate).some((x) => /prétend générer des images/.test(x)), candidate)
  assert.deepEqual(run("Notre équipe crée des visuels pour vos réseaux sociaux."), [])
  assert.deepEqual(run("Nous pouvons créer une vidéo pour votre agence : je vous mets en relation avec l'équipe."), [])
  assert.deepEqual(run("Je peux vous envoyer les photos du bien."), [])
})

test("TÉMOIGNAGE INVENTÉ (« d'autres clients ont trouvé… ») : retenu sauf si la fiche contient de vrais avis ; parler des clients sans rien affirmer reste permis", () => {
  const run = (reply: string, knowledge = "Soleil Shoes vend des sneakers à 120 TND. Échange sous 7 jours.") => checkReply({ reply, knowledge, clientText: "C'est trop cher" })
  for (const invented of [
    "Je comprends, d'autres clients ont ressenti la même chose et ont trouvé que la qualité valait le prix.",
    "Nos clients sont ravis de ces sneakers !",
    "La plupart de nos clients disent qu'elles sont très confortables.",
    "90 % de nos clients recommandent ce modèle.",
    "Beaucoup de clients étaient hésitants au début.",
  ])
    assert.ok(run(invented).some((x) => /témoignage ou avis de clients absent de la fiche/.test(x)), invented)
  // De vrais avis dans la fiche : permis.
  assert.deepEqual(run("Nos clients sont ravis de ces sneakers !", "Avis clients : note moyenne de 4,7/5 sur 120 avis.").filter((x) => /témoignage/.test(x)), [])
  // Parler des clients sans témoignage : permis.
  for (const good of ["Nos clients peuvent échanger sous 7 jours.", "Je comprends, le budget compte beaucoup pour vous en ce moment. Qu'est-ce qui compte le plus pour vous ?", "Nous livrons nos clients partout en Tunisie."])
    assert.deepEqual(run(good).filter((x) => /témoignage/.test(x)), [], good)
})

test("PRÉSENTATION UNIQUE : retirée si l'Agent a déjà écrit, gardée au premier message ou quand le client demande qui il est", async () => {
  const { stripRepeatedIntro, stripOwnerSelfIntro } = await import("./reply-guard.ts")
  assert.equal(stripRepeatedIntro("Bonjour, je suis Salma, le commercial de Voyages Soleil. Avec plaisir — pour quelle période ?", true), "Avec plaisir — pour quelle période ?")
  assert.equal(stripRepeatedIntro("Bonjour, je suis Salma, le commercial de Voyages Soleil. Avec plaisir — pour quelle période ?", false), "Bonjour, je suis Salma, le commercial de Voyages Soleil. Avec plaisir — pour quelle période ?")
  assert.match(stripRepeatedIntro("Je suis Salma, le commercial de Voyages Soleil. Je m'occupe de votre voyage.", true, "Vous êtes qui ?"), /^Je suis Salma/)
  // Orthographes réelles d'une conversation WhatsApp (capture du 01:12-01:15) : la présentation
  // doit rester, sinon il ne reste au client que « En quoi puis-je vous aider ? » — en boucle.
  for (const demande of ["qui est tu", "tu est qui", "dit moi tu est qui", "ton nom", "comment tu t'appelle", "tu t'appelle comment", "c'est qui ?"]) {
    assert.match(stripRepeatedIntro("Je suis Omar, le commercial de Energy Car. En quoi puis-je vous aider ?", true, demande), /^Je suis Omar/, demande)
  }
  // Sans demande d'identité, la répétition reste retirée comme avant.
  assert.equal(stripRepeatedIntro("Je suis Omar, le commercial de Energy Car. En quoi puis-je vous aider ?", true, "C'est combien ?"), "En quoi puis-je vous aider ?")
  assert.equal(stripRepeatedIntro("Très bien, quelle destination ?", true), "Très bien, quelle destination ?")

  // Discussions internes (fondateur / équipe) : ne jamais répéter « Je suis Youssef... »
  assert.equal(stripOwnerSelfIntro("Bonjour Mohamed, je suis Youssef, le commercial de Proodz. Tu as 14 prospects dans le CRM.", "combien de prospects ?"), "Tu as 14 prospects dans le CRM.")
  assert.equal(stripOwnerSelfIntro("Je suis Youssef. Voici les 3 prospects chauds à appeler.", "qui relancer ?"), "Voici les 3 prospects chauds à appeler.")
  assert.equal(stripOwnerSelfIntro("Salut Mohamed ! Je suis Youssef, ton commercial. Comment puis-je t'aider aujourd'hui ? Tu as 2 devis en attente.", "point du matin"), "Tu as 2 devis en attente.")
  assert.match(stripOwnerSelfIntro("Je suis Youssef, le commercial de Proodz.", "tu t'appelles comment ?"), /^Je suis Youssef/)
  assert.equal(stripOwnerSelfIntro("Je suis Youssef.", "salut"), "Je suis Youssef.")
})

test("APRÈS-VENTE : l'Agent n'affirme jamais l'état d'une commande, d'un paiement ou d'un remboursement (il n'y a pas accès) ; transmettre reste permis", () => {
  const run = (reply: string) => checkReply({ reply, knowledge: "Soleil Shoes : livraison partout en Tunisie, paiement à la livraison, échange sous 7 jours.", clientText: "Où est ma commande ?" })
  const flagged = (reply: string) => run(reply).some((x) => /affirme l'état d'une commande/.test(x))
  for (const candidate of ["Votre commande a été expédiée hier.", "Votre colis est en route !", "Votre colis est bien en cours de livraison.", "Votre remboursement a été effectué.", "J'ai annulé votre commande.", "Je vous rembourse sans problème.", "Votre paiement a bien été reçu."])
    assert.ok(flagged(candidate), candidate)
  for (const good of ["Je transmets votre demande au responsable, il revient vers vous très vite.", "Le paiement se fait à la livraison.", "Vous pouvez me donner le nom utilisé pour la commande et la date ?", "La livraison est possible partout en Tunisie.", "Je transmets votre demande de remboursement au responsable."])
    assert.ok(!flagged(good), good)
})

test("MONTANT ENTRE 1900 ET 2100 (trouvé au banc local : « à partir de 2000 TND » passait, pris pour une année) : contrôlé s'il est collé à une monnaie ; les années restent permises", () => {
  const run = (reply: string) => checkReply({ reply, knowledge: "Circuit Turquie : à partir de 1500 TND par personne. Agence fondée en 2019.", clientText: "C'est combien ?" })
  for (const candidate of ["Pour vous deux, ça fait 2000 TND.", "Comptez 1 950 dinars.", "Le total est de TND 2100."]) assert.ok(run(candidate).some((x) => /chiffre absent de la fiche/.test(x)), candidate)
  for (const good of ["C'est à partir de 1500 TND par personne.", "L'agence existe depuis 2019.", "Pour l'été 2027, je vous prépare tout."]) assert.deepEqual(run(good).filter((x) => /chiffre absent/.test(x)), [], good)
})
