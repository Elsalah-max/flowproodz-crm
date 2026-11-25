// RENDEZ-VOUS : horaires d'ouverture, créneaux libres calculés depuis l'agenda, modes (visio, téléphone, sur place), lien visio.
// C'est LE LOGICIEL qui calcule les créneaux : le modèle ne propose que des créneaux de cette liste et ne confirme jamais un rendez-vous.
// Module pur (aucun accès base ni réseau). Heure de Tunis = UTC+1 toute l'année (pas d'heure d'été), comme le reste de l'application.

export const TUNIS_OFFSET_MS = 3_600_000
export type ApptMode = "visio" | "telephone" | "sur_place"
export type Range = { start: number; end: number }
/** Horaires par jour, 0 = dimanche … 6 = samedi ; chaque plage en minutes depuis minuit (heure de Tunis). */
export type Hours = Record<number, Range[]>
export type Slot = { id: string; start: Date; label: string }
export type ApptConfig = { hours: Hours; durationMin: number; modes: ApptMode[]; link: string | null; address: string | null }

const DAY_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]
const DAY_KEYS: Record<string, number> = { dim: 0, lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6 }
const pad = (n: number) => String(n).padStart(2, "0")
export const MODE_LABEL: Record<ApptMode, string> = { visio: "visio", telephone: "téléphone", sur_place: "sur place" }

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim()
const dayOf = (word: string): number | null => {
  const k = fold(word).slice(0, 3)
  return k in DAY_KEYS ? DAY_KEYS[k]! : null
}

/**
 * « Lun-Sam 09:00-17:00 ; Dim fermé » ou « Lundi au vendredi 9h-12h / 14h-18h » → horaires par jour.
 * Plusieurs segments séparés par « ; » ou un retour à la ligne. Sans jour indiqué : du lundi au vendredi. Retourne null si aucun horaire exploitable.
 */
export function parseHours(text: string | null | undefined): Hours | null {
  const hours: Hours = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] }
  let any = false
  for (const seg of String(text ?? "").split(/[;\n]+/)) {
    const s = seg.trim()
    if (!s) continue
    const closed = /ferm[eé]/i.test(s)
    const timeStart = s.search(/\d/)
    const dayPart = (timeStart === -1 ? s : s.slice(0, timeStart)).replace(/ferm[eé]e?s?/gi, "")
    const words = dayPart.split(/[^\p{L}]+/u).filter(Boolean)
    const idx = words.map((w) => ({ w, d: dayOf(w) })).filter((x) => x.d !== null) as { w: string; d: number }[]
    const days = new Set<number>()
    if (idx.length === 0) {
      if (!closed) for (const d of [1, 2, 3, 4, 5]) days.add(d)
    } else if (/\b(au|a|à|-|–|jusqu)\b/i.test(dayPart) || /[-–]/.test(dayPart)) {
      // plage de jours : du premier au dernier cité (avec retour de semaine : « ven-lun »)
      let d = idx[0]!.d
      const end = idx[idx.length - 1]!.d
      for (let k = 0; k < 8; k++) {
        days.add(d)
        if (d === end) break
        d = (d + 1) % 7
      }
    } else for (const x of idx) days.add(x.d)
    if (closed && timeStart === -1) {
      for (const d of days) hours[d] = []
      any = true
      continue
    }
    const ranges: Range[] = []
    for (const m of s.matchAll(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?\s*(?:-|–|à|a|jusqu'?a)\s*(\d{1,2})\s*(?:h|:)?\s*(\d{2})?/gi)) {
      const a = Number(m[1]) * 60 + Number(m[2] ?? 0)
      const b = Number(m[3]) * 60 + Number(m[4] ?? 0)
      if (Number(m[1]) <= 24 && Number(m[3]) <= 24 && b > a) ranges.push({ start: a, end: b })
    }
    if (!ranges.length) continue
    for (const d of days) hours[d] = closed ? [] : ranges
    any = true
  }
  return any && Object.values(hours).some((r) => r.length) ? hours : null
}

const local = (d: Date) => {
  const t = new Date(d.getTime() + TUNIS_OFFSET_MS)
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), dow: t.getUTCDay() }
}
/** Identifiant d'un créneau : l'heure locale de Tunis sur 12 chiffres (AAAAMMJJHHMM), reproductible, que le modèle recopie tel quel. */
export const slotId = (d: Date) => {
  const p = local(d)
  return `${p.y}${pad(p.mo)}${pad(p.d)}${pad(p.h)}${pad(p.mi)}`
}
export function fromSlotId(id: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(id).trim())
  if (!m) return null
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number]
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi) - TUNIS_OFFSET_MS)
  return Number.isNaN(date.getTime()) ? null : date
}
export const slotLabel = (d: Date) => {
  const p = local(d)
  return `${DAY_FR[p.dow]} ${pad(p.d)}/${pad(p.mo)} à ${pad(p.h)}h${pad(p.mi)}`
}

