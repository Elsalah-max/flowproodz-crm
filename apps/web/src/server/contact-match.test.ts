// Lancer : node --test src/server/contact-match.test.ts   (depuis apps/web) — aucune base, aucun réseau.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decideMatch, lockKeysFor, matchingCandidates, phone8Of, resolveOrCreate } from "./contact-match-core.ts"
import type { Candidate } from "./contact-match-core.ts"

let n = 0
const cand = (over: Partial<Candidate> & { id: string }): Candidate => ({ phone: null, email: null, messengerId: null, instagramId: null, createdAt: new Date(2026, 0, 1 + n++), ...over })

test("Correspondance exacte et unique : la fiche est reprise, quel que soit le format du numéro", () => {
  const a = cand({ id: "A", phone: "+216 98 123 456" })
  for (const phone of ["+21698123456", "0021698123456", "98123456", "98 123 456"]) assert.deepEqual(decideMatch({ phone }, [a]), { kind: "unique", id: "A" })
  assert.deepEqual(decideMatch({ email: " Amine@Exemple.TN " }, [cand({ id: "B", email: "amine@exemple.tn" })]), { kind: "unique", id: "B" })
  assert.deepEqual(decideMatch({ social: { kind: "messenger", id: "m1" } }, [cand({ id: "C", messengerId: "m1" })]), { kind: "unique", id: "C" })
})

test("Aucune correspondance : « none » (le nouveau prospect pourra être créé)", () => {
  assert.deepEqual(decideMatch({ phone: "98123456" }, []), { kind: "none" })
  assert.deepEqual(decideMatch({ phone: "98123456" }, [cand({ id: "A", phone: "22 111 222" })]), { kind: "none" })
  // Moins de 8 chiffres : ce n'est pas une clé.
  assert.equal(phone8Of("1234567"), null)
  assert.deepEqual(decideMatch({ phone: "1234567" }, [cand({ id: "A", phone: "1234567" })]), { kind: "none" })
})

test("Plusieurs fiches pour le même numéro : ambigu, jamais la plus récente", () => {
  const older = cand({ id: "ANCIENNE", phone: "+216 98 123 456", createdAt: new Date(2025, 0, 1) })
  const newer = cand({ id: "RECENTE", phone: "0021698123456", createdAt: new Date(2026, 5, 1) })
  const r = decideMatch({ phone: "+21698123456" }, [newer, older])
  assert.equal(r.kind, "ambiguous")
  if (r.kind === "ambiguous") assert.deepEqual(r.candidateIds, ["ANCIENNE", "RECENTE"]) // ordre stable, du plus ancien au plus récent, sans préférence
  // Même chose pour l'e-mail (avec majuscules) et pour l'identifiant social.
  assert.equal(decideMatch({ email: "x@y.tn" }, [cand({ id: "1", email: "X@Y.tn" }), cand({ id: "2", email: "x@y.tn" })]).kind, "ambiguous")
  assert.equal(decideMatch({ social: { kind: "instagram", id: "i9" } }, [cand({ id: "1", instagramId: "i9" }), cand({ id: "2", instagramId: "i9" })]).kind, "ambiguous")
})

test("Clés contradictoires : le numéro désigne A, l'e-mail désigne B → ambigu", () => {
  const a = cand({ id: "A", phone: "98123456" })
  const b = cand({ id: "B", email: "b@x.tn" })
  const r = decideMatch({ phone: "98123456", email: "b@x.tn" }, [a, b])
  assert.equal(r.kind, "ambiguous")
  if (r.kind === "ambiguous") {
    assert.deepEqual(r.candidateIds.sort(), ["A", "B"])
    assert.match(r.reason, /fiches différentes/)
  }
})

test("Une seule fiche mais une autre clé la contredit → ambigu ; clé absente de la fiche → fiche reprise", () => {
  const a = cand({ id: "A", phone: "98123456", email: "ancien@x.tn" })
  const conflict = decideMatch({ phone: "98123456", email: "nouveau@x.tn" }, [a])
  assert.equal(conflict.kind, "ambiguous")
  assert.equal(decideMatch({ phone: "98123456", email: "ancien@x.tn" }, [a]).kind, "unique")
  assert.deepEqual(decideMatch({ phone: "98123456", email: "nouveau@x.tn" }, [cand({ id: "B", phone: "98123456" })]), { kind: "unique", id: "B" }) // la fiche n'a pas d'e-mail : pas de contradiction
  const other = cand({ id: "C", email: "c@x.tn", phone: "22111222" })
  assert.equal(decideMatch({ phone: "98123456", email: "c@x.tn" }, [other]).kind, "ambiguous") // l'e-mail correspond mais le numéro est celui d'une autre personne
})

