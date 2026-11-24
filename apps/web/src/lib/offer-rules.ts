// RÈGLES COMMERCIALES PAR OFFRE : ce que l'Agent a le droit de faire avec chaque offre (communiquer le prix, exiger un devis, accorder une remise, quoi demander d'abord).
// Module pur (aucun accès base ni réseau) : testable seul, utilisé par l'écran « Former », la fiche donnée à l'Agent et le contrôle avant envoi.
// Les règles de l'entreprise priment sur tout : elles sont données à l'Agent comme des PERMISSIONS, et le logiciel vérifie les plus importantes.

export type PriceRule = "direct" | "indicative" | "quote"
export type DiscountRule = "owner" | "none"

export type OfferRules = {
  /** direct : prix communicable dès que le client le demande ; indicative : « à partir de », seulement une fois le besoin connu ; quote : jamais de prix, uniquement sur devis. */
  priceRule?: PriceRule
  /** owner : toute remise est tranchée par le propriétaire ; none : aucune remise possible. Absent : règle générale (propriétaire). */
  discountRule?: DiscountRule
  /** Ce que l'Agent doit demander AVANT de proposer ou de chiffrer cette offre (ex. « dates, nombre de voyageurs »). */
  askFirst?: string
}

type OfferLike = { name: string; description: string; price: string } & OfferRules

const PRICE_RULES: readonly string[] = ["direct", "indicative", "quote"]
const DISCOUNT_RULES: readonly string[] = ["owner", "none"]

export const isPriceRule = (v: unknown): v is PriceRule => typeof v === "string" && PRICE_RULES.includes(v)
export const isDiscountRule = (v: unknown): v is DiscountRule => typeof v === "string" && DISCOUNT_RULES.includes(v)

/**
 * Règle de prix réellement appliquée. Si le propriétaire n'a rien choisi, on la déduit du texte du prix :
 * « sur devis » → devis ; « à partir de », « dès », « environ » → indicatif ; sinon → direct. Un prix vide ne se communique pas : devis.
 */
export function effectivePriceRule(o: Pick<OfferLike, "price" | "priceRule">): PriceRule {
  if (isPriceRule(o.priceRule)) return o.priceRule
  const p = (o.price ?? "").trim()
  if (!p) return "quote"
  if (/sur devis|sur mesure|nous consulter|à définir|a definir|on request|quote/i.test(p)) return "quote"
  if (/à partir|a partir|dès|des \d|environ|starting|from \d|\bfrom\b/i.test(p)) return "indicative"
  return "direct"
}

const clean = (s: string, n: number) => s.replace(/[<>\r\n]+/g, " ").trim().slice(0, n)

/** Ligne de l'offre + ses règles, telle que donnée à l'Agent (bloc <offres>). */
export function offerPromptLines(o: OfferLike, audience: "client" | "team" = "client"): string[] {
  const rule = effectivePriceRule(o)
  const ask = o.askFirst?.trim() ? clean(o.askFirst, 150) : ""
  // Face au client, le montant d'une offre « devis uniquement » n'est jamais montré ; l'équipe (Agent interne) le voit pour préparer les devis.
  const price = rule === "quote" ? (audience === "team" && o.price.trim() ? `${clean(o.price, 80)} (offre sur devis : ne le communique pas à un client sans l'accord du responsable)` : "sur devis uniquement") : o.price ? clean(o.price, 80) : ""
  const head = `- ${clean(o.name, 150)}${price ? ` — ${price}` : ""}${o.description ? ` : ${clean(o.description, 500)}` : ""}`
  const lines = [head]
  if (rule === "direct") lines.push("  Règle prix : communicable directement dès que le client le demande, exactement tel qu'écrit.")
  else if (rule === "indicative")
    lines.push(`  Règle prix : ne cite JAMAIS ce prix avant de connaître le besoin${ask ? ` (demande d'abord : ${ask})` : ""} ; ensuite seulement comme ordre de grandeur « à partir de », en précisant que le prix final sera confirmé par l'équipe.`)
  else lines.push(`  Règle prix : AUCUN prix ni fourchette pour cette offre, même si le client insiste : elle se fait uniquement sur devis, préparé par le responsable (ask_owner).${ask ? ` Demande d'abord : ${ask}.` : ""}`)
  if (ask && rule === "direct") lines.push(`  Avant de proposer cette offre, demande d'abord : ${ask}.`)
  if (o.discountRule === "owner") lines.push("  Règle remise : tu n'accordes ni ne promets jamais de remise ; toute demande est tranchée par le responsable (ask_owner).")
  else if (o.discountRule === "none") lines.push("  Règle remise : aucune remise possible sur cette offre ; ne propose jamais de réduction.")
  return lines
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

/** Nettoie les règles reçues de l'écran : valeurs inconnues ignorées, texte borné. */
export function sanitizeRules<T extends { name: string; description: string; price: string } & OfferRules>(o: T): T {
  const { priceRule, discountRule, askFirst, ...rest } = o
  return {
    ...(rest as unknown as T),
    ...(isPriceRule(priceRule) ? { priceRule } : {}),
    ...(isDiscountRule(discountRule) ? { discountRule } : {}),
    ...(askFirst?.trim() ? { askFirst: askFirst.trim().slice(0, 150) } : {}),
  }
}
