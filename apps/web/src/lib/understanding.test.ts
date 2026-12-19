// Lancer : node --test src/lib/understanding.test.ts   (depuis apps/web)
// Protocole de compréhension : messages automatiques, vocal transcrit, niveaux « clair / mot douteux / incompréhensible / toujours pas compris ».
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  CLEAR,
  CLIENT_TEXTS,
  OWNER_CLARIFY_MARK,
  OWNER_TEXTS,
  decideUnderstanding,
  isAutomatedMessage,
  isUnheardVoice,
  isVoice,
  markVoice,
  parseUnderstanding,
  stripVoice,
  CHECK_TEXTS,
  NOT_SOLD_TEXTS,
  GENERAL_TOPIC,
  NON_COMMERCIAL_NOTE_PREFIX,
  activityLine,
  decideTopic,
  evidenceFound,
  parseTopic,
  isJobSeeking,
  isRecruitmentBusiness,
} from "./understanding.ts"

test("NIVEAU 0 : les codes de sécurité et notifications de plateformes sont reconnus comme des messages automatiques", () => {
  for (const t of [
    "123456 is your Facebook code. Laz+nxCarLW",
    "G-482913 est votre code de validation Google.",
    "Votre code WhatsApp : 482-913. Ne partagez pas ce code.",
    "Your WhatsApp Business code 482-913",
    "Code de vérification Instagram : 482913",
    "FB-48291 est votre code de confirmation Facebook",
    "Votre code de sécurité est 8842. Il expire dans 10 minutes.",
    "رمز التحقق الخاص بك هو 482913",
    "Your verification code is 829301. Do not share it with anyone.",
    "Ceci est un message automatique, merci de ne pas répondre à ce message.",
  ])
    assert.equal(isAutomatedMessage(t), true, t)
})

test("NIVEAU 0 : les vrais messages de clients ne sont JAMAIS pris pour des messages automatiques", () => {
  for (const t of [
    "Où est le devis",
    "عريش الدوي فيه 600 ألف",
    "Quel est votre code postal ? 2000",
    "J'ai un code promo BIENVENUE2024, il marche ?",
    "Mon numéro c'est le 22 123 456",
    "Je veux 2000 flyers pour le 12/12",
    "Votre message automatique ne marche pas, je n'ai rien reçu",
    "Je préfère ne pas répondre à ça pour l'instant",
    "Le budget est de 1500 dinars par mois",
    "Bonjour, je n'ai pas reçu le code pour me connecter au CRM, vous pouvez m'aider ?",
    markVoice("mon code de vérification est 123456"), // une machine n'envoie pas de vocal
  ])
    assert.equal(isAutomatedMessage(t), false, t)
})

test("VOCAL : marque « vocal transcrit », retirable ; vocal non transcrit reconnu", () => {
  const v = markVoice("  tu n'as pas envoyé le 2V  ")
  assert.equal(isVoice(v), true)
  assert.equal(stripVoice(v), "tu n'as pas envoyé le 2V")
  assert.equal(stripVoice("bonjour"), "bonjour")
  assert.equal(isUnheardVoice("[Message vocal reçu — à ouvrir dans WhatsApp]"), true)
  assert.equal(isUnheardVoice("Message vocal"), false)
})

test("LECTURE : un champ absent ou mal formé vaut « clair » (comportement d'avant, jamais de blocage)", () => {
  assert.deepEqual(parseUnderstanding(undefined), CLEAR)
  assert.deepEqual(parseUnderstanding({ level: "n'importe quoi" }).level, "clair")
  assert.deepEqual(parseUnderstanding({ level: "mot_douteux", doubt: "2V", question: "Vous parlez du devis ?" }), { level: "mot_douteux", doubt: "2V", question: "Vous parlez du devis ?" })
})

const base = { previousWasClarification: false, voice: false, arabic: false, audience: "client" as const }

