// Conversions publicitaires — partie PURE (aucun accès base ni réseau) : format des événements Meta et du fichier Google Ads.
//
// Meta, API Conversions (graph.facebook.com/{version}/{dataset}/events) : action_source « system_generated » (événement venu du CRM),
//   données personnelles HACHÉES en SHA-256 après normalisation (e-mail en minuscules ; téléphone en chiffres avec l'indicatif),
//   lead_id pour les prospects des formulaires Facebook/Instagram, fbc pour les clics Facebook. event_id rend chaque envoi unique.
// Google Ads, importation planifiée de conversions hors ligne (fichier CSV relu chaque jour) : une ligne par clic Google (gclid),
//   première ligne « Parameters:TimeZone=… ». Une conversion déjà importée (même gclid, même nom, même heure) n'est jamais comptée deux fois.
import { createHash } from "node:crypto"

export type ConversionKind = "qualified" | "won"
export type ConversionRow = { dealId: string; kind: ConversionKind; occurredAt: Date; value: number; currency: string }
export type ConversionContact = { email?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null; country?: string | null; adClick?: { gclid?: string; fbclid?: string; at?: string } | null }

/** Étapes qui valent « prospect qualifié » (au-delà de « Prospect », sans être perdue). */
export const QUALIFIED_STAGES = ["Qualification", "Proposition", "Négociation", "Gagnée"] as const
export const WON_STAGE = "Gagnée"
/** Meta refuse les événements de plus de 7 jours : on n'envoie que ceux-là. */
export const META_MAX_AGE_DAYS = 7
/** Google accepte une conversion jusqu'à 90 jours après le clic : le fichier garde 90 jours. */
export const GOOGLE_MAX_AGE_DAYS = 90

const sha = (v: string) => createHash("sha256").update(v).digest("hex")

export const normEmail = (e?: string | null) => {
  const v = (e ?? "").trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : ""
}

/** Téléphone au format international en chiffres seulement (sans « + » ni 00) ; un numéro tunisien à 8 chiffres reçoit 216. */
export function normPhone(p?: string | null) {
  let d = (p ?? "").replace(/\D/g, "")
  if (d.startsWith("00")) d = d.slice(2)
  if (d.length === 8) d = `216${d}`
  return d.length >= 10 && d.length <= 15 ? d : ""
}

const normName = (s?: string | null) => (s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "")

/** Identifiant unique d'un événement : Meta ignore un second envoi du même event_id. */
export const eventId = (r: Pick<ConversionRow, "dealId" | "kind">) => `flowproodz-${r.kind}-${r.dealId}`

/** Un contact est-il identifiable par Meta ? (sinon l'événement ne sert à rien et n'est pas envoyé) */
export const metaIdentifiable = (c: ConversionContact, metaLeadId?: string | null) => !!(metaLeadId || normEmail(c.email) || normPhone(c.phone) || c.adClick?.fbclid)

/** Événement au format de l'API Conversions de Meta. */
export function metaEvent(r: ConversionRow, c: ConversionContact, metaLeadId?: string | null) {
  const em = normEmail(c.email)
  const ph = normPhone(c.phone)
  const fn = normName(c.firstName)
  const ln = normName(c.lastName)
  const country = (c.country ?? "").trim().toLowerCase()
  const clickMs = c.adClick?.at ? Date.parse(c.adClick.at) : NaN
  const user_data: Record<string, unknown> = {
    ...(em ? { em: [sha(em)] } : {}),
    ...(ph ? { ph: [sha(ph)] } : {}),
    ...(fn ? { fn: [sha(fn)] } : {}),
    ...(ln ? { ln: [sha(ln)] } : {}),
    ...(/^[a-z]{2}$/.test(country) ? { country: [sha(country)] } : {}),
    ...(metaLeadId && /^\d{5,25}$/.test(metaLeadId) ? { lead_id: Number(metaLeadId) } : {}),
    ...(c.adClick?.fbclid ? { fbc: `fb.1.${Number.isFinite(clickMs) ? clickMs : r.occurredAt.getTime()}.${c.adClick.fbclid}` } : {}),
  }
  return {
    event_name: r.kind === "won" ? "Purchase" : "QualifiedLead",
    event_time: Math.floor(r.occurredAt.getTime() / 1000),
    event_id: eventId(r),
    action_source: "system_generated",
    user_data,
    custom_data: {
      event_source: "crm",
      lead_event_source: "Flowproodz CRM",
      ...(r.kind === "won" ? { value: Math.round(r.value * 1000) / 1000, currency: r.currency } : {}),
    },
  }
}

/** Date au format Google Ads « aaaa-MM-jj HH:mm:ss » à l'heure de Tunis (UTC+1, sans heure d'été). */
export function googleTime(d: Date) {
  const t = new Date(d.getTime() + 60 * 60_000)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

/** Fichier CSV des conversions hors ligne pour Google Ads : seules les lignes avec un clic Google (gclid) valide. */
export function googleCsv(rows: { row: ConversionRow; gclid?: string | null }[], names: { won: string; qualified: string }) {
  const lines = ["Parameters:TimeZone=+0100", "Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency"]
  for (const { row, gclid } of rows) {
    if (!gclid || !/^[A-Za-z0-9_-]{10,250}$/.test(gclid)) continue
    const name = row.kind === "won" ? names.won : names.qualified
    const value = row.kind === "won" ? String(Math.round(row.value * 1000) / 1000) : "0"
    lines.push([gclid, name, googleTime(row.occurredAt), value, row.currency].map(csvCell).join(","))
  }
  return lines.join("\r\n") + "\r\n"
}

/** Identifiants de clic lus dans une adresse ou un formulaire (gardés seulement s'ils ont une forme plausible). */
export function adClickFrom(t: { gclid?: string | null; fbclid?: string | null; ttclid?: string | null }, at = new Date()) {
  const ok = (v?: string | null) => (v && /^[A-Za-z0-9_.-]{8,250}$/.test(v) ? v : undefined)
  const out = { gclid: ok(t.gclid), fbclid: ok(t.fbclid), ttclid: ok(t.ttclid) }
  return out.gclid || out.fbclid || out.ttclid ? { ...Object.fromEntries(Object.entries(out).filter(([, v]) => v)), at: at.toISOString() } : null
}
