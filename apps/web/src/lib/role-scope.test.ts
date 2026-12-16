// Lancer : node --test src/lib/role-scope.test.ts   (depuis apps/web)
// Rôle de l'Agent : un commercial. Reconnaissance stricte des demandes hors rôle, sans faux positifs sur le métier normal.
import assert from "node:assert/strict"
import { test } from "node:test"
import { OWNER_CAPABILITIES, clientRefusal, detectOutOfRole, ownerRefusal } from "./role-scope.ts"

test("Images et vidéos : les demandes de votre conversation et leurs variantes sont reconnues", () => {
  for (const t of [
    "Tu peux générer des images",
    "Toi tu peux générer des images",
    "tu peux me générer une image pour mon post",
    "Crée-moi un logo pour Proodz",
    "fais-moi une bannière pour Instagram",
    "Peux-tu faire des visuels pour la promo ?",
    "génère une affiche",
    "Tu génères des photos IA ?",
    "est-ce que vous pouvez me dessiner un logo",
  ])
    assert.equal(detectOutOfRole(t), "image", t)
  for (const t of ["Tu peux générer une vidéo ?", "Crée-moi un reel pour demain", "tu peux faire un montage vidéo", "génère un clip pub"]) assert.equal(detectOutOfRole(t), "video", t)
})

test("Stratégie et plan marketing : refusés quand on les demande À L'AGENT", () => {
  for (const t of [
    "Tu peux me faire une stratégie marketing",
    "tu peux me créer un plan marketing",
    "Fais-moi une stratégie de communication",
    "Donne-moi un plan de contenu pour janvier",
    "vous pouvez nous préparer une stratégie ?",
    "élabore-moi un plan média",
    "fais-moi un calendrier éditorial",
  ])
    assert.equal(detectOutOfRole(t), "strategy", t)
})

test("Contenu marketing et code : refusés aussi", () => {
  for (const t of ["Rédige-moi un article de blog", "tu peux me rédiger un post Instagram", "écris-moi un slogan", "rédige-moi une newsletter"]) assert.equal(detectOutOfRole(t), "content", t)
  for (const t of ["écris-moi du code", "tu peux me coder un script", "génère-moi un programme"]) assert.equal(detectOutOfRole(t), "code", t)
})

test("PAS DE FAUX POSITIF : le métier de commercial n'est jamais bloqué", () => {
  for (const t of [
    "Bonjour, je peux voir des photos du S+2 ?",
    "Envoie-moi les photos de la villa",
    "Prépare un devis pour la création de site web",
    "Prépare un message pour proposer notre stratégie marketing à Souha",
    "Comment tu présentes Oryxos ?",
    "On vend de la stratégie marketing, qui relancer ?",
    "Quelle est votre image de marque ?",
    "J'ai besoin d'une stratégie marketing pour mon agence de voyage",
    "Je cherche une agence pour mes réseaux sociaux",
    "Rédige une relance pour Karim",
    "Écris un message à Souha pour confirmer le rendez-vous",
    "Crée la tâche : appeler Karim demain",
    "Crée l'opportunité pour Youssef",
    "Tu peux créer le contact Sami ?",
    "Voici la vidéo de présentation, tu l'as reçue ?",
    "Combien coûte la création d'un logo ?",
    "",
  ])
    assert.equal(detectOutOfRole(t), null, t)
  assert.equal(detectOutOfRole(null), null)
  assert.equal(detectOutOfRole(undefined), null)
})

