// Lancer : node --test src/server/ad-conversions-core.test.ts   (depuis apps/web)
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { adClickFrom, eventId, googleCsv, googleTime, metaEvent, metaIdentifiable, normEmail, normPhone } from "./ad-conversions-core.ts"

const sha = (v: string) => createHash("sha256").update(v).digest("hex")
const won = { dealId: "d1", kind: "won" as const, occurredAt: new Date("2026-11-20T09:30:00Z"), value: 1250.5, currency: "TND" }
const qualified = { ...won, kind: "qualified" as const }

test("Normalisation : e-mail en minuscules, téléphone tunisien à 8 chiffres complété par 216, rien d'invalide", () => {
  assert.equal(normEmail("  Karim@Exemple.TN "), "karim@exemple.tn")
  assert.equal(normEmail("pas-un-mail"), "")
  assert.equal(normPhone("97 809 317"), "21697809317")
  assert.equal(normPhone("+216 97 809 317"), "21697809317")
  assert.equal(normPhone("0033 6 12 34 56 78"), "33612345678")
  assert.equal(normPhone("123"), "")
})

test("Événement Meta : vente = Purchase avec montant ; qualifié = QualifiedLead sans montant ; données HACHÉES ; lead_id et fbc", () => {
  const e = metaEvent(won, { email: "Karim@Exemple.tn", phone: "97809317", firstName: "Karîm", lastName: "Ben Ali", country: "TN", adClick: { fbclid: "IwAR123abc", at: "2026-11-18T10:00:00Z" } }, "123456789012")
  assert.equal(e.event_name, "Purchase")
  assert.equal(e.action_source, "system_generated")
  assert.equal(e.event_time, Math.floor(won.occurredAt.getTime() / 1000))
  assert.equal(e.event_id, "flowproodz-won-d1")
  assert.deepEqual(e.user_data.em, [sha("karim@exemple.tn")])
  assert.deepEqual(e.user_data.ph, [sha("21697809317")])
  assert.deepEqual(e.user_data.fn, [sha("karim")])
  assert.deepEqual(e.user_data.ln, [sha("benali")])
  assert.deepEqual(e.user_data.country, [sha("tn")])
  assert.equal(e.user_data.lead_id, 123456789012)
  assert.equal(e.user_data.fbc, `fb.1.${Date.parse("2026-11-18T10:00:00Z")}.IwAR123abc`)
  assert.deepEqual(e.custom_data, { event_source: "crm", lead_event_source: "Flowproodz CRM", value: 1250.5, currency: "TND" })
  assert.ok(!JSON.stringify(e).includes("karim@"), "aucune donnée personnelle en clair")
  const q = metaEvent(qualified, { email: "a@b.tn" })
  assert.equal(q.event_name, "QualifiedLead")
  assert.equal(q.custom_data.value, undefined)
  assert.notEqual(eventId(won), eventId(qualified))
})

test("Contact non identifiable par Meta : pas d'envoi", () => {
  assert.equal(metaIdentifiable({}), false)
  assert.equal(metaIdentifiable({ email: "a@b.tn" }), true)
  assert.equal(metaIdentifiable({}, "123456"), true)
  assert.equal(metaIdentifiable({ adClick: { fbclid: "IwAR1234" } }), true)
})

test("Fichier Google Ads : en-tête, heure de Tunis, une ligne par gclid valide, valeurs, guillemets si besoin", () => {
  assert.equal(googleTime(new Date("2026-11-20T09:30:00Z")), "2026-11-20 10:30:00")
  const csv = googleCsv(
    [
      { row: won, gclid: "Cj0KCQiA_abc-123XYZ" },
      { row: qualified, gclid: "Cj0KCQiA_abc-123XYZ" },
      { row: won, gclid: null },
      { row: won, gclid: "bad gclid!" },
    ],
    { won: "Vente, CRM", qualified: "Prospect qualifié CRM" },
  )
  const lines = csv.trim().split("\r\n")
  assert.equal(lines[0], "Parameters:TimeZone=+0100")
  assert.equal(lines[1], "Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency")
  assert.equal(lines.length, 4, "seulement les lignes avec un gclid valide")
  assert.equal(lines[2], 'Cj0KCQiA_abc-123XYZ,"Vente, CRM",2026-11-20 10:30:00,1250.5,TND')
  assert.equal(lines[3], "Cj0KCQiA_abc-123XYZ,Prospect qualifié CRM,2026-11-20 10:30:00,0,TND")
})

test("Identifiants de clic : gardés seulement s'ils sont plausibles", () => {
  const at = new Date("2026-11-26T08:00:00Z")
  assert.deepEqual(adClickFrom({ gclid: "Cj0KCQiA_abc", fbclid: "" }, at), { gclid: "Cj0KCQiA_abc", at: at.toISOString() })
  assert.equal(adClickFrom({ gclid: "x" }), null)
  assert.equal(adClickFrom({ gclid: "<script>alert(1)</script>" }), null)
})
