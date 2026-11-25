// Lancer : node --test src/lib/appointments.test.ts   (depuis apps/web)
// Rendez-vous : lecture des horaires, créneaux libres, heure de Tunis, évitement des rendez-vous existants, identifiants, modes, lien visio.
import assert from "node:assert/strict"
import { test } from "node:test"
import { apptConfigFrom, computeSlots, fromSlotId, isBookable, parseHours, parseModes, slotId, slotLabel, visioLink } from "./appointments.ts"

// Mercredi 25/11/2026 à 08h00 heure de Tunis = 07:00 UTC.
const NOW = new Date("2026-11-25T07:00:00Z")
const H = parseHours("Lun-Sam 09:00-12:00 / 14:00-17:00 ; Dim fermé")!

test("Horaires : « Lun-Sam 09:00-12:00 / 14:00-17:00 ; Dim fermé »", () => {
  assert.deepEqual(H[1], [{ start: 540, end: 720 }, { start: 840, end: 1020 }])
  assert.deepEqual(H[6], [{ start: 540, end: 720 }, { start: 840, end: 1020 }])
  assert.deepEqual(H[0], [], "dimanche fermé")
})

test("Autres écritures : « Lundi au vendredi 9h-18h », jours séparés, une seule plage, « 9h30 », sans jour = lundi-vendredi", () => {
  assert.deepEqual(parseHours("Lundi au vendredi 9h-18h")![3], [{ start: 540, end: 1080 }])
  assert.deepEqual(parseHours("Lundi au vendredi 9h-18h")![6], [])
  const g = parseHours("Mar, Jeu 10h30-12h")!
  assert.deepEqual(g[2], [{ start: 630, end: 720 }])
  assert.deepEqual(g[1], [])
  assert.deepEqual(parseHours("09:00-17:00")![5], [{ start: 540, end: 1020 }])
  assert.deepEqual(parseHours("09:00-17:00")![6], [])
  assert.deepEqual(parseHours("Ven-Lun 10:00-16:00")![0], [{ start: 600, end: 960 }], "plage de jours qui passe le week-end")
})

test("Horaires inexploitables : refusés (l'Agent ne propose alors aucun créneau)", () => {
  for (const bad of ["", null, undefined, "Tous les jours quand vous voulez", "fermé", "17:00-09:00", "abc"]) assert.equal(parseHours(bad as never), null, String(bad))
})

test("Identifiant de créneau = heure de Tunis sur 12 chiffres, reproductible dans les deux sens ; étiquette lisible", () => {
  const d = new Date("2026-11-26T09:00:00Z") // 10h00 à Tunis
  assert.equal(slotId(d), "202611261000")
  assert.equal(fromSlotId("202611261000")?.toISOString(), d.toISOString())
  assert.equal(slotLabel(d), "jeudi 26/11 à 10h00")
  for (const bad of ["", "abc", "2026112610", "202613261000", "202611261099", "20261126100000"]) assert.equal(fromSlotId(bad), null, bad)
})

test("Créneaux proposés : le premier créneau libre de chacun des prochains jours ouverts (variété), jamais le dimanche, jamais dans le passé", () => {
  const s = computeSlots({ hours: H, durationMin: 30, busy: [], now: NOW, count: 3 })
  assert.equal(s.length, 3)
  assert.deepEqual(s.map((x) => x.label), ["mercredi 25/11 à 10h00", "jeudi 26/11 à 09h00", "vendredi 27/11 à 09h00"])
  const sunday = computeSlots({ hours: H, durationMin: 30, busy: [], now: new Date("2026-11-28T12:00:00Z"), count: 3 })
  assert.ok(sunday.every((x) => !x.label.startsWith("dimanche")))
  assert.ok(s.every((x) => x.start.getTime() >= NOW.getTime() + 120 * 60_000), "au moins 2 h de délai de prévenance")
})