type Busy = { start: Date }
const overlaps = (start: Date, durationMin: number, busy: Busy[]) => busy.some((b) => Math.abs(b.start.getTime() - start.getTime()) < durationMin * 60_000)

/** Ce créneau est-il réservable : dans les horaires (sur la grille de la durée), assez loin dans le futur, sans chevaucher un rendez-vous existant ? */
export function isBookable(start: Date, o: { hours: Hours; durationMin: number; busy: Busy[]; now: Date; leadMin?: number }): boolean {
  if (start.getTime() < o.now.getTime() + (o.leadMin ?? 120) * 60_000) return false
  const p = local(start)
  const minutes = p.h * 60 + p.mi
  const inside = (o.hours[p.dow] ?? []).some((r) => minutes >= r.start && minutes + o.durationMin <= r.end && (minutes - r.start) % o.durationMin === 0)
  return inside && !overlaps(start, o.durationMin, o.busy)
}

/** Créneaux libres proposés : le premier créneau libre de chacun des prochains jours ouvrés (variété), puis des compléments. */
export function computeSlots(o: { hours: Hours; durationMin: number; busy: Busy[]; now: Date; horizonDays?: number; count?: number; leadMin?: number }): Slot[] {
  const horizon = o.horizonDays ?? 10
  const count = o.count ?? 3
  const perDay: Slot[][] = []
  const today = local(o.now)
  for (let i = 0; i < horizon; i++) {
    const midnightLocal = Date.UTC(today.y, today.mo - 1, today.d + i) - TUNIS_OFFSET_MS
    const dow = (today.dow + i) % 7
    const day: Slot[] = []
    for (const r of o.hours[dow] ?? [])
      for (let m = r.start; m + o.durationMin <= r.end; m += o.durationMin) {
        const start = new Date(midnightLocal + m * 60_000)
        if (isBookable(start, { hours: o.hours, durationMin: o.durationMin, busy: o.busy, now: o.now, leadMin: o.leadMin })) day.push({ id: slotId(start), start, label: slotLabel(start) })
      }
    if (day.length) perDay.push(day)
  }
  const out: Slot[] = []
  for (const day of perDay) {
    if (out.length >= count) break
    out.push(day[0]!)
  }
  for (const day of perDay)
    for (const s of day.slice(1)) {
      if (out.length >= count) break
      if (!out.some((x) => x.id === s.id)) out.push(s)
    }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime()).slice(0, count)
}

/** « visio, sur place, téléphone » → modes ; « sur place » n'est proposé que si une adresse est renseignée. */
export function parseModes(text: string | null | undefined, hasAddress: boolean): ApptMode[] {
  const t = fold(String(text ?? ""))
  const out: ApptMode[] = []
  if (/visio|meet|zoom|en ligne|video/.test(t)) out.push("visio")
  if (/tel|appel|phone/.test(t)) out.push("telephone")
  if (/sur place|bureau|agence|locaux|physique/.test(t) && hasAddress) out.push("sur_place")
  return out.length ? out : hasAddress ? ["visio", "telephone", "sur_place"] : ["visio", "telephone"]
}

/** Réglages de rendez-vous lus dans les réponses de la fiche (clés appt_*) ; null si aucun horaire exploitable (l'Agent ne propose alors aucun créneau). */
export function apptConfigFrom(answers: Record<string, string> | null | undefined): ApptConfig | null {
  const a = answers ?? {}
  const hours = parseHours(a.appt_hours)
  if (!hours) return null
  const d = Math.round(Number(String(a.appt_duration ?? "").replace(/[^\d.]/g, "")))
  const durationMin = Number.isFinite(d) && d >= 15 && d <= 240 ? d : 30
  const address = String(a.appt_address ?? "").replace(/[<>\r\n]+/g, " ").trim().slice(0, 200) || null
  const link = /^https:\/\/[^\s<>"']{4,200}$/i.test(String(a.appt_link ?? "").trim()) ? String(a.appt_link).trim() : null
  return { hours, durationMin, modes: parseModes(a.appt_modes, !!address), link, address }
}

/** Lien de visio : le lien permanent du propriétaire s'il en a un, sinon un lien Jitsi unique et non devinable (sans compte, sans autorisation). */
export function visioLink(cfg: Pick<ApptConfig, "link">, orgSlug: string, seed: string): string {
  if (cfg.link) return cfg.link
  const slug = fold(orgSlug).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "rdv"
  const rnd = fold(seed).replace(/[^a-z0-9]/g, "").slice(0, 12) || "x"
  return `https://meet.jit.si/${slug}-${rnd}`
}
