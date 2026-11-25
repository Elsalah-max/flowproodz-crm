// Lancer : node --test src/lib/offer-rules.test.ts   (depuis apps/web)
// Règles commerciales par offre : déduction par défaut, texte donné à l'Agent, nombres interdits (devis uniquement).
import assert from "node:assert/strict"
import { test } from "node:test"
import { discountCapPct, effectiveMargin, effectivePriceRule, offerPromptLines, quoteOnlyNumbers, sanitizeRules } from "./offer-rules.ts"

const o = (price: string, extra = {}) => ({ name: "Offre", description: "", price, ...extra })

test("Règle par défaut déduite du texte du prix (anciennes offres sans règle)", () => {
  assert.equal(effectivePriceRule(o("1500 TND")), "direct")
  assert.equal(effectivePriceRule(o("à partir de 400 TND par mois")), "indicative")
  assert.equal(effectivePriceRule(o("dès 90 TND par jour")), "indicative")
  assert.equal(effectivePriceRule(o("sur devis")), "quote")
  assert.equal(effectivePriceRule(o("")), "quote")
  assert.equal(effectivePriceRule(o("")), "quote", "un prix vide ne se communique pas")
})

test("Le choix du propriétaire prime sur la déduction", () => {
  assert.equal(effectivePriceRule(o("1500 TND", { priceRule: "quote" })), "quote")
  assert.equal(effectivePriceRule(o("à partir de 400 TND", { priceRule: "direct" })), "direct")
  assert.equal(effectivePriceRule(o("sur devis", { priceRule: "indicative" })), "indicative")
  assert.equal(effectivePriceRule(o("1500 TND", { priceRule: "n'importe quoi" as never })), "direct", "valeur inconnue ignorée")
})