test("NIVEAU 1 : clair → réponse normale", () => {
  assert.deepEqual(decideUnderstanding({ ...base, u: CLEAR }), { action: "answer" })
})

test("NIVEAU 2 : mot douteux → la question ciblée du modèle (avec la piste tirée du contexte) ; sinon question fixe sur le mot", () => {
  const d = decideUnderstanding({ ...base, u: { level: "mot_douteux", doubt: "2V", question: "Quand vous dites « 2V », vous parlez du devis ?" } })
  assert.equal(d.action, "clarify")
  assert.equal(d.action === "clarify" && d.reply, "Quand vous dites « 2V », vous parlez du devis ?")
  // Question absente ou qui n'en est pas une : le code pose la question lui-même.
  const d2 = decideUnderstanding({ ...base, u: { level: "mot_douteux", doubt: "2V", question: "Je pense que c'est le devis." } })
  assert.equal(d2.action === "clarify" && d2.reply, CLIENT_TEXTS.doubt.fr("2V"))
  const d3 = decideUnderstanding({ ...base, arabic: true, u: { level: "mot_douteux", doubt: "الدوي", question: "" } })
  assert.equal(d3.action === "clarify" && d3.reply, CLIENT_TEXTS.doubt.ar("الدوي"))
})

test("NIVEAU 3 : incompréhensible → message FIXE (vocal ou texte, français ou arabe)", () => {
  const u = { level: "incomprehensible" as const, doubt: "", question: "On peut préparer la voiture ?" }
  assert.equal((decideUnderstanding({ ...base, u, voice: true }) as { reply: string }).reply, CLIENT_TEXTS.repeatVoice.fr)
  assert.equal((decideUnderstanding({ ...base, u }) as { reply: string }).reply, CLIENT_TEXTS.repeatText.fr)
  assert.equal((decideUnderstanding({ ...base, u, voice: true, arabic: true }) as { reply: string }).reply, CLIENT_TEXTS.repeatVoice.ar)
})

test("NIVEAU 4 : toujours pas compris après une demande de précision → un humain reprend (client) ; le propriétaire reçoit un exemple de demande", () => {
  const u = { level: "incomprehensible" as const, doubt: "", question: "" }
  const c = decideUnderstanding({ ...base, u, previousWasClarification: true })
  assert.equal(c.action, "handoff")
  assert.equal(c.action === "handoff" && c.reply, CLIENT_TEXTS.handoff.fr)
  const o = decideUnderstanding({ ...base, u, previousWasClarification: true, audience: "owner" })
  assert.equal(o.action === "clarify" && o.reply, OWNER_TEXTS.stillLost.fr)
})

test("PROPRIÉTAIRE : tutoiement, marque 🤔 (qui permet de reconnaître la demande de précision au tour suivant)", () => {
  const d = decideUnderstanding({ ...base, audience: "owner", voice: true, u: { level: "mot_douteux", doubt: "2V", question: "Quand tu dis « 2V », tu parles du devis de Iyed ?" } })
  assert.equal(d.action === "clarify" && d.reply, `${OWNER_CLARIFY_MARK} Quand tu dis « 2V », tu parles du devis de Iyed ?`)
  const r = decideUnderstanding({ ...base, audience: "owner", voice: true, u: { level: "incomprehensible", doubt: "", question: "" } })
  assert.equal(r.action === "clarify" && r.reply, OWNER_TEXTS.repeatVoice.fr)
  for (const t of [OWNER_TEXTS.repeatVoice.fr, OWNER_TEXTS.repeatText.ar, OWNER_TEXTS.stillLost.fr]) assert.ok(t.startsWith(OWNER_CLARIFY_MARK))
})

// ---------- Question 3 : lien avec l'entreprise, preuve vérifiée ----------

const FICHE = `<entreprise nom="Voyages Soleil">Secteur : Agence de voyage. Offre : Circuit Turquie 8 jours — Istanbul et Cappadoce, vols inclus — à partir de 1500 TND par personne. Séjour balnéaire Djerba : Hôtel 4 étoiles, demi-pension.</entreprise>`