test("Doublon archivé : ignoré, la fiche active est reprise", () => {
  const active = cand({ id: "ACTIVE", phone: "98123456" })
  const archived = cand({ id: "ARCHIVEE", phone: "+216 98 123 456", archived: true, createdAt: new Date(2030, 0, 1) })
  assert.deepEqual(decideMatch({ phone: "98123456" }, [active, archived]), { kind: "unique", id: "ACTIVE" })
  assert.deepEqual(matchingCandidates({ phone: "98123456" }, [archived]), [])
  assert.deepEqual(decideMatch({ phone: "98123456" }, [archived]), { kind: "none" })
})

test("Identifiant social fourni : seule clé utilisée (comme avant)", () => {
  const byPhone = cand({ id: "P", phone: "98123456" })
  assert.deepEqual(decideMatch({ phone: "98123456", social: { kind: "messenger", id: "zzz" } }, [byPhone]), { kind: "none" })
})

test("Clés de verrou : stables quel que soit le format, triées, distinctes par espace", () => {
  assert.deepEqual(lockKeysFor("o1", { phone: "+216 98 123 456" }), lockKeysFor("o1", { phone: "98123456" }))
  const k = lockKeysFor("o1", { phone: "98123456", email: "A@x.tn" })
  assert.deepEqual(k, [...k].sort())
  assert.equal(k.length, 2)
  assert.notDeepEqual(lockKeysFor("o1", { phone: "98123456" }), lockKeysFor("o2", { phone: "98123456" }))
})

/** Fausse base : contacts en mémoire + verrou par clé qui imite le verrou consultatif (le suivant attend la fin du précédent). */
function fakeStore(withRealLock: boolean) {
  const contacts: Candidate[] = []
  const queues = new Map<string, Promise<unknown>>()
  const created: string[] = []
  const deps = {
    withLocks: async <TResult>(keys: string[], run: (ctx: null) => Promise<TResult>): Promise<TResult> => {
      if (!withRealLock) return run(null)
      // File d'attente par clé : on attend tous les verrous demandés, puis on exécute.
      const prev = Promise.all(keys.map((k) => queues.get(k) ?? Promise.resolve()))
      const done = prev.then(() => run(null))
      for (const k of keys) queues.set(k, done.catch(() => undefined))
      return done
    },
    find: async () => {
      await new Promise((r) => setTimeout(r, 5)) // le temps d'une requête
      return [...contacts]
    },
    create: async () => {
      await new Promise((r) => setTimeout(r, 5))
      const id = `contact-${contacts.length + 1}`
      contacts.push(cand({ id, phone: "+21698123456" }))
      created.push(id)
      return id
    },
  }
  return { deps, contacts, created }
}

test("Deux messages simultanés d'un nouveau numéro : une seule fiche créée", async () => {
  const { deps, contacts } = fakeStore(true)
  const [r1, r2] = await Promise.all([resolveOrCreate("o1", { phone: "+21698123456" }, deps), resolveOrCreate("o1", { phone: "98123456" }, deps)])
  assert.equal(contacts.length, 1)
  assert.deepEqual([r1.kind, r2.kind].sort(), ["created", "unique"])
  assert.equal(r1.kind === "ambiguous" ? "" : r1.id, r2.kind === "ambiguous" ? "" : r2.id) // les deux messages vont à la même fiche
})

test("Contre-épreuve : sans verrou, la même course crée deux fiches (le verrou est donc indispensable)", async () => {
  const { deps, contacts } = fakeStore(false)
  await Promise.all([resolveOrCreate("o1", { phone: "+21698123456" }, deps), resolveOrCreate("o1", { phone: "98123456" }, deps)])
  assert.equal(contacts.length, 2)
})

test("Cas ambigu : rien n'est créé et aucune fiche n'est choisie", async () => {
  const { deps, contacts, created } = fakeStore(true)
  contacts.push(cand({ id: "A", phone: "98123456" }), cand({ id: "B", phone: "+216 98 123 456" }))
  const r = await resolveOrCreate("o1", { phone: "98123456" }, deps)
  assert.equal(r.kind, "ambiguous")
  assert.deepEqual(created, [])
  assert.equal(contacts.length, 2)
})
