// Lancer : node --test src/server/inbox-attach.test.ts   (depuis apps/web) — aucune base, aucun réseau.
import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { attachConversation } from "./inbox-attach-core.ts"
import type { AttachChange, AttachDeps } from "./inbox-attach-core.ts"
import { FOLLOWUP_TASK_TITLE, followUpHeader, isUnmatched, parseUnmatchedSubject, unmatchedSubject, verificationTaskTitle } from "../lib/unmatched.ts"
import { phone8Of } from "./contact-match-core.ts"

type Conv = { id: string; orgId: string; contactId: string | null; subject: string; channel: string }
type Contact = { id: string; orgId: string; firstName: string; lastName: string; archived: boolean; phone: string | null }
type Task = { id: string; orgId: string; contactId: string | null; title: string; description: string | null; done: boolean; doneBy: string | null }

/** Fausse base à deux espaces ; les lectures et l'écriture reproduisent les conditions SQL (espace, contact vide, fiche active, tâche ouverte). */
function world() {
  const who = "+21698123456"
  const convs: Conv[] = [
    { id: "conv1", orgId: "org1", contactId: null, subject: unmatchedSubject("WhatsApp", who), channel: "WhatsApp" },
    { id: "conv-org2", orgId: "org2", contactId: null, subject: unmatchedSubject("WhatsApp", who), channel: "WhatsApp" },
    { id: "interne", orgId: "org1", contactId: null, subject: "Note interne sans contact", channel: "Interne" },
  ]
  const contacts: Contact[] = [
    { id: "karim1", orgId: "org1", firstName: "Karim", lastName: "Ben Ali", archived: false, phone: "+216 98 123 456" },
    { id: "karim2", orgId: "org1", firstName: "Karim", lastName: "Ben Salah", archived: false, phone: "0021698123456" },
    { id: "vieux", orgId: "org1", firstName: "Ancien", lastName: "Doublon", archived: true, phone: "98123456" },
    { id: "autre-espace", orgId: "org2", firstName: "Nadia", lastName: "Autre", archived: false, phone: "98123456" },
    { id: "unique", orgId: "org1", firstName: "Sami", lastName: "Seul", archived: false, phone: "+216 22 111 222" },
  ]
  const tasks: Task[] = [{ id: "t1", orgId: "org1", contactId: null, title: verificationTaskTitle(who, "WhatsApp"), description: null, done: false, doneBy: null }]
  const calls: string[] = []
  const commits: AttachChange[] = []
  const deps: AttachDeps = {
    loadConversation: async (orgId, id) => {
      calls.push("loadConversation")
      const c = convs.find((x) => x.id === id && x.orgId === orgId)
      return c ? { id: c.id, contactId: c.contactId, subject: c.subject, channel: c.channel } : null
    },
    loadContact: async (orgId, id) => {
      calls.push("loadContact")
      const c = contacts.find((x) => x.id === id && x.orgId === orgId)
      return c ? { id: c.id, firstName: c.firstName, lastName: c.lastName, archived: c.archived } : null
    },
    findVerificationTasks: async (orgId, title) => {
      calls.push("findVerificationTasks")
      return tasks.filter((t) => t.orgId === orgId && t.contactId === null && !t.done && t.title === title).map((t) => ({ id: t.id }))
    },
    findOtherFiches: async (orgId, keys, excludeId) => {
      calls.push("findOtherFiches")
      const p = phone8Of(keys.phone)
      return contacts.filter((c) => c.orgId === orgId && !c.archived && c.id !== excludeId && p !== null && phone8Of(c.phone) === p).map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}` }))
    },
    followUpExists: async (orgId, contactId, w) => {
      calls.push("followUpExists")
      return tasks.some((t) => t.orgId === orgId && t.contactId === contactId && !t.done && t.title === FOLLOWUP_TASK_TITLE && (t.description ?? "").startsWith(followUpHeader(w)))
    },
    commit: async (ch) => {
      calls.push("commit")
      commits.push(ch)
      const conv = convs.find((x) => x.id === ch.convId && x.orgId === ch.orgId && x.contactId === null)
      const ct = contacts.find((x) => x.id === ch.contactId && x.orgId === ch.orgId && !x.archived)
      if (!conv || !ct) return false
      conv.contactId = ch.contactId
      conv.subject = ch.newSubject
      if (ch.taskId) {
        const t = tasks.find((x) => x.id === ch.taskId && x.orgId === ch.orgId && x.contactId === null && !x.done)
        if (t) Object.assign(t, { contactId: ch.contactId, done: true, doneBy: ch.actorId })
      }
      if (ch.followUp) {
        const header = ch.followUp.description.slice(0, ch.followUp.description.indexOf("\n") + 1)
        const exists = tasks.some((t) => t.orgId === ch.orgId && t.contactId === ch.contactId && !t.done && t.title === ch.followUp!.title && (t.description ?? "").startsWith(header))
        if (!exists) tasks.push({ id: `suivi-${tasks.length}`, orgId: ch.orgId, contactId: ch.contactId, title: ch.followUp.title, description: ch.followUp.description, done: false, doneBy: null })
      }
      return true
    },
  }
  return { deps, convs, contacts, tasks, calls, commits, who }
}

const as = (w: ReturnType<typeof world>, contactId: string, convId = "conv1", orgId = "org1") => attachConversation(w.deps, { orgId, convId, contactId, actorId: "u-sara", actorName: "Sara" })

test("Un membre ne peut pas rattacher la conversation à une fiche d'un autre espace", async () => {
  const w = world()
  await assert.rejects(as(w, "autre-espace"), /Fiche introuvable dans cet espace/)
  assert.equal(w.calls.includes("commit"), false, "aucune écriture")
  assert.equal(w.convs[0]!.contactId, null)
  assert.equal(w.tasks[0]!.contactId, null)
  assert.equal(w.tasks[0]!.done, false)
  await assert.rejects(as(w, "karim1", "conv-org2"), /Conversation introuvable/)
  assert.equal(w.convs[1]!.contactId, null)
})

test("Un rattachement choisi est conservé ; la tâche « Rapprocher » est rattachée ET terminée", async () => {
  const w = world()
  const r = await as(w, "karim2")
  assert.equal(r.contactName, "Karim Ben Salah")
  assert.equal(r.taskCompleted, true)
  const conv = w.convs[0]!
  assert.equal(conv.contactId, "karim2") // la fiche choisie, pas la plus récente ni la première
  assert.equal(conv.subject, "WhatsApp — Karim Ben Salah")
  assert.equal(isUnmatched({ contactId: conv.contactId, subject: conv.subject }), false)
  assert.deepEqual({ contactId: w.tasks[0]!.contactId, done: w.tasks[0]!.done, doneBy: w.tasks[0]!.doneBy }, { contactId: "karim2", done: true, doneBy: "u-sara" })
  await assert.rejects(as(w, "karim1"), /n'est pas à rapprocher/)
  assert.equal(conv.contactId, "karim2")
  assert.deepEqual(w.contacts.map((c) => c.id), ["karim1", "karim2", "vieux", "autre-espace", "unique"]) // aucune fiche modifiée ni fusionnée
})

test("Il reste une autre fiche pour l'expéditeur : une tâche « Vérifier les fiches… » est créée, une seule, sur la fiche choisie", async () => {
  const w = world()
  const r = await as(w, "karim1")
  assert.equal(r.followUpCreated, true)
  const follow = w.tasks.filter((t) => t.title === "Vérifier les fiches correspondant à cet expéditeur")
  assert.equal(follow.length, 1)
  assert.equal(follow[0]!.contactId, "karim1")
  assert.ok(follow[0]!.description!.startsWith(`Expéditeur : ${w.who}\n`))
  assert.match(follow[0]!.description!, /Karim Ben Salah \(karim2\)/)
  assert.doesNotMatch(follow[0]!.description!, /vieux|autre-espace/) // ni l'archivée, ni l'autre espace
  assert.equal(follow[0]!.done, false) // le doublon reste à traiter par un humain
})

test("Aucun doublon de tâche de suivi : déjà ouverte pour cette fiche et cet expéditeur → pas de seconde tâche", async () => {
  const w = world()
  w.tasks.push({ id: "deja", orgId: "org1", contactId: "karim1", title: FOLLOWUP_TASK_TITLE, description: followUpHeader(w.who) + "…", done: false, doneBy: null })
  const r = await as(w, "karim1")
  assert.equal(r.followUpCreated, false)
  assert.equal(w.tasks.filter((t) => t.title === FOLLOWUP_TASK_TITLE).length, 1)
})

test("Pas d'autre fiche pour l'expéditeur : pas de tâche de suivi", async () => {
  const w = world()
  w.contacts.find((c) => c.id === "karim2")!.archived = true
  const r = await as(w, "karim1")
  assert.equal(r.followUpCreated, false)
  assert.equal(w.tasks.some((t) => t.title === FOLLOWUP_TASK_TITLE), false)
})

test("La tâche « Rapprocher » n'est terminée que si elle est identifiée sans doute possible", async () => {
  const none = world()
  none.tasks.length = 0
  assert.equal((await as(none, "karim1")).taskCompleted, false)
  const twice = world()
  twice.tasks.push({ ...twice.tasks[0]!, id: "t2" })
  const r = await as(twice, "karim1")
  assert.equal(r.taskCompleted, false)
  assert.ok(twice.tasks.filter((t) => t.id === "t1" || t.id === "t2").every((t) => t.contactId === null && !t.done), "aucune des deux n'est touchée")
  assert.equal(twice.convs[0]!.contactId, "karim1") // la conversation, elle, est bien rattachée
})

test("Fiche archivée, conversation déjà rattachée ou conversation interne sans contact : refus", async () => {
  const w = world()
  await assert.rejects(as(w, "vieux"), /archivée/)
  await assert.rejects(as(w, "karim1", "interne"), /n'est pas à rapprocher/)
  assert.equal(w.calls.includes("commit"), false)
  await as(w, "karim1")
  await assert.rejects(as(w, "karim2"), /n'est pas à rapprocher/)
})

test("Rattachement simultané par un autre membre : rien n'est modifié, erreur claire", async () => {
  const w = world()
  const d: AttachDeps = { ...w.deps, commit: async () => false }
  await assert.rejects(attachConversation(d, { orgId: "org1", convId: "conv1", contactId: "karim1", actorId: "u", actorName: "Sara" }), /vient d'être rattachée/)
  assert.equal(w.convs[0]!.contactId, null)
})

test("Aucun ancien message n'est renvoyé ni retraité : seules des lectures et l'écriture du rattachement sont appelées", async () => {
  const w = world()
  await as(w, "karim1")
  assert.deepEqual(w.calls, ["loadConversation", "loadContact", "findVerificationTasks", "findOtherFiches", "followUpExists", "commit"])
  assert.deepEqual(Object.keys(w.commits[0]!).sort(), ["actorId", "auditNote", "contactId", "convId", "followUp", "newSubject", "orgId", "taskId"])
  assert.match(w.commits[0]!.auditNote, /Aucun message n'a été envoyé/)
})

test("Garde-fou statique : le code de rattachement n'importe aucun envoi, ni l'Agent, ni événement, ni automatisation", () => {
  const forbidden = ["sendToChannel", "sendWhatsAppText", "sendSocialText", "sendConversationEmail", "agentOnCustomerMessage", "draftReply", "receiveMessage", "onMessageReceived", "emitEvent", "notifyOwner", "sendOrgMail"]
  for (const file of ["src/server/inbox-attach.ts", "src/server/inbox-attach-core.ts"]) {
    const src = fs.readFileSync(file, "utf8")
    for (const name of forbidden) assert.equal(src.includes(name), false, `${file} ne doit pas utiliser ${name}`)
  }
})

test("Objet réservé : aller-retour numéro, e-mail, identifiant social ; une conversation interne sans contact n'est pas « à rapprocher »", () => {
  assert.deepEqual(parseUnmatchedSubject(unmatchedSubject("WhatsApp", "+21698123456")), { channel: "WhatsApp", who: "+21698123456", keys: { phone: "+21698123456" } })
  assert.deepEqual(parseUnmatchedSubject(unmatchedSubject("E-mail", "amine@exemple.tn")), { channel: "E-mail", who: "amine@exemple.tn", keys: { email: "amine@exemple.tn" } })
  assert.deepEqual(parseUnmatchedSubject(unmatchedSubject("Messenger", "messenger 12345")), { channel: "Messenger", who: "messenger 12345", keys: { social: { kind: "messenger", id: "12345" } } })
  assert.equal(parseUnmatchedSubject("Rendez-vous demain"), null)
  assert.equal(isUnmatched({ contactId: null, subject: "Rendez-vous demain" }), false)
  assert.equal(isUnmatched({ contactId: "c1", subject: unmatchedSubject("WhatsApp", "+21698123456") }), false)
  assert.equal(isUnmatched({ contactId: null, subject: unmatchedSubject("WhatsApp", "+21698123456") }), true)
})
