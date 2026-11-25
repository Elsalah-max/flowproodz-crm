// CHARTE DE MARQUE d'une entreprise : son image, ses mots interdits, ses formules. Le texte est donné à l'Agent, et les MOTS INTERDITS sont vérifiés par le logiciel avant tout envoi.
// Module pur (aucun accès base ni réseau). Les réponses du propriétaire sont stockées dans les réponses de la fiche (clés brand_*), sans migration.

export const BRAND_KEYS = { style: "brand_style", forbidden: "brand_forbidden", signature: "brand_signature" } as const

export const FORBIDDEN_MAX = 30
export const FORBIDDEN_CHARS = 40

/** Minuscules, sans accents, espaces uniformes : « Pas Cher » et « pas chère » se comparent sur la même base. */
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** « bradé, pas cher ; promo » → ["bradé", "pas cher", "promo"] : séparés par virgule, point-virgule ou ligne, bornés, sans doublon. */
export function parseForbidden(raw: string | null | undefined): string[] {
  const out: string[] = []
  for (const part of String(raw ?? "").split(/[\n,;]+/)) {
    const w = part.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, FORBIDDEN_CHARS)
    if (w.length >= 2 && !out.some((x) => fold(x) === fold(w))) out.push(w)
    if (out.length >= FORBIDDEN_MAX) break
  }
  return out
}

/**
 * Mots interdits trouvés dans un texte (mots entiers, sans tenir compte des majuscules ni des accents).
 * « promo » est trouvé dans « une promo », pas dans « promotionnel » ; « pas cher » est trouvé dans « Pas chère ? » seulement si « pas cher » en est un préfixe de mot entier.
 */
export function findForbidden(text: string, words: string[]): string[] {
  const t = ` ${fold(text)} `
  const found: string[] = []
  for (const w of words) {
    const f = fold(w)
    if (!f) continue
    // Le pluriel et le féminin comptent (« pas cher » interdit aussi « pas chers », « bradé » aussi « bradée »), mais pas un autre mot (« chercher », « promotionnel »).
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(f)}(?:s|x|e|es)?(?![\\p{L}\\p{N}])`, "u")
    if (re.test(t)) found.push(w)
  }
  return found
}

const clip = (s: string | undefined, n: number) => (s ?? "").replace(/[<>]/g, " ").replace(/\r/g, "").trim().slice(0, n)

/** Bloc <charte_marque> donné à l'Agent ; chaîne vide si la charte n'est pas remplie. */
export function charterBlock(answers: Record<string, string> | null | undefined): string {
  const a = answers ?? {}
  const style = clip(a[BRAND_KEYS.style], 1200)
  const forbidden = parseForbidden(a[BRAND_KEYS.forbidden])
  const signature = clip(a[BRAND_KEYS.signature], 600)
  if (!style && !forbidden.length && !signature) return ""
  const L: string[] = ["<charte_marque>", "Cette charte est l'image de l'entreprise : tu la respectes dans CHAQUE message, elle prime sur ton style habituel."]
  if (style) L.push(`Image et ton : ${style}`)
  if (forbidden.length) L.push(`Mots et expressions que tu n'écris JAMAIS, sous aucune forme : ${forbidden.map((w) => `« ${w} »`).join(", ")}. Reformule avec d'autres mots.`)
  if (signature) L.push(`Formules à privilégier : ${signature}`)
  L.push("</charte_marque>")
  return L.join("\n")
}
