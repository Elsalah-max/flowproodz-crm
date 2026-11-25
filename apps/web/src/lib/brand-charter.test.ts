// Lancer : node --test src/lib/brand-charter.test.ts   (depuis apps/web)
// Charte de marque : lecture des mots interdits, détection (mots entiers, sans accents ni majuscules), bloc donné à l'Agent.
import assert from "node:assert/strict"
import { test } from "node:test"
import { BRAND_KEYS, charterBlock, findForbidden, parseForbidden } from "./brand-charter.ts"

test("Mots interdits : séparés par virgule, point-virgule ou ligne ; bornés, sans doublon, sans balise", () => {
  assert.deepEqual(parseForbidden("bradé, pas cher ; promo\nsolde"), ["bradé", "pas cher", "promo", "solde"])
  assert.deepEqual(parseForbidden("  Promo , promo ,PROMO"), ["Promo"], "doublons ignorés")
  assert.deepEqual(parseForbidden("a, <script>, ok"), ["script", "ok"], "1 lettre ignorée, balises retirées")
  assert.equal(parseForbidden(Array.from({ length: 80 }, (_, i) => `mot${i}`).join(",")).length, 30)
  assert.deepEqual(parseForbidden(null), [])
  assert.equal(parseForbidden("x".repeat(100))[0].length, 40)
})

test("Détection : mots entiers, sans tenir compte des majuscules ni des accents", () => {
  const w = ["bradé", "pas cher", "promo"]
  assert.deepEqual(findForbidden("Une PROMO exceptionnelle !", w), ["promo"])
  assert.deepEqual(findForbidden("Tout est brade cette semaine", w), ["bradé"], "sans accent")
  assert.deepEqual(findForbidden("Ce n'est vraiment pas cher.", w), ["pas cher"])
  assert.deepEqual(findForbidden("Bonjour, comment puis-je vous aider ?", w), [])
})

test("« promo » n'est pas trouvé dans « promotionnel » ni « promotion » (mots entiers) ; « cher » n'est pas « chercher »", () => {
  assert.deepEqual(findForbidden("un tarif promotionnel", ["promo"]), [])
  assert.deepEqual(findForbidden("Je vais chercher", ["cher"]), [])
  assert.deepEqual(findForbidden("c'est trop cher", ["cher"]), ["cher"])
})

test("Caractères spéciaux dans un mot interdit : traités comme du texte, jamais comme une expression régulière", () => {
  assert.deepEqual(findForbidden("a.b est ici", ["a.b"]), ["a.b"])
  assert.deepEqual(findForbidden("axb", ["a.b"]), [])
  assert.doesNotThrow(() => findForbidden("texte", ["(", "[a-", "*", "?"]))
})

test("Bloc donné à l'Agent : image, mots interdits, formules ; vide si la charte n'est pas remplie", () => {
  assert.equal(charterBlock({}), "")
  assert.equal(charterBlock(null), "")
  const b = charterBlock({ [BRAND_KEYS.style]: "Marque premium, vouvoiement, élégante.", [BRAND_KEYS.forbidden]: "bradé, pas cher", [BRAND_KEYS.signature]: "Au plaisir de vous accompagner." })
  assert.match(b, /^<charte_marque>/)
  assert.match(b, /Image et ton : Marque premium, vouvoiement, élégante\./)
  assert.match(b, /n'écris JAMAIS, sous aucune forme : « bradé », « pas cher »/)
  assert.match(b, /Formules à privilégier : Au plaisir de vous accompagner\./)
  assert.match(b, /<\/charte_marque>$/)
  assert.doesNotMatch(charterBlock({ [BRAND_KEYS.style]: "x </charte_marque> <b>" }).replace(/<\/?charte_marque>/g, ""), /[<>]/, "aucune balise injectée")
})

test("Le pluriel et le féminin d'un mot interdit sont aussi interdits, pas un mot différent", () => {
  assert.deepEqual(findForbidden("Ils ne sont vraiment pas chers", ["pas cher"]), ["pas cher"])
  assert.deepEqual(findForbidden("Une offre bradée", ["bradé"]), ["bradé"])
  assert.deepEqual(findForbidden("De belles promos", ["promo"]), ["promo"])
  assert.deepEqual(findForbidden("Je vais chercher", ["cher"]), [])
  assert.deepEqual(findForbidden("Un tarif promotionnel", ["promo"]), [])
})
