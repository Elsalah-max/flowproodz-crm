export const LEAD_SOURCES = ["Google Ads", "Facebook", "Instagram", "TikTok", "LinkedIn", "Site web", "WhatsApp", "Recommandation", "Autre"] as const

type Tracking = { utmSource?: string | null; utmMedium?: string | null; gclid?: string | null; fbclid?: string | null; ttclid?: string | null }

/** Déduit l'origine d'un lead à partir des paramètres de suivi de l'adresse visitée. */
export function detectSource(t: Tracking): string | null {
  const src = (t.utmSource ?? "").toLowerCase()
  const medium = (t.utmMedium ?? "").toLowerCase()
  if (t.gclid || (src === "google" && /cpc|ppc|paid|ads/.test(medium))) return "Google Ads"
  if (t.ttclid || src.includes("tiktok")) return "TikTok"
  if (src.includes("instagram") || src === "ig") return "Instagram"
  if (t.fbclid || src.includes("facebook") || src === "fb" || src.includes("meta")) return "Facebook"
  if (src.includes("linkedin")) return "LinkedIn"
  if (src.includes("whatsapp")) return "WhatsApp"
  if (src) return "Autre"
  return null
}

/** Adresse de profil/site : ajoute https:// si absent. Lève une erreur si l'adresse est invalide. */
export function normalizeUrl(raw: string): string {
  const v = raw.trim()
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new Error("Adresse invalide")
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) throw new Error("Adresse invalide")
  return url.toString()
}