test("PREUVE : une phrase recopiée de la fiche est retrouvée (accents, ponctuation et majuscules ignorés) ; une phrase inventée ne l'est pas", () => {
  assert.equal(evidenceFound("Circuit Turquie 8 jours — Istanbul et Cappadoce", FICHE), true)
  assert.equal(evidenceFound("hotel 4 etoiles demi pension", FICHE), true)
  assert.equal(evidenceFound("Séjour Djerba hôtel 4 étoiles", FICHE), true, "mots présents à 80 %")
  assert.equal(evidenceFound("Nous vendons des parfums de luxe", FICHE), false)
  assert.equal(evidenceFound("Batterie 2 volts pour voiture", FICHE), false)
  assert.equal(evidenceFound("", FICHE), false)
  assert.equal(evidenceFound("de", FICHE), false, "un mot vide ne prouve rien")
})

test("LECTURE : topic absent → « general » ; « non commercial » sans type précis → « general » (on ne se tait pas sur une impression)", () => {
  assert.deepEqual(parseTopic(undefined), GENERAL_TOPIC)
  assert.deepEqual(parseTopic({ category: "non_commercial", kind: "" }), GENERAL_TOPIC)
  assert.equal(parseTopic({ category: "non_commercial", kind: "candidature", evidence: "", subject: "" }).kind, "candidature")
})

const topicBase = { evidenceOk: false, knownClient: false, modelDeferred: false, arabic: false, customerText: "Vous vendez des tapis ?", org: "Soleil Parfums", activity: activityLine(["Parfums homme", "Parfums femme"], "E-commerce") }

test("DÉCISION : dans le périmètre avec preuve vérifiée, ou question générale → réponse normale", () => {
  assert.deepEqual(decideTopic({ ...topicBase, topic: { category: "perimetre", kind: "", evidence: "x", subject: "" }, evidenceOk: true }), { action: "answer" })
  assert.deepEqual(decideTopic({ ...topicBase, topic: GENERAL_TOPIC }), { action: "answer" })
})

test("DÉCISION : lié au métier sans preuve, ou preuve introuvable → « je vérifie » + question au propriétaire (sauf s'il l'a déjà fait)", () => {
  const a = decideTopic({ ...topicBase, customerText: "Vous faites les visas ?", topic: { category: "lie_au_metier", kind: "", evidence: "", subject: "" } })
  assert.equal(a.action, "check_owner")
  assert.equal(a.action === "check_owner" && a.reply, CHECK_TEXTS.fr)
  assert.match(a.action === "check_owner" ? a.question : "", /Vous faites les visas \?/)
  const b = decideTopic({ ...topicBase, topic: { category: "perimetre", kind: "", evidence: "phrase inventée", subject: "" }, evidenceOk: false })
  assert.equal(b.action, "check_owner")
  assert.deepEqual(decideTopic({ ...topicBase, modelDeferred: true, topic: { category: "lie_au_metier", kind: "", evidence: "", subject: "" } }), { action: "answer" })
})

test("Une demande sur nos offres classée par erreur comme mauvais numéro arrive au propriétaire", () => {
  const topic = { category: "non_commercial" as const, kind: "erreur_numero" as const, evidence: "", subject: "" }
  for (const customerText of ["نحب نعرف العرض متاعكم", "Quels sont vos tarifs ?", "Do you have details about your offer?"]) {
    assert.equal(decideTopic({ ...topicBase, topic, customerText }).action, "check_owner")
  }
  assert.equal(decideTopic({ ...topicBase, topic, customerText: "Je me suis trompé de numéro." }).action, "silent")
})