test("Un rendez-vous déjà pris n'est JAMAIS proposé ; deux rendez-vous ne se chevauchent pas", () => {
  const busy = [{ start: new Date("2026-11-25T09:00:00Z") }, { start: new Date("2026-11-26T08:00:00Z") }] // mer 10h00 et jeu 09h00 (Tunis)
  const s = computeSlots({ hours: H, durationMin: 30, busy, now: NOW, count: 3 })
  assert.ok(!s.some((x) => x.id === "202611251000" || x.id === "202611260900"))
  assert.equal(s[0].label, "mercredi 25/11 à 10h30")
  assert.equal(isBookable(new Date("2026-11-25T09:15:00Z"), { hours: H, durationMin: 30, busy, now: NOW }), false, "hors grille")
  assert.equal(isBookable(new Date("2026-11-25T09:00:00Z"), { hours: H, durationMin: 30, busy, now: NOW }), false, "déjà pris")
  assert.equal(isBookable(new Date("2026-11-25T09:30:00Z"), { hours: H, durationMin: 30, busy, now: NOW }), true)
})

test("Hors horaires, pause déjeuner, dimanche, trop proche, passé : non réservables", () => {
  const ok = (iso: string) => isBookable(new Date(iso), { hours: H, durationMin: 30, busy: [], now: NOW })
  assert.equal(ok("2026-11-26T07:00:00Z"), false, "08h00 Tunis : avant l'ouverture")
  assert.equal(ok("2026-11-26T11:30:00Z"), false, "12h30 : pause")
  assert.equal(ok("2026-11-26T16:00:00Z"), false, "17h00 : après la fermeture")
  assert.equal(ok("2026-11-29T09:00:00Z"), false, "dimanche")
  assert.equal(ok("2026-11-25T07:30:00Z"), false, "moins de 2 h de délai")
  assert.equal(ok("2026-11-24T09:00:00Z"), false, "passé")
  assert.equal(ok("2026-11-26T09:00:00Z"), true)
  assert.equal(ok("2026-11-26T15:30:00Z"), true, "16h30 : dernier créneau de 30 min avant 17h")
})

test("Modes : « sur place » seulement avec une adresse ; défaut visio + téléphone", () => {
  assert.deepEqual(parseModes("visio, sur place, téléphone", true), ["visio", "telephone", "sur_place"])
  assert.deepEqual(parseModes("visio, sur place", false), ["visio"], "pas d'adresse : pas de sur place")
  assert.deepEqual(parseModes("", false), ["visio", "telephone"])
  assert.deepEqual(parseModes("", true), ["visio", "telephone", "sur_place"])
})

test("Réglages lus dans les réponses de la fiche : durée bornée, lien https seulement, adresse nettoyée ; pas d'horaires = pas de rendez-vous", () => {
  const cfg = apptConfigFrom({ appt_hours: "Lun-Ven 09:00-17:00", appt_duration: "45 min", appt_modes: "visio, sur place", appt_link: "https://meet.google.com/abc-defg-hij", appt_address: "12 rue de la Liberté\n<b>Tunis</b>" })!
  assert.equal(cfg.durationMin, 45)
  assert.equal(cfg.link, "https://meet.google.com/abc-defg-hij")
  assert.doesNotMatch(cfg.address!, /[<>\n]/)
  assert.deepEqual(cfg.modes, ["visio", "sur_place"])
  assert.equal(apptConfigFrom({ appt_hours: "Lun-Ven 09:00-17:00", appt_duration: "5" })!.durationMin, 30, "durée aberrante : 30 min")
  assert.equal(apptConfigFrom({ appt_hours: "Lun-Ven 09:00-17:00", appt_link: "javascript:alert(1)" })!.link, null, "lien non https refusé")
  assert.equal(apptConfigFrom({}), null)
  assert.equal(apptConfigFrom(null), null)
})

test("Lien visio : le lien permanent du propriétaire s'il existe, sinon un lien Jitsi unique par rendez-vous", () => {
  assert.equal(visioLink({ link: "https://meet.google.com/abc" }, "Proodz", "x"), "https://meet.google.com/abc")
  const a = visioLink({ link: null }, "Atelier Maison !", "ab-12-CD")
  assert.match(a, /^https:\/\/meet\.jit\.si\/atelier-maison-ab12cd$/)
  assert.notEqual(a, visioLink({ link: null }, "Atelier Maison !", "zz-99"))
})
