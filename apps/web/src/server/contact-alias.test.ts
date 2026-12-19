// Lancer : node --test src/server/contact-alias.test.ts   (depuis apps/web) — aucune base, aucun réseau.
import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"
import { allSenderKeys, maskKey, normalizeE164, normalizeEmail, senderKeyOf, storedSenderKey } from "../lib/sender-key.ts"
import { decideWithAliases, resolveOrCreate } from "./contact-match-core.ts"
import type { AliasHit, AliasTarget, Candidate } from "./contact-match-core.ts"

let n = 0
const cand = (over: Partial<Candidate> & { id: string }): Candidate => ({ phone: null, email: null, messengerId: null, instagramId: null, createdAt: new Date(2026, 0, 1 + n++), ...over })
const target = (id: string, over: Partial<AliasTarget> = {}): AliasTarget => ({ id, phone: null, email: null, archived: false, ...over })
const waAlias = (contactId: string, value = "+21698123456"): AliasHit => ({ aliasId: `a-${contactId}`, contactId, key: { channel: "WhatsApp", type: "phone_e164", value } })

const A = cand({ id: "A", phone: "+216 98 123 456" })
const B = cand({ id: "B", phone: "0021698123456" })

test("Clés exactes : numéro complet normalisé, e-mail normalisé ; jamais un numéro sans indicatif ni les 8 derniers chiffres", () => {
  assert.equal(normalizeE164("+216 98 123 456"), "+21698123456")
  assert.equal(normalizeE164("0021698123456"), "+21698123456")
  assert.equal(normalizeE164("98 123 456"), null) // sans pays : aucune clé durable
  assert.equal(normalizeE164("+12"), null)
  assert.equal(normalizeE164(null), null)
  assert.equal(normalizeEmail("  Amine@Exemple.TN "), "amine@exemple.tn")
  assert.equal(normalizeEmail("pas-un-email"), null)
  assert.equal(normalizeEmail("a+tag@exemple.tn"), "a+tag@exemple.tn") // aucune réécriture
  assert.deepEqual(senderKeyOf("WhatsApp", { phone: "+216 98 123 456" }), { channel: "WhatsApp", type: "phone_e164", value: "+21698123456" })
  assert.equal(senderKeyOf("WhatsApp", { phone: "98123456" }), null)
  assert.equal(senderKeyOf("E-mail", { phone: "+21698123456" }), null) // le canal décide du type de clé
  assert.equal(senderKeyOf("Téléphone", { phone: "+21698123456" }), null)
  assert.deepEqual(senderKeyOf("Messenger", { social: { kind: "messenger", id: " 123 " } }), { channel: "Messenger", type: "messenger_id", value: "123" })
  assert.equal(senderKeyOf("Messenger", { social: { kind: "instagram", id: "123" } }), null)
  assert.equal(allSenderKeys({ phone: "+21698123456", email: "A@x.tn" }).length, 2)
})

test("Clé enregistrée sur la conversation : refusée si le type ne correspond pas au canal ou si elle est vide", () => {
  assert.deepEqual(storedSenderKey("WhatsApp", "phone_e164", "+21698123456"), { channel: "WhatsApp", type: "phone_e164", value: "+21698123456" })
  assert.equal(storedSenderKey("WhatsApp", "email", "a@x.tn"), null)
  assert.equal(storedSenderKey("WhatsApp", null, null), null)
  assert.equal(storedSenderKey("Interne", "phone_e164", "+21698123456"), null)
  assert.match(maskKey({ type: "phone_e164", value: "+21698123456" }), /^\+216\*\*\*456$/)
  assert.equal(maskKey({ type: "email", value: "amine@exemple.tn" }), "a***@exemple.tn")
})

test("Sans association : plusieurs fiches restent ambiguës, aucune n'est choisie", () => {
  const r = decideWithAliases({ phone: "+21698123456" }, "WhatsApp", [A, B], [], [])
  assert.equal(r.kind, "ambiguous")
})

test("Association explicite vers une fiche active : seule cette fiche est reprise, signalée « via alias »", () => {
  const r = decideWithAliases({ phone: "+21698123456" }, "WhatsApp", [A, B], [waAlias("B")], [target("B", { phone: "0021698123456" })])
  assert.deepEqual(r, { kind: "unique", id: "B", via: "alias" }) // pas la plus récente, pas la première : celle du choix humain
})