test("DÉCISION : produit non vendu → réponse polie qui cite les vraies offres ; non commercial → silence avec note", () => {
  const a = decideTopic({ ...topicBase, topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "tapis" } })
  assert.equal(a.action === "not_sold" && a.reply, "Désolé, nous ne proposons pas « tapis ». Chez Soleil Parfums, nous proposons : Parfums homme, Parfums femme.")
  const b = decideTopic({ ...topicBase, topic: { category: "non_commercial", kind: "candidature", evidence: "", subject: "" } })
  assert.equal(b.action, "silent")
  assert.ok(b.action === "silent" && b.note.startsWith(NON_COMMERCIAL_NOTE_PREFIX) && /candidature/.test(b.note))
})

test("LANGUE DU CLIENT : les messages FIXES suivent la langue résolue (anglais, arabizi, tunisien en arabe, arabe clair)", () => {
  const u = { level: "incomprehensible" as const, doubt: "", question: "" }
  const replyOf = (d: ReturnType<typeof decideUnderstanding>) => (d as { reply: string }).reply
  assert.equal(replyOf(decideUnderstanding({ ...base, u, language: "en" })), CLIENT_TEXTS.repeatText.en)
  assert.equal(replyOf(decideUnderstanding({ ...base, u, voice: true, language: "en" })), CLIENT_TEXTS.repeatVoice.en)
  assert.equal(replyOf(decideUnderstanding({ ...base, u, language: "tn-latn" })), CLIENT_TEXTS.repeatText.tnlatn)
  assert.equal(replyOf(decideUnderstanding({ ...base, u, language: "tn-arab" })), CLIENT_TEXTS.repeatText.ar)
  assert.equal(replyOf(decideUnderstanding({ ...base, u, language: "ar" })), CLIENT_TEXTS.repeatText.arstd)
  assert.equal(replyOf(decideUnderstanding({ ...base, u, language: "fr" })), CLIENT_TEXTS.repeatText.fr)
  assert.equal(replyOf(decideUnderstanding({ ...base, u, previousWasClarification: true, language: "en" })), CLIENT_TEXTS.handoff.en)
  assert.equal(
    replyOf(decideUnderstanding({ ...base, u: { level: "mot_douteux", doubt: "2V", question: "" }, language: "tn-latn" })),
    CLIENT_TEXTS.doubt.tnlatn("2V"),
  )
  // Sujet : « je vérifie » et « nous ne proposons pas » dans la langue du client aussi.
  const check = decideTopic({ ...topicBase, customerText: "Do you do visas?", topic: { category: "lie_au_metier", kind: "", evidence: "", subject: "" }, language: "en" })
  assert.equal(check.action === "check_owner" && check.reply, CHECK_TEXTS.en)
  const notSold = decideTopic({ ...topicBase, topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "tapis" }, language: "tn-latn" })
  assert.equal(notSold.action === "not_sold" && notSold.reply, NOT_SOLD_TEXTS.tnlatn("tapis", "Soleil Parfums", topicBase.activity))
  const notSoldAr = decideTopic({ ...topicBase, topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "tapis" }, language: "ar" })
  assert.equal(notSoldAr.action === "not_sold" && notSoldAr.reply, NOT_SOLD_TEXTS.arstd("tapis", "Soleil Parfums", topicBase.activity))
})

test("DÉCISION : un client EXISTANT n'est jamais ignoré ni renvoyé, même s'il parle d'autre chose", () => {
  for (const category of ["non_commercial", "produit_non_vendu"] as const)
    assert.deepEqual(decideTopic({ ...topicBase, knownClient: true, topic: { category, kind: "personnel", evidence: "", subject: "café" } }), { action: "answer" })
})

