// Informations VÉRIFIÉES pour la réponse en cours : le logiciel sélectionne dans la fiche
// de l'entreprise (offres, FAQ, conditions — déjà validée) les passages qui correspondent
// aux mots du dernier message du client, et les met en tête du contexte donné au modèle.
// Le modèle répond à partir de ces extraits mot pour mot au lieu de devoir fouiller toute
// la fiche (ou réciter une « preuve ») — important avec un modèle local de taille moyenne.
// Module pur (aucun accès base, aucun réseau, aucun appel modèle) : testable seul.

const STOPWORDS = new Set([
  // français / anglais
  "les", "des", "une", "est", "sont", "pour", "avec", "sans", "sur", "dans", "vous", "nous", "mon", "vos", "notre",
  "the", "and", "for", "with", "you", "are", "your", "what", "how", "can", "this", "that",
  // arabizi / tunisien courant (mots-outils, pas des sujets)
  "el", "fi", "bin", "mta3", "mte3", "3la", "ala", "salam", "aslema", "chnoua", "kifech",
  // arabe (mots-outils fréquents)
  "في", "من", "إلى", "على", "أن", "إن", "ما", "لا", "هو", "هي", "كان", "عندكم", "عندك",
])

const normText = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")

const contentWords = (s: string): Set<string> =>
  new Set((normText(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 3 && !STOPWORDS.has(w)))

/**
 * Extraits de `source` (la fiche entreprise) qui partagent le plus de mots de contenu
 * avec `query` (dernier message du client + ce qu'il cherche, si connu).
 * Bloc <informations_verifiees>, ou "" si rien ne correspond.
 */
export function selectVerifiedInfo(query: string, source: string, opts?: { maxBlocks?: number; maxChars?: number }): string {
  const maxBlocks = opts?.maxBlocks ?? 5
  const maxChars = opts?.maxChars ?? 1500
  const queryWords = contentWords(query)
  if (!queryWords.size || !source.trim()) return ""

  const segments = source
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 15)
  const scored = segments
    .map((seg, idx) => {
      const segWords = contentWords(seg)
      let score = 0
      for (const w of queryWords) if (segWords.has(w)) score++
      return { seg, idx, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxBlocks)

  const blocks: string[] = []
  let total = 0
  for (const { seg } of scored) {
    const clipped = seg.length > 400 ? `${seg.slice(0, 399)}…` : seg
    if (total + clipped.length > maxChars) break
    blocks.push(clipped)
    total += clipped.length
  }
  return blocks.length ? `<informations_verifiees>\n${blocks.join("\n")}\n</informations_verifiees>` : ""
}