test("Clé exacte seulement : un autre numéro qui finit par les mêmes 8 chiffres n'utilise pas l'association", () => {
  const french = "+33 98 123 456" // mêmes 8 derniers chiffres, autre pays
  const r = decideWithAliases({ phone: french }, "WhatsApp", [A, B], [], [])
  assert.notEqual(r.kind, "unique")
  // Même si une association existe pour +216…, elle n'est jamais retrouvée pour +33… (la requête cherche la clé exacte).
  assert.equal(allSenderKeys({ phone: french })[0]!.value, "+3398123456")
  assert.notEqual(allSenderKeys({ phone: french })[0]!.value, waAlias("B").key.value)
})

test("Fiche archivée : l'association est ignorée et le cas reste ambigu", () => {
  const r = decideWithAliases({ phone: "+21698123456" }, "WhatsApp", [A, B], [waAlias("B")], [target("B", { archived: true })])
  assert.equal(r.kind, "ambiguous")
  // Fiche introuvable dans l'espace : même résultat.
  assert.equal(decideWithAliases({ phone: "+21698123456" }, "WhatsApp", [A, B], [waAlias("B")], []).kind, "ambiguous")
})

test("Clé contradictoire : une autre clé du message désigne une autre fiche → reste à vérifier", () => {
  const other = cand({ id: "C", email: "c@x.tn" })
  const r = decideWithAliases({ phone: "+21698123456", email: "c@x.tn" }, "WhatsApp", [A, B, other], [waAlias("A")], [target("A", { phone: "+216 98 123 456" })])
  assert.equal(r.kind, "ambiguous")
  if (r.kind === "ambiguous") assert.ok(r.candidateIds.includes("A") && r.candidateIds.includes("C"))
})

test("Clé contradictoire : une autre clé du message contredit le contenu de la fiche choisie → reste à vérifier", () => {
  const r = decideWithAliases({ phone: "+21698123456", email: "nouveau@x.tn" }, "WhatsApp", [A, B], [waAlias("A")], [target("A", { email: "ancien@x.tn" })])
  assert.equal(r.kind, "ambiguous")
  // Fiche choisie sans e-mail : pas de contradiction.
  assert.equal(decideWithAliases({ phone: "+21698123456", email: "nouveau@x.tn" }, "WhatsApp", [A, B], [waAlias("A")], [target("A", { email: null })]).kind, "unique")
})

test("Deux associations qui désignent deux fiches différentes dans le même message → reste à vérifier", () => {
  const emailAlias: AliasHit = { aliasId: "a-mail", contactId: "B", key: { channel: "E-mail", type: "email", value: "x@y.tn" } }
  const r = decideWithAliases({ phone: "+21698123456", email: "x@y.tn" }, "WhatsApp", [A, B], [waAlias("A"), emailAlias], [target("A"), target("B")])
  assert.equal(r.kind, "ambiguous")
  // Si la seconde association est vers la même fiche : pas de contradiction.
  assert.equal(decideWithAliases({ phone: "+21698123456", email: "x@y.tn" }, "WhatsApp", [A, B], [waAlias("A"), { ...emailAlias, contactId: "A" }], [target("A")]).kind, "unique")
})

test("Isolation par canal : une association e-mail ne s'applique pas à un message WhatsApp", () => {
  const emailAlias: AliasHit = { aliasId: "a-mail", contactId: "A", key: { channel: "E-mail", type: "email", value: "amine@x.tn" } }
  const r = decideWithAliases({ phone: "+21698123456" }, "WhatsApp", [A, B], [emailAlias], [target("A")])
  assert.equal(r.kind, "ambiguous")
})

