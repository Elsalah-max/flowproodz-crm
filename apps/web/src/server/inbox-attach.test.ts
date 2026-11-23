// Lancer : node --test src/server/inbox-attach.test.ts   (depuis apps/web) — aucune base, aucun réseau.
import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { attachConversation } from "./inbox-attach-core.ts"
import type { AttachDeps } from "./inbox-attach-core.ts"
import { isUnmatched, parseUnmatchedSubject, unmatchedSubject, verificationTaskTitle } from "../lib/unmatched.ts"

type Conv = { id: string; orgId: string; contactId: string | null; subject: string; channel: string }
type Contact = { id: string; orgId: string; firstName: string; lastName: string; archived: boolean }
type Task = { id: string; orgId: string; contactId: string | null; title: string; done: boolean }

/** Fausse base à deux espaces ; les lectures et l'écriture reproduisent les conditions SQL (espace, contact vide, fiche active). */
function world() {
  const who = "+21698123456"
  const convs: Conv[] = [
    { id: "conv1", orgId: "org1", contactId: null, subject: unmatchedSubject("WhatsApp", who), channel: "WhatsApp" },
    { id: "conv-org2", orgId: "org2", contactId: null, subject: unmatchedSubject("WhatsApp", who), channel: "WhatsApp" },
    { id: "interne", orgId: "org1", contactId: null, subject: "Note interne sans contact", channel: "Interne" },
  ]
  const contacts: Contact[] = [
    { id: "karim1", orgId: "org1", firstName: "Karim", lastName: "Ben Ali", archived: false },
    { id: "karim2", orgId: "org1", firstName: "Karim", lastName: "Ben Salah", archived: false },
    { id: "vieux", orgId: "org1", firstName: "Ancien", lastName: "Doublon", archived: true },
    { id: "autre-espace", orgId: "org2", firstName: "Nadia", lastName: "Autre", archived: false },
  ]
  const tasks: Task[] = [{ id: "t1", orgId: "org1", contactId: null, title: verificationTaskTitle(who, "WhatsApp"), done: false }]
  const calls: string[] = []
  const commits: Parameters<AttachDeps["commit"]>[0][] = []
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
    commit: async (ch) => {
      calls.push("commit")
      commits.push(ch)
      const conv = convs.find((x) => x.id === ch.convId && x.orgId === ch.orgId && x.contactId === null)
      const ct = contacts.find((x) => x.id === ch.contactId && x.orgId === ch.orgId && !x.archived)
      if (!conv || !ct) return false
      conv.contactId = ch.contactId
      conv.subject = ch.newSubject
      if (ch.taskId) {
        const t = tasks.find((x) => x.id === ch.taskId && x.orgId === ch.orgId && x.contactId === null)
        if (t) t.contactId = ch.contactId
      }
      return true
    },
  }
  return { deps, convs, contacts, tasks, calls, commits, who }
}

const as = (w: ReturnType<typeof world>, contactId: string, convId = "conv1", orgId = "org1") => attachConversation(w.deps, { orgId, convId, contactId, actorName: "Sara" })

test("Un membre ne peut pas rattacher la conversation à une fiche d'un autre espace", async () => {
  const w = world()
  await assert.rejects(as(w, "autre-espace"), /Fiche introuvable dans cet espace/)
  assert.equal(w.calls.includes("commit"), false, "aucune écriture")
  assert.equal(w.convs[0]!.contactId, null)
  assert.equal(w.tasks[0]!.contactId, null)
  // Et l'inverse : la conversation d'un autre espace est introuvable depuis le mien.
  await assert.rejects(as(w, "karim1", "conv-org2"), /Conversation introuvable/)
  assert.equal(w.convs[1]!.contactId, null)
})

test("Un rattachement choisi est conservé, la tâche de vérification suit, rien d'autre ne bouge", async () => {
  const w = world()
  const r = await as(w, "karim2")
  assert.deepEqual(r, { contactName: "Karim Ben Salah", taskLinked: true })
  const conv = w.convs[0]!
  assert.equal(conv.contactId, "karim2") // la fiche choisie, pas la plus récente ni la première
  assert.equal(conv.subject, "WhatsApp — Karim Ben Salah")
  assert.equal(isUnmatched({ contactId: conv.contactId, subject: conv.subject }), false)
  assert.equal(w.tasks[0]!.contactId, "karim2")
  // Un second rattachement (à l'autre fiche) est refusé et ne change rien.
  await assert.rejects(as(w, "karim1"), /n'est pas à rapprocher/)
  assert.equal(conv.contactId, "karim2")
  // Les fiches ne sont ni modifiées ni fusionnées.
  assert.deepEqual(w.contacts.map((c) => c.id), ["karim1", "karim2", "vieux", "autre-espace"])
})

test("La tâche n'est rattachée que si elle est identifiée sans doute possible", async () => {
  const none = world()
  none.tasks.length = 0
  assert.equal((await as(none, "karim1")).taskLinked, false)
  const twice = world()
  twice.tasks.push({ ...twice.tasks[0]!, id: "t2" })
  const r = await as(twice, "karim1")
  assert.equal(r.taskLinked, false)
  assert.ok(twice.tasks.every((t) => t.contactId === null), "aucune des deux tâches n'est touchée")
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
  await assert.rejects(attachConversation(d, { orgId: "org1", convId: "conv1", contactId: "karim1", actorName: "Sara" }), /vient d'être rattachée/)
  assert.equal(w.convs[0]!.contactId, null)
})

test("Aucun ancien message n'est renvoyé ni retraité : seules les lectures et l'écriture du rattachement sont appelées", async () => {
  const w = world()
  await as(w, "karim1")
  assert.deepEqual(w.calls, ["loadConversation", "loadContact", "findVerificationTasks", "commit"])
  // L'écriture ne transporte que le rattachement et une trace interne : aucun message client à rejouer.
  assert.deepEqual(Object.keys(w.commits[0]!).sort(), ["auditNote", "contactId", "convId", "newSubject", "orgId", "taskId"])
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
