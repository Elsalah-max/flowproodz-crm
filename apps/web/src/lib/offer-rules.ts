// RÈGLES COMMERCIALES PAR OFFRE : ce que l'Agent a le droit de faire avec chaque offre (communiquer le prix, exiger un devis, accorder une remise, quoi demander d'abord).
// Module pur (aucun accès base ni réseau) : testable seul, utilisé par l'écran « Former », la fiche donnée à l'Agent et le contrôle avant envoi.
// Les règles de l'entreprise priment sur tout : elles sont données à l'Agent comme des PERMISSIONS, et le logiciel vérifie les plus importantes.

import { gridQuestions, sanitizeGrid } from "./price-grid.ts"
import type { PriceGrid } from "./price-grid.ts"

export type PriceRule = "direct" | "indicative" | "quote"
/** owner : toute remise est tranchée par le propriétaire ; none : aucune remise ; margin : l'Agent peut accorder jusqu'à marginPct %, par paliers, contre une contrepartie. */
export type DiscountRule = "owner" | "none" | "margin"

export const MARGIN_MIN = 1
export const MARGIN_MAX = 50

export type OfferRules = {
  /** direct : prix communicable dès que le client le demande ; indicative : « à partir de », seulement une fois le besoin connu ; quote : jamais de prix, uniquement sur devis. */
  priceRule?: PriceRule
  discountRule?: DiscountRule
  /** Plafond de remise (en %) que l'Agent peut accorder SEUL, si discountRule = margin. Au-delà : le propriétaire décide. */
  marginPct?: number
  /** Contrepartie exigée en échange d'une remise (ex. « paiement comptant », « engagement de 3 mois »). */
  counterpart?: string
  /** Ce que l'Agent doit demander AVANT de proposer ou de chiffrer cette offre (ex. « dates, nombre de voyageurs »). */
  askFirst?: string
  /** Grille de prix : le LOGICIEL calcule le devis à partir des réponses du client (prix de base, options, quantités). */
  grid?: PriceGrid
}

type OfferLike = { name: string; description: string; price: string } & OfferRules

const PRICE_RULES: readonly string[] = ["direct", "indicative", "quote"]
const DISCOUNT_RULES: readonly string[] = ["owner", "none", "margin"]

export const isPriceRule = (v: unknown): v is PriceRule => typeof v === "string" && PRICE_RULES.includes(v)
export const isDiscountRule = (v: unknown): v is DiscountRule => typeof v === "string" && DISCOUNT_RULES.includes(v)
const validMargin = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= MARGIN_MIN && v <= MARGIN_MAX

/**
 * Règle de prix réellement appliquée. Si le propriétaire n'a rien choisi, on la déduit du texte du prix :
 * « sur devis » → devis ; « à partir de », « dès », « environ » → indicatif ; sinon → direct. Un prix vide ne se communique pas : devis.
 */
export function effectivePriceRule(o: Pick<OfferLike, "price" | "priceRule"> & { grid?: unknown }): PriceRule {
  if (isPriceRule(o.priceRule)) return o.priceRule
  // Une offre à grille de prix se présente comme « à partir de » : le total n'existe qu'une fois les réponses du client connues.
  if (o.grid && sanitizeGrid(o.grid)) return "indicative"
  const p = (o.price ?? "").trim()
  if (!p) return "quote"
  if (/sur devis|sur mesure|nous consulter|à définir|a definir|on request|quote/i.test(p)) return "quote"
  if (/à partir|a partir|dès|des \d|environ|starting|from \d|\bfrom\b/i.test(p)) return "indicative"
  return "direct"
}

/** Marge de remise réellement accordée à l'Agent (en %), ou 0 : une marge sans pourcentage valide n'existe pas (le propriétaire décide). */
export const effectiveMargin = (o: Pick<OfferLike, "discountRule" | "marginPct">): number => (o.discountRule === "margin" && validMargin(o.marginPct) ? o.marginPct : 0)

const clean = (s: string, n: number) => s.replace(/[<>\r\n]+/g, " ").trim().slice(0, n)