test("Réponses FIXES : « Moi je suis un commercial », liste exacte de ce qu'il fait, jamais « oui je peux »", () => {
  for (const k of ["image", "video", "strategy", "content", "code"] as const) {
    const r = ownerRefusal(k)
    assert.match(r, /^Moi je suis un commercial/)
    assert.match(r, /Je peux répondre à tes clients, analyser tes prospects, préparer un devis/)
    assert.doesNotMatch(r, /oui,? je peux|avec plaisir|bien sûr/i)
  }
  assert.match(ownerRefusal("image"), /je ne génère ni images ni vidéos/)
  assert.match(ownerRefusal("strategy"), /je ne crée ni stratégie ni plan marketing/)
  const c = clientRefusal("Proodz")
  assert.match(c, /^Moi je suis le commercial de Proodz/)
  assert.match(c, /ce que notre équipe peut faire pour vous/, "la vente reste ouverte")
  assert.match(clientRefusal(""), /commercial de l'entreprise/)
  assert.ok(OWNER_CAPABILITIES.length > 50)
})

test("Refus client FIXE : suit la langue résolue du client, français inchangé par défaut", () => {
  assert.match(clientRefusal("Proodz", "en"), /sales rep for Proodz/)
  assert.doesNotMatch(clientRefusal("Proodz", "en"), /commercial de/)
  assert.match(clientRefusal("Proodz", "tn-latn"), /el commercial mte3 Proodz/)
  assert.match(clientRefusal("Proodz", "tn-arab"), /الكومرسيال متاع Proodz/)
  assert.match(clientRefusal("Proodz", "ar"), /مسؤول المبيعات لدى Proodz/)
  assert.match(clientRefusal("Proodz", "und"), /commercial de Proodz/)
  assert.match(clientRefusal("Proodz"), /commercial de Proodz/)
})

test("OUI/NON : retiré d'une simple question, conservé quand une action vient d'être enregistrée (c'est l'appelant qui décide)", async () => {
  const { stripUnneededConfirm } = await import("./role-scope.ts")
  assert.equal(stripUnneededConfirm("Quel numéro WhatsApp dois-je utiliser ? Réponds OUI pour confirmer que tu vas fournir le numéro, ou NON pour annuler."), "Quel numéro WhatsApp dois-je utiliser ?")
  assert.equal(stripUnneededConfirm("Êtes-vous déjà dans notre CRM ? Répondez OUI si oui, NON si non."), "Êtes-vous déjà dans notre CRM ?")
  assert.equal(stripUnneededConfirm("Je réponds oui à ta question."), "Je réponds oui à ta question.", "un « oui » seul n'est pas touché")
  assert.equal(stripUnneededConfirm("Réponds OUI pour confirmer, ou NON pour annuler."), "Réponds OUI pour confirmer, ou NON pour annuler.", "jamais de réponse vide")
})

test("« Tu sais qui je suis ? » : reconnu, réponse FIXE avec son nom et son entreprise, sans demander CRM ni numéro", async () => {
  const { detectIdentityQuestion, ownerIdentityReply } = await import("./role-scope.ts")
  for (const t of ["Tu sais qui je suis ?", "tu sais qui je suis? Dis-moi dans quelle agence tu travailles", "Qui suis-je ?", "Tu me connais ?", "vous savez qui je suis"]) assert.equal(detectIdentityQuestion(t), true, t)
  for (const t of ["Qui est Karim ?", "Tu sais qui est Souha ?", "Prépare un devis", ""]) assert.equal(detectIdentityQuestion(t), false, t)
  const r = ownerIdentityReply("Mohamed", "Youssef", "Proodz")
  assert.match(r, /tu es Mohamed, le propriétaire de Proodz/)
  assert.match(r, /Youssef, ton commercial chez Proodz/)
  assert.doesNotMatch(r, /CRM \?|numéro \?|quel est ton num/i)
})

test("Campagnes publicitaires : LANCER ou MODIFIER une pub est refusé, mais DEMANDER un rapport ou une analyse passe toujours", () => {
  for (const t of ["Lance-moi une campagne pub Facebook", "tu peux lancer une campagne publicitaire ?", "Crée une campagne Google Ads", "Augmente le budget de ma campagne Meta"])
    assert.equal(detectOutOfRole(t), "launch_ads", t)
  for (const t of ["Donne-moi un rapport de ma campagne publicitaire", "Quel est le rapport de mes campagnes Meta Ads ?", "Analyse mes pubs Google Ads", "Qui a visité mon site cette semaine ?"])
    assert.equal(detectOutOfRole(t), null, t)
  assert.match(ownerRefusal("launch_ads"), /je ne lance ni ne modifie aucune campagne publicitaire/)
})
