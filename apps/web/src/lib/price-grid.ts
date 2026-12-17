// GRILLE DE PRIX D'UNE OFFRE : la logique de prix du propriétaire (prix de base, options qui ajoutent un montant, quantités au-delà de l'inclus).
// C'est LE LOGICIEL qui calcule le devis à partir de cette grille et des réponses du client : le modèle ne fait jamais le calcul et n'écrit jamais un total.
// Module pur (aucun accès base ni réseau) : validation de la grille, questions à poser, calcul ligne par ligne.
//
// Exemple « site web pour une agence de voyage » : base 1200 TND (5 pages incluses) ; pages en plus 80 TND chacune ; paiement en ligne +300 ; site animé +400.

export type GridToggle = { type: "toggle"; key: string; label: string; question: string; price: number }
export type GridChoice = { type: "choice"; key: string; label: string; question: string; choices: { key: string; label: string; price: number }[] }
export type GridQuantity = { type: "quantity"; key: string; label: string; question: string; included: number; unitPrice: number; max: number }
export type GridOption = GridToggle | GridChoice | GridQuantity
export type PriceGrid = { base: number; baseLabel: string; options: GridOption[] }

export const GRID_LIMITS = { options: 12, choices: 8, amount: 10_000_000, quantity: 1000, text: 200 }

const clean = (s: unknown, n: number) => String(s ?? "").replace(/[<>\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n)
const money = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.replace(",", ".").replace(/\s/g, "")) : Number(v)
  return Number.isFinite(n) && n >= 0 && n <= GRID_LIMITS.amount ? Math.round(n * 1000) / 1000 : null
}
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim()
/** « Pages en plus » → « pages_en_plus » : identifiant stable, lisible, sans accent. */
export const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24)

/** Nettoie une grille reçue de l'écran : bornes, doublons de clés, valeurs négatives ou absurdes retirées. Une grille sans prix de base valide n'existe pas (null). */
export function sanitizeGrid(raw: unknown): PriceGrid | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const g = raw as { base?: unknown; baseLabel?: unknown; options?: unknown }
  const base = money(g.base)
  if (base === null) return null
  const options: GridOption[] = []
  const used = new Set<string>()
  const uniqueKey = (label: string, given: unknown) => {
    let k = slug(clean(given, 24)) || slug(label) || "option"
    let i = 2
    while (used.has(k)) k = `${k.slice(0, 20)}_${i++}`
    used.add(k)
    return k
  }
  for (const o of Array.isArray(g.options) ? g.options : []) {
    if (options.length >= GRID_LIMITS.options) break
    if (!o || typeof o !== "object") continue
    const x = o as Record<string, unknown>
    const label = clean(x.label, 80)
    if (!label) continue
    const question = clean(x.question, GRID_LIMITS.text) || `${label} ?`
    if (x.type === "toggle") {
      const price = money(x.price)
      if (price === null) continue
      options.push({ type: "toggle", key: uniqueKey(label, x.key), label, question, price })
    } else if (x.type === "choice") {
      const choices: GridChoice["choices"] = []
      const ck = new Set<string>()
      for (const c of Array.isArray(x.choices) ? x.choices : []) {
        if (choices.length >= GRID_LIMITS.choices || !c || typeof c !== "object") continue
        const cl = clean((c as { label?: unknown }).label, 60)
        const cp = money((c as { price?: unknown }).price)
        if (!cl || cp === null) continue
        let k = slug(cl) || "choix"
        let i = 2
        while (ck.has(k)) k = `${k.slice(0, 20)}_${i++}`
        ck.add(k)
        choices.push({ key: k, label: cl, price: cp })
      }
      if (choices.length < 2) continue
      options.push({ type: "choice", key: uniqueKey(label, x.key), label, question, choices })
    } else if (x.type === "quantity") {
      const unitPrice = money(x.unitPrice)
      const included = Math.floor(Number(x.included))
      const max = Math.floor(Number(x.max))
      if (unitPrice === null || !Number.isFinite(included) || included < 0 || included > GRID_LIMITS.quantity || !Number.isFinite(max) || max < Math.max(1, included) || max > GRID_LIMITS.quantity) continue
      options.push({ type: "quantity", key: uniqueKey(label, x.key), label, question, included, unitPrice, max })
    }
  }
  return { base, baseLabel: clean(g.baseLabel, 160) || "Prestation", options }
}

/** Ce que l'Agent doit demander au client, option par option, et les réponses permises (donné dans la fiche de l'offre). */
export function gridQuestions(grid: PriceGrid): { key: string; question: string; answers: string }[] {
  return grid.options.map((o) => ({
    key: o.key,
    question: o.question,
    answers: o.type === "toggle" ? "oui ou non" : o.type === "choice" ? o.choices.map((c) => c.key).join(" | ") : `un nombre entre 0 et ${o.max}`,
  }))
}