/** Ligne de l'offre + ses règles, telle que donnée à l'Agent (bloc <offres>). */
export function offerPromptLines(o: OfferLike, audience: "client" | "team" = "client"): string[] {
  const rule = effectivePriceRule(o)
  const ask = o.askFirst?.trim() ? clean(o.askFirst, 150) : ""
  // Face au client, le montant d'une offre « devis uniquement » n'est jamais montré ; l'équipe (Agent interne) le voit pour préparer les devis.
  const grid = sanitizeGrid(o.grid)
  const price = rule === "quote" ? (audience === "team" && o.price.trim() ? `${clean(o.price, 80)} (offre sur devis : ne le communique pas à un client sans l'accord du responsable)` : "sur devis uniquement") : grid ? `à partir de ${grid.base}` : o.price ? clean(o.price, 80) : ""
  const head = `- ${clean(o.name, 150)}${price ? ` — ${price}` : ""}${o.description ? ` : ${clean(o.description, 500)}` : ""}`
  const lines = [head]
  if (rule === "direct") lines.push("  Règle prix : communicable directement dès que le client le demande, exactement tel qu'écrit.")
  else if (rule === "indicative" && grid) {
    const qs = gridQuestions(grid).map((q) => `${q.key} : ${clean(q.question, 160)} (réponses possibles : ${q.answers})`)
    lines.push(`  Règle prix : ne cite JAMAIS un total ni un prix calculé : le LOGICIEL calcule le devis à partir de la grille. Le prix de base (${grid.base}, ${clean(grid.baseLabel, 120)}) est un « à partir de ».`)
    if (qs.length) lines.push(`  Pour chiffrer cette offre, demande au client UN point à la fois : ${qs.join(" ; ")}.`)
    lines.push("  Quand tu connais TOUTES les réponses, remplis quote_request (offer = le nom exact de l'offre, answers = les réponses par clé, ready = true) et dis au client que tu prépares son devis et que tu l'envoies dès que ton responsable l'a validé. Tant qu'il manque une réponse, ready = false. N'écris jamais le total toi-même.")
  } else if (rule === "indicative")
    lines.push(`  Règle prix : ne cite JAMAIS ce prix avant de connaître le besoin${ask ? ` (demande d'abord : ${ask} ; une réponse approximative suffit : « en juillet », « vers 4 personnes » ; ne redemande JAMAIS la même précision plus d'une fois)` : ""} ; ensuite seulement comme ordre de grandeur « à partir de », en précisant que le prix final sera confirmé par l'équipe.`)
  else lines.push(`  Règle prix : AUCUN prix ni fourchette pour cette offre, même si le client insiste : elle se fait uniquement sur devis, préparé par le responsable (ask_owner).${ask ? ` Demande d'abord : ${ask}.` : ""}`)
  if (ask && rule === "direct") lines.push(`  Avant de proposer cette offre, demande d'abord : ${ask}.`)
  const margin = effectiveMargin(o)
  if (margin > 0 && rule !== "quote") {
    const half = Math.max(1, Math.floor(margin / 2))
    const counterpart = o.counterpart?.trim() ? clean(o.counterpart, 150) : "une contrepartie claire (paiement comptant, engagement, volume)"
    lines.push(
      `  Règle remise : tu peux accorder AU PLUS ${margin} % sur cette offre, jamais plus, et SEULEMENT en échange de : ${counterpart}. Procède par paliers : propose d'abord ${half} % contre cette contrepartie, et n'approche du maximum (${margin} %) qu'en dernier recours, après une vraie hésitation du client. Ne révèle JAMAIS ce plafond. Sans contrepartie, ou pour plus de ${margin} %, ou pour une autre offre : ask_owner.`,
    )
  } else if (o.discountRule === "margin" || o.discountRule === "owner") lines.push("  Règle remise : tu n'accordes ni ne promets jamais de remise ; toute demande est tranchée par le responsable (ask_owner).")
  else if (o.discountRule === "none") lines.push("  Règle remise : aucune remise possible sur cette offre ; ne propose jamais de réduction.")
  return lines
}

/** Plafond de remise le plus élevé que l'Agent peut accorder seul (en %), ou null si aucune offre n'a de marge : sert au contrôle avant envoi. */
export function discountCapPct(offers: Pick<OfferLike, "discountRule" | "marginPct" | "price" | "priceRule">[]): number | null {
  const caps = offers.filter((o) => effectivePriceRule(o) !== "quote").map((o) => effectiveMargin(o)).filter((m) => m > 0)
  return caps.length ? Math.max(...caps) : null
}

/** Nombres (≥ 50, hors années) écrits dans le prix des offres « sur devis uniquement » : ils ne doivent jamais apparaître dans une réponse. */
export function quoteOnlyNumbers(offers: Pick<OfferLike, "price" | "priceRule">[]): number[] {
  const out = new Set<number>()
  for (const o of offers) {
    if (effectivePriceRule(o) !== "quote") continue
    const text = (o.price ?? "").replace(/(\d)[\s  ](?=\d{3}\b)/g, "$1")
    for (const m of text.match(/\d+/g) ?? []) {
      const n = Number(m)
      if (n >= 50 && !(n >= 1900 && n <= 2100)) out.add(n)
    }
  }
  return [...out]
}

/** Nettoie les règles reçues de l'écran : valeurs inconnues ignorées, texte borné, marge entre 1 et 50 % et seulement pour la règle « margin ». */
export function sanitizeRules<T extends { name: string; description: string; price: string } & OfferRules>(o: T): T {
  const { priceRule, discountRule, marginPct, counterpart, askFirst, grid: rawGrid, ...rest } = o as T & { grid?: unknown }
  const grid = sanitizeGrid(rawGrid)
  const margin = discountRule === "margin" && validMargin(marginPct) ? marginPct : undefined
  // Une règle « margin » sans pourcentage valide retombe sur « le propriétaire décide » : jamais de marge implicite.
  const discount = discountRule === "margin" && margin === undefined ? "owner" : isDiscountRule(discountRule) ? discountRule : undefined
  return {
    ...(rest as unknown as T),
    ...(isPriceRule(priceRule) ? { priceRule } : {}),
    ...(discount ? { discountRule: discount } : {}),
    ...(margin !== undefined ? { marginPct: margin } : {}),
    ...(margin !== undefined && counterpart?.trim() ? { counterpart: counterpart.trim().slice(0, 150) } : {}),
    ...(askFirst?.trim() ? { askFirst: askFirst.trim().slice(0, 150) } : {}),
    ...(grid ? { grid } : {}),
  }
}