test("E-mail et identifiant social : association exacte reprise, sinon ambigu", () => {
  const m1 = cand({ id: "M1", email: "contact@societe.tn" })
  const m2 = cand({ id: "M2", email: "Contact@Societe.tn" })
  const mailAlias: AliasHit = { aliasId: "a", contactId: "M2", key: { channel: "E-mail", type: "email", value: "contact@societe.tn" } }
  assert.equal(decideWithAliases({ email: "contact@societe.tn" }, "E-mail", [m1, m2], [], []).kind, "ambiguous")
  assert.deepEqual(decideWithAliases({ email: "CONTACT@societe.tn" }, "E-mail", [m1, m2], [mailAlias], [target("M2", { email: "Contact@Societe.tn" })]), { kind: "unique", id: "M2", via: "alias" })
  const s1 = cand({ id: "S1", messengerId: "777" })
  const s2 = cand({ id: "S2", messengerId: "777" })
  const sAlias: AliasHit = { aliasId: "s", contactId: "S1", key: { channel: "Messenger", type: "messenger_id", value: "777" } }
  assert.equal(decideWithAliases({ social: { kind: "messenger", id: "777" } }, "Messenger", [s1, s2], [], []).kind, "ambiguous")
  assert.deepEqual(decideWithAliases({ social: { kind: "messenger", id: "777" } }, "Messenger", [s1, s2], [sAlias], [target("S1")]), { kind: "unique", id: "S1", via: "alias" })
})

test("Une association ne crée jamais de fiche : sans candidat ni association, la fiche est créée normalement", async () => {
  const created: string[] = []
  const deps = {
    withLocks: async <TResult>(_k: string[], run: (c: null) => Promise<TResult>) => run(null),
    find: async () => [] as Candidate[],
    create: async () => (created.push("x"), "x"),
    aliases: async () => ({ aliases: [] as AliasHit[], targets: [] as AliasTarget[] }),
  }
  const r = await resolveOrCreate("o1", { phone: "+21698123456" }, deps, "WhatsApp")
  assert.deepEqual(r, { kind: "created", id: "x" })
})

test("Deux messages simultanés avec association : les deux vont à la fiche choisie, aucune fiche créée", async () => {
  const created: string[] = []
  const deps = {
    withLocks: async <TResult>(_k: string[], run: (c: null) => Promise<TResult>) => run(null),
    find: async () => [A, B],
    create: async () => (created.push("x"), "x"),
    aliases: async () => ({ aliases: [waAlias("A")], targets: [target("A", { phone: "+216 98 123 456" })] }),
  }
  const [r1, r2] = await Promise.all([resolveOrCreate("o1", { phone: "+21698123456" }, deps, "WhatsApp"), resolveOrCreate("o1", { phone: "0021698123456" }, deps, "WhatsApp")])
  assert.deepEqual(r1, { kind: "unique", id: "A", via: "alias" })
  assert.deepEqual(r2, { kind: "unique", id: "A", via: "alias" })
  assert.deepEqual(created, [])
})

test("Révocation : sans association active, le message suivant redevient ambigu", async () => {
  let active = true
  const deps = {
    withLocks: async <TResult>(_k: string[], run: (c: null) => Promise<TResult>) => run(null),
    find: async () => [A, B],
    create: async () => "x",
    aliases: async () => ({ aliases: active ? [waAlias("A")] : [], targets: [target("A", { phone: "+216 98 123 456" })] }),
  }
  assert.equal((await resolveOrCreate("o1", { phone: "+21698123456" }, deps, "WhatsApp")).kind, "unique")
  active = false // révoquée (revoked_at renseigné) : la requête ne la renvoie plus
  assert.equal((await resolveOrCreate("o1", { phone: "+21698123456" }, deps, "WhatsApp")).kind, "ambiguous")
})

test("Garde-fous statiques : le dossier CRM n'est chargé par association que si le rapprochement l'a confirmée ; aucun envoi dans la gestion des associations", () => {
  const inbound = fs.readFileSync("src/server/inbound.ts", "utf8")
  assert.match(inbound, /aliasConfirmed: resolution\.kind === "unique" && resolution\.via === "alias"/)
  // Aucune requête de rapprochement sur les 8 derniers chiffres dans le code des associations.
  const match = fs.readFileSync("src/server/contact-match.ts", "utf8")
  const aliasPart = match.slice(match.indexOf("export async function findAliasesFor"), match.indexOf("export function resolveContact"))
  assert.equal(/regexp_replace|right\(/.test(aliasPart), false)
  for (const file of ["src/server/inbox-attach.ts", "src/server/inbox-attach-db.ts"]) {
    const attach = fs.readFileSync(file, "utf8")
    for (const forbidden of ["sendToChannel", "sendWhatsAppText", "agentOnCustomerMessage", "emitEvent", "receiveMessage"]) assert.equal(attach.includes(forbidden), false)
  }
})