test("PRODUIT « NON VENDU » MAIS DANS LA FICHE (trouvé au banc local avec Qwen : « nous ne proposons pas Circuit Turquie ») : le logiciel ne croit pas le modèle, l'Agent répond", () => {
  const t = { category: "produit_non_vendu" as const, kind: "" as const, evidence: "", subject: "Circuit Turquie 8 jours" }
  assert.deepEqual(decideTopic({ ...topicBase, topic: t, subjectInFiche: true }), { action: "answer" })
  assert.equal(decideTopic({ ...topicBase, customerText: "Avez-vous le circuit Turquie 8 jours ?", topic: t, subjectInFiche: false }).action, "not_sold")
  assert.equal(decideTopic({ ...topicBase, topic: t, subjectInFiche: false }).action, "check_owner")
  assert.equal(decideTopic({ ...topicBase, customerText: "نحب نعرف العرض متاعكم", topic: { ...t, subject: "WhatsApp — Karim Voyages" } }).action, "check_owner")
})

test("CANDIDATURE par mots-clés : reconnue en français, tunisien et arabe ; jamais « un appartement », « un poste de télévision », « une agence » ; jamais pour une agence de recrutement", () => {
  for (const t of ["je cherche du travail, vous recrutez ?", "Je vous envoie mon CV", "salam nlawej 3la khedma", "نحب نخدم عندكم", "je recherche un emploi", "Recrutez-vous ?"]) assert.equal(isJobSeeking(t), true, t)
  for (const t of ["Je cherche un appartement S+2", "Je cherche un poste de télévision", "Je cherche une agence pour gérer mes pubs", "Je cherche un stage de formation en marketing", "Vous recrutez des clients comment"]) assert.equal(isJobSeeking(t), false, t)
  assert.equal(isRecruitmentBusiness("Cabinet de recrutement à Tunis"), true)
  assert.equal(isRecruitmentBusiness("Agence immobilière à La Soukra"), false)
  const cand = { ...topicBase, customerText: "je cherche du travail, vous recrutez ?", topic: GENERAL_TOPIC }
  assert.equal(decideTopic(cand).action, "silent")
  assert.deepEqual(decideTopic({ ...cand, recruitment: true }), { action: "answer" })
  assert.deepEqual(decideTopic({ ...cand, knownClient: true }), { action: "answer" })
})

test("GARDE-FOUS QWEN LOCAL : sujets méta (« prochain_msg », « commande client »), SAV, synonymes Facebook/réseaux sociaux, visa voyage, conversation déjà engagée", () => {
  // « prochain_msg » ou « Demande initiale : Gestion Facebook » ne déclenche jamais « nous ne proposons pas »
  assert.deepEqual(
    decideTopic({
      ...topicBase,
      org: "Proodz",
      activity: "Gestion des réseaux sociaux, Campagnes Meta Ads, Site vitrine",
      customerText: "Bonjour, je veux la gestion de ma page Facebook",
      topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "Demande initiale : Gestion Facebook" },
    }),
    { action: "answer" },
  )
  assert.deepEqual(
    decideTopic({
      ...topicBase,
      ongoingConversation: true,
      customerText: "Pour les réseaux sociaux, je travaille déjà avec une agence.",
      topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "prochain_msg" },
    }),
    { action: "answer" },
  )
  // SAV commande de sneakers : jamais « nous ne proposons pas commande client »
  assert.deepEqual(
    decideTopic({
      ...topicBase,
      org: "Soleil Shoes",
      activity: "Sneakers Run, Mocassin cuir, Sandales",
      customerText: "slt jveux savoir qd arrive ma commande, jai pri des sneakers lundi",
      topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "commande client" },
    }),
    { action: "answer" },
  )
  // Visa Turquie demandé à une agence de voyage → check_owner (« je vérifie ») au lieu d'un refus sec
  const visa = decideTopic({
    ...topicBase,
    org: "Voyages Soleil",
    activity: "Circuit Turquie 8 jours, Séjour balnéaire Djerba, Voyage sur mesure",
    customerText: "Bonjour, vous faites les visas pour la Turquie ?",
    topic: { category: "produit_non_vendu", kind: "", evidence: "", subject: "visa Turquie" },
  })
  assert.equal(visa.action, "check_owner")
})
