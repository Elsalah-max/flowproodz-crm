// Indicatifs téléphoniques par monnaie de l'espace (pour compléter un numéro saisi en local).
const DIAL_BY_CURRENCY: Record<string, string> = { TND: "216", MAD: "212", DZD: "213", LYD: "218", EGP: "20", XOF: "225", XAF: "237", AED: "971", SAR: "966" }

/** Numéro au format international sans « + » (exigé par wa.me), ou null s'il est inutilisable. */
export function normalizePhone(raw: string | null | undefined, currency: string) {
  let digits = (raw ?? "").replace(/[^\d+]/g, "")
  if (!digits) return null
  if (digits.startsWith("+")) digits = digits.slice(1)
  else if (digits.startsWith("00")) digits = digits.slice(2)
  else {
    const dial = DIAL_BY_CURRENCY[currency]
    if (dial) digits = dial + digits.replace(/^0+/, "")
  }
  digits = digits.replace(/\D/g, "")
  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

export function whatsappUrl(phone: string, text: string) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
}
