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