export type GridLine = { description: string; quantity: number; unitPrice: number }
export type GridQuote = {
  /** Toutes les questions ont une réponse valide : le devis peut être préparé. */
  complete: boolean
  missing: string[]
  invalid: { key: string; reason: string }[]
  lines: GridLine[]
  total: number
}

const YES = /^(oui|yes|y|true|1|ok|d'accord|bien sur|avec|نعم|ey|eyh|iyeh)$/
const NO = /^(non|no|n|false|0|sans|pas|لا|le|la)$/

const r3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * Calcule le devis. `answers` : clé de l'option → réponse (texte). Une option sans réponse est « manquante », une réponse impossible est « invalide » :
 * dans les deux cas le devis n'est PAS complet et rien n'est inventé. Le total est la somme exacte des lignes.
 */
export function computeGridQuote(grid: PriceGrid, answers: Record<string, string>): GridQuote {
  const lines: GridLine[] = [{ description: grid.baseLabel, quantity: 1, unitPrice: grid.base }]
  const missing: string[] = []
  const invalid: { key: string; reason: string }[] = []
  for (const o of grid.options) {
    const raw = answers[o.key]
    if (raw === undefined || String(raw).trim() === "") {
      missing.push(o.key)
      continue
    }
    const a = fold(String(raw))
    if (o.type === "toggle") {
      const first = a.split(/[\s,.!;:]+/)[0] ?? ""
      if (YES.test(a) || /^(oui|yes|ey|eyh|iyeh)$/.test(first)) {
        if (o.price > 0) lines.push({ description: o.label, quantity: 1, unitPrice: o.price })
      } else if (!NO.test(a) && !/^(non|no|sans)$/.test(first)) invalid.push({ key: o.key, reason: "réponse attendue : oui ou non" })
    } else if (o.type === "choice") {
      // Exact d'abord ; sinon un seul choix dont la clé ou le libellé figure en mot entier dans la réponse (« moderne animé » → « anime »).
      const inText = (w: string) => w.length >= 3 && new RegExp(`(?:^|[^a-z0-9])${w.replace(/[^a-z0-9 ]/g, " ").trim().replace(/ +/g, " ")}(?:s|x)?(?:[^a-z0-9]|$)`).test(a)
      const near = o.choices.filter((x) => inText(fold(x.key)) || inText(fold(x.label)))
      const c = o.choices.find((x) => fold(x.key) === a || fold(x.label) === a) ?? (near.length === 1 ? near[0] : undefined)
      if (!c) invalid.push({ key: o.key, reason: `choix attendu : ${o.choices.map((x) => x.key).join(", ")}` })
      else if (c.price > 0) lines.push({ description: `${o.label} : ${c.label}`, quantity: 1, unitPrice: c.price })
    } else {
      // « 8 » ou « 8 pages » : un seul nombre dans la réponse ; deux nombres différents = ambigu, donc invalide.
      const nums = /-\s?\d/.test(a) ? [] : [...new Set(a.match(/\d{1,4}/g) ?? [])]
      const n = nums.length === 1 ? Number(nums[0]) : NaN
      if (!Number.isInteger(n) || n < 0 || n > o.max) invalid.push({ key: o.key, reason: `nombre attendu entre 0 et ${o.max}` })
      else if (n > o.included && o.unitPrice > 0) lines.push({ description: `${o.label} supplémentaires (au-delà de ${o.included} inclus)`, quantity: n - o.included, unitPrice: o.unitPrice })
    }
  }
  const total = r3(lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0))
  return { complete: missing.length === 0 && invalid.length === 0, missing, invalid, lines, total }
}

/** Réponses du modèle (liste clé/valeur) → dictionnaire propre : seules les clés de la grille sont retenues, texte borné. */
export function answersFromModel(grid: PriceGrid, raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  const keys = new Set(grid.options.map((o) => o.key))
  for (const a of Array.isArray(raw) ? raw : []) {
    if (!a || typeof a !== "object") continue
    const rawKey = clean((a as { key?: unknown }).key, 60)
    // Clé exacte d'abord ; sinon la clé ou le libellé de l'option reconnu sans tenir compte des accents, de la casse et des « _ » (« Paiement en ligne » → paiement_en_ligne).
    const norm = (s: string) => fold(s).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")
    const k = keys.has(rawKey) ? rawKey : (grid.options.find((o) => norm(o.key) === norm(rawKey) || norm(o.label) === norm(rawKey))?.key ?? "")
    if (k) out[k] = clean((a as { value?: unknown }).value, 80)
  }
  return out
}

/** Montant d'une grille « à partir de » : le prix de base seul (aucune option). */
export const gridFromPrice = (grid: PriceGrid) => grid.base
