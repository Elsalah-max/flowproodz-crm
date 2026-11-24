// FAITS DATÉS d'un contact : ce que le CRM sait, exactement, de l'historique avec lui (premier échange, derniers échanges, appels, devis,
// opportunités, refus). Ce sont des DONNÉES calculées, pas des souvenirs du modèle : l'Agent ne peut pas se tromper dessus.
// Module pur (aucun accès base, aucun réseau) : mise en forme testable seule. Les requêtes sont dans contact-facts.ts.

export type ContactFacts = {
  createdAt: Date
  /** Premier échange enregistré (message du client ou message réellement envoyé). */
  firstMessageAt: Date | null
  /** Dernier message du client. */
  lastInAt: Date | null
  /** Dernier message réellement envoyé au client (équipe ou Agent). */
  lastOutAt: Date | null
  /** Avant le dernier message du client : l'échange ou l'appel précédent le plus récent. */
  previousInteractionAt: Date | null
  messagesIn: number
  messagesOut: number
  callsDone: number
  lastCallAt: Date | null
  lastCallTitle: string | null
  quotes: { number: string; status: string; issueDate: string; total: string; currency: string }[]
  openDealStage: string | null
  openDealName: string | null
  wonDeals: number
  lostDeals: number
  /** Date de la dernière note « ne souhaite plus être relancé » (refus du client). */
  optOutAt: Date | null
  /** Photos et documents de la bibliothèque déjà envoyés à ce contact (les plus récents d'abord). */
  mediaSent?: { code: string; title: string; at: Date }[]
}

/** Marque écrite au début de la note laissée quand un client dit qu'il ne veut plus être contacté. */
export const OPT_OUT_PREFIX = "⛔ Ne souhaite plus être relancé"

const DAY = 86_400_000
// Dates à l'heure de Tunis (UTC+1 toute l'année) : un message écrit à 23 h 30 UTC est déjà « demain » pour le commercial.
const TUNIS = 3_600_000
const tunis = (d: Date) => new Date(d.getTime() + TUNIS)
export const dd = (d: Date) => {
  const t = tunis(d)
  return `${String(t.getUTCDate()).padStart(2, "0")}/${String(t.getUTCMonth() + 1).padStart(2, "0")}/${t.getUTCFullYear()}`
}
/** Nombre de jours de CALENDRIER entre deux instants (hier = 1, même jour = 0), à l'heure de Tunis. */
const calendarDays = (from: Date, to: Date) => {
  const a = tunis(from)
  const b = tunis(to)
  return Math.round((Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) - Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate())) / DAY)
}
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/[<>]/g, "")

/** « aujourd'hui », « hier », « il y a 12 jours », « il y a 3 mois », « il y a 2 ans ». */
export function ago(d: Date, now: Date): string {
  const days = Math.max(0, calendarDays(d, now))
  if (days === 0) return "aujourd'hui"
  if (days === 1) return "hier"
  if (days < 45) return `il y a ${days} jours`
  if (days < 365) return `il y a ${Math.floor(days / 30.4)} mois`
  const years = Math.floor(days / 365)
  return `il y a ${years} an${years > 1 ? "s" : ""}`
}
const dated = (d: Date, now: Date) => `${dd(d)} (${ago(d, now)})`
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one)

const STATUS_FR: Record<string, string> = { draft: "brouillon", sent: "envoyé", accepted: "accepté", declined: "refusé", expired: "expiré" }

/** Dernier échange ou appel (dans un sens ou dans l'autre). */
const lastActivity = (f: ContactFacts) =>
  [f.lastInAt, f.lastOutAt, f.lastCallAt].reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null)

/**
 * Bloc <faits_dates>. mode « inbox » : le client vient d'écrire, on dit depuis quand il n'y avait rien eu avant son message ;
 * mode « overview » : vue d'ensemble pour l'équipe (dernier échange, dans quel sens).
 */
export function formatFacts(f: ContactFacts, now: Date, mode: "inbox" | "overview" = "inbox"): string {
  const L: string[] = []
  L.push(`Dans le CRM depuis le ${dated(f.createdAt, now)}.`)

  const neverBefore = mode === "inbox" && !f.previousInteractionAt && f.callsDone === 0 && f.messagesOut === 0 && f.quotes.length === 0
  if (mode === "inbox") {
    if (neverBefore) L.push("Aucun échange, appel ni devis avant ce message : c'est la première prise de contact. Tu ne sais rien de son passé : n'en suppose rien.")
    else if (f.previousInteractionAt && f.lastInAt) {
      const gap = Math.max(0, calendarDays(f.previousInteractionAt, f.lastInAt))
      L.push(`Avant son message ${ago(f.lastInAt, now) === "aujourd'hui" ? "d'aujourd'hui" : `du ${dd(f.lastInAt)}`}, le dernier échange datait du ${dated(f.previousInteractionAt, now)}${gap >= 30 ? ` : il revient après ${gap >= 365 ? `${Math.floor(gap / 365)} an(s)` : `${Math.floor(gap / 30.4)} mois`} de silence` : ""}.`)
    }
  } else {
    const last = lastActivity(f)
    if (last) L.push(`Dernier échange ou appel : ${dated(last, now)}${f.lastInAt && f.lastInAt.getTime() === last.getTime() ? " (message du client)" : f.lastOutAt && f.lastOutAt.getTime() === last.getTime() ? " (message envoyé par l'équipe ou l'Agent)" : " (appel)"}.`)
    else L.push("Aucun échange ni appel enregistré.")
  }

  if (f.firstMessageAt) L.push(`Premier échange enregistré : ${dd(f.firstMessageAt)}. Messages reçus du client : ${f.messagesIn} ; envoyés par l'équipe ou l'Agent : ${f.messagesOut}.`)

  if (f.callsDone > 0) L.push(`Appels passés avec lui : ${f.callsDone}${f.lastCallAt ? ` — le dernier le ${dated(f.lastCallAt, now)}${f.lastCallTitle ? ` (« ${clip(f.lastCallTitle, 80)} »)` : ""}` : ""}.`)
  for (const q of f.quotes.slice(0, 3)) L.push(`Devis ${clip(q.number, 30)} du ${q.issueDate.slice(8, 10)}/${q.issueDate.slice(5, 7)}/${q.issueDate.slice(0, 4)} — ${clip(q.total, 20)} ${clip(q.currency, 5)} — ${STATUS_FR[q.status] ?? clip(q.status, 20)}.`)
  if (f.openDealStage) L.push(`Opportunité ouverte : étape ${clip(f.openDealStage, 30)}${f.openDealName ? ` (« ${clip(f.openDealName, 80)} »)` : ""}.`)
  if (f.wonDeals + f.lostDeals > 0) L.push(`Opportunités passées : ${f.wonDeals} ${plural(f.wonDeals, "gagnée", "gagnées")}, ${f.lostDeals} ${plural(f.lostDeals, "perdue", "perdues")}.`)
  if (f.mediaSent?.length) L.push(`Photos ou documents déjà envoyés à ce contact : ${f.mediaSent.slice(0, 5).map((m) => `${clip(m.code, 12)} — ${clip(m.title, 80)} (le ${dd(m.at)})`).join(" ; ")}.`)
  if (f.optOutAt) L.push(`⛔ Le ${dd(f.optOutAt)}, ce contact a dit ne plus vouloir être contacté. Ne le relance pas et ne lui vends rien de lui-même ; s'il écrit de nouveau, réponds poliment à ce qu'il demande.`)

  return `<faits_dates>\n${L.join("\n")}\n</faits_dates>`
}