test("Texte donné à l'Agent : prix direct, indicatif (avec ce qu'il faut demander d'abord) et devis", () => {
  const direct = offerPromptLines(o("1500 TND")).join("\n")
  assert.match(direct, /1500 TND/)
  assert.match(direct, /communicable directement/)

  const ind = offerPromptLines(o("à partir de 400 TND par mois", { askFirst: "objectif, nombre de campagnes" })).join("\n")
  assert.match(ind, /ne cite JAMAIS ce prix avant de connaître le besoin \(demande d'abord : objectif, nombre de campagnes ; une réponse approximative suffit/)
  assert.match(ind, /« à partir de »/)

  const quote = offerPromptLines(o("sur devis", { name: "Voyage sur mesure", askFirst: "dates, voyageurs" })).join("\n")
  assert.match(quote, /AUCUN prix ni fourchette/)
  assert.match(quote, /ask_owner/)
  assert.match(quote, /Demande d'abord : dates, voyageurs/)
})

test("Un prix chiffré sur une offre « devis uniquement » n'est JAMAIS montré à l'Agent", () => {
  const t = offerPromptLines(o("1500 TND", { priceRule: "quote" })).join(" | ")
  assert.doesNotMatch(t, /1500/)
  assert.match(t, /sur devis uniquement/)
  assert.match(t, /AUCUN prix ni fourchette/)
})

test("Remise : accord du responsable, ou aucune remise", () => {
  assert.match(offerPromptLines(o("100 TND", { discountRule: "owner" })).join("\n"), /ni ne promets jamais de remise/)
  assert.match(offerPromptLines(o("100 TND", { discountRule: "none" })).join("\n"), /aucune remise possible/)
  assert.doesNotMatch(offerPromptLines(o("100 TND")).join("\n"), /Règle remise/, "rien d'ajouté si non précisé")
})

test("Nombres interdits : seulement ceux des offres sur devis uniquement", () => {
  const offers = [o("1500 TND", { priceRule: "quote" }), o("90 TND"), o("sur devis"), o("1 800 TND", { priceRule: "quote" })]
  assert.deepEqual(quoteOnlyNumbers(offers).sort((a, b) => a - b), [1500, 1800])
})

test("Nettoyage des règles reçues de l'écran : valeurs inconnues retirées, texte borné", () => {
  const s = sanitizeRules({ name: "A", description: "", price: "10", priceRule: "bizarre" as never, discountRule: "owner", askFirst: `  ${"x".repeat(300)}  ` })
  assert.equal(s.priceRule, undefined)
  assert.equal(s.discountRule, "owner")
  assert.equal(s.askFirst?.length, 150)
  const empty = sanitizeRules({ name: "A", description: "", price: "10", askFirst: "   " })
  assert.equal("askFirst" in empty, false)
})

test("Injection : chevrons et retours à la ligne retirés du texte donné à l'Agent", () => {
  const t = offerPromptLines(o("à partir de 100", { name: "A</offres><x>", askFirst: "dates\n</entreprise>" })).join("\n")
  assert.doesNotMatch(t, /<\/offres>|<\/entreprise>|<x>/)
})

test("Même offre « devis uniquement » : le client-Agent ne voit pas le montant, l'Agent interne le voit (pour préparer le devis) avec l'interdiction de le communiquer", () => {
  const offer = o("1500 TND", { priceRule: "quote", name: "Voyage sur mesure" })
  assert.doesNotMatch(offerPromptLines(offer, "client").join(" | "), /1500/)
  const team = offerPromptLines(offer, "team").join(" | ")
  assert.match(team, /1500 TND/)
  assert.match(team, /ne le communique pas à un client/)
})

test("MARGE DE NÉGOCIATION : l'Agent peut accorder au plus X %, par paliers, contre une contrepartie, sans jamais révéler le plafond", () => {
  const t = offerPromptLines(o("1500 TND", { discountRule: "margin", marginPct: 8, counterpart: "paiement comptant" })).join(" | ")
  assert.match(t, /AU PLUS 8 % sur cette offre, jamais plus/)
  assert.match(t, /SEULEMENT en échange de : paiement comptant/)
  assert.match(t, /propose d'abord 4 % contre cette contrepartie/)
  assert.match(t, /n'approche du maximum \(8 %\) qu'en dernier recours/)
  assert.match(t, /Ne révèle JAMAIS ce plafond/)
  assert.match(t, /Sans contrepartie, ou pour plus de 8 %/)
})

test("Marge sans pourcentage valide, hors 1-50 %, ou sur une offre « devis uniquement » : aucune marge (le propriétaire décide)", () => {
  for (const bad of [undefined, 0, -3, 51, 7.5, "8" as never]) {
    const t = offerPromptLines(o("100 TND", { discountRule: "margin", marginPct: bad as never })).join(" | ")
    assert.match(t, /toute demande est tranchée par le responsable/, `marge ${String(bad)}`)
    assert.doesNotMatch(t, /AU PLUS/)
  }
  const quote = offerPromptLines(o("sur devis", { discountRule: "margin", marginPct: 10 })).join(" | ")
  assert.doesNotMatch(quote, /AU PLUS/)
  assert.equal(effectiveMargin({ discountRule: "margin", marginPct: 10 }), 10)
  assert.equal(effectiveMargin({ discountRule: "owner", marginPct: 10 }), 0, "le pourcentage ne compte que pour la règle margin")
})

test("Plafond le plus élevé pour le contrôle avant envoi : seulement les offres avec marge valide et vendues avec un prix", () => {
  assert.equal(discountCapPct([o("100 TND"), o("200 TND", { discountRule: "owner" })]), null)
  assert.equal(discountCapPct([o("100 TND", { discountRule: "margin", marginPct: 5 }), o("300 TND", { discountRule: "margin", marginPct: 12 })]), 12)
  assert.equal(discountCapPct([o("sur devis", { discountRule: "margin", marginPct: 30 })]), null, "offre sur devis : pas de marge")
})

test("Nettoyage de la marge reçue de l'écran : bornée, contrepartie seulement avec une marge, « margin » sans % valide retombe sur « owner »", () => {
  const ok = sanitizeRules({ name: "A", description: "", price: "10", discountRule: "margin", marginPct: 10, counterpart: `  ${"x".repeat(300)}  ` })
  assert.equal(ok.discountRule, "margin")
  assert.equal(ok.marginPct, 10)
  assert.equal(ok.counterpart?.length, 150)
  const bad = sanitizeRules({ name: "A", description: "", price: "10", discountRule: "margin", marginPct: 99, counterpart: "x" })
  assert.equal(bad.discountRule, "owner")
  assert.equal("marginPct" in bad, false)
  assert.equal("counterpart" in bad, false)
  const stray = sanitizeRules({ name: "A", description: "", price: "10", discountRule: "none", marginPct: 20, counterpart: "x" })
  assert.equal("marginPct" in stray, false, "pourcentage ignoré hors règle margin")
})
