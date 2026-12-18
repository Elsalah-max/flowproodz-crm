// Seuls les ordres complets et chiffrés sont exécutables. Une citation ou une question ne suffit pas.
const commands = [
  /^(?:fixe|passe|mets|change) le prix de (?:l'offre )?(.+?)(?: de (\d+))? (?:à|a) (\d+) (?:dt|tnd|dinars?)$/iu,
  /^(?:on a (?:augmenté|baissé|passé) notre offre|notre offre passe|le prix de notre offre passe)(?: de (\d+))? à (\d+) (?:dt|tnd|dinars?)$/iu,
  /^le prix de l'offre (.+?) passe(?: de (\d+))? à (\d+) (?:dt|tnd|dinars?)$/iu,
  /^set the price of (.+?)(?: from (\d+))? to (\d+) (?:dt|tnd)$/iu,
  /^baddel soum (.+?)(?: men (\d+))? l (\d+) (?:dt|tnd)$/iu,
  /^بدّ?ل (?:سعر|سوم) (.+?)(?: من (\d+))? (?:إلى|الى|ل) (\d+) (?:دينار|دنانير|دت)$/u,
]

export function priceCommand(text: string) {
  const s = text.trim().replaceAll("’", "'").replace(/\s+/gu, " ").replace(/[.!]$/, "")
  if (s.length > 200 || /[?؟:;"«»]/.test(s)) return null
  for (const pattern of commands) {
    const m = s.match(pattern)
    if (!m) continue
    const name = m.length === 4 ? m[1]!.trim() : ""
    const amount = m.at(-1)!
    const before = m.at(-2)
    if (!/^[1-9]\d{0,6}$/.test(amount)) return null
    return { name, amount, before }
  }
  return null
}

type Offer = { name: string; price: string; grid?: unknown; priceRule?: string; askFirst?: string }
export function priceUpdate(offers: Offer[], cmd: NonNullable<ReturnType<typeof priceCommand>>) {
  const matches = offers.filter((o) => !cmd.name || o.name.trim().toLowerCase() === cmd.name.toLowerCase())
  if (matches.length !== 1) return null
  const offer = matches[0]!
  if (offer.grid || offer.priceRule === "quote" || !offer.name.trim()) return null
  const old = offer.price.trim().match(/^(\d+)(\s*(?:dt|tnd|dinars?|دينار)(?: par mois|\/mois| par an|\/an)?)$/iu)
  if (!old || (cmd.before && cmd.before !== old[1])) return null
  return { index: offers.indexOf(offer), offer, price: cmd.amount + old[2] }
}

export function simplePriceAnswer(text: string, offers: Offer[]) {
  if (offers.length !== 1) return null
  const o = offers[0]!
  if (o.priceRule !== "direct" || o.grid || o.askFirst?.trim() || !o.name.trim()) return null
  const price = o.price.trim().match(/^([1-9]\d{0,6})\s*(?:dt|tnd|dinars?|دينار)$/iu)?.[1]
  if (!price) return null
  const s = text.trim().replace(/[?؟!.]+$/u, "").trim()
  if (/^ب?قداش (?:العرض )?ال[اأ]ساسي[؟?،, ]*(?:جاوبني بالتونسي)?$/u.test(s) && /^(?:essentiel|basic|ال[اأ]ساسي)$/iu.test(o.name.trim())) return "سوم العرض الأساسي "+price+" دينار. تحب تعرف شنوة يشمل؟"
  if (/^(?:ب?قداش (?:سوم )?(?:العرض|العرض هذا|الoffre)|شنو[ةا] سوم العرض)$/iu.test(s)) return "سوم العرض "+price+" دينار. تحب نوضّحلك شنوة فيه؟"
  if (/^(?:b?9adech|b?9addech|b?kadech|b?qadd?ech) (?:soum )?(?:el |l')?offre$/iu.test(s)) return "Soum el offre "+price+" DT. T7eb nfasserlek chnowa fiha ?"
  if (/^(?:quel est le prix de l'offre|combien coûte l'offre|c'est combien l'offre)$/iu.test(s)) return "L’offre coûte "+price+" DT. Vous voulez le détail de ce qui est inclus ?"
  if (/^(?:how much is the offer|what is the price of the offer)$/iu.test(s)) return "The offer costs "+price+" DT. Would you like to know what’s included?"
  return null
}
