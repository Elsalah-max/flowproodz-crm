// Analyse des prospects pour l'Agent interne : à partir de FAITS lus dans le CRM (appels faits, messages envoyés et reçus, devis,
// opportunités…), classe chaque prospect (chaud, tiède, froid, jamais contacté) et choisit ceux à travailler en premier.
// Module pur (aucun accès base, aucun réseau) : même résultat à chaque fois pour les mêmes faits, testable seul.

export type ProspectFacts = {
  id: string
  name: string
  phone: string | null
  email: string | null
  source: string | null
  createdAt: Date
  notes: number
  docs: number
  campaigns: number
  /** Messages réellement envoyés par l'équipe ou l'Agent (jamais les notes internes). */
  messagesOut: number
  /** Messages reçus du prospect. */
  messagesIn: number
  lastOutAt: Date | null
  lastInAt: Date | null
  callsDone: number
  lastCallAt: Date | null
  openTasks: number
  overdueTasks: number
  /** Étape la plus avancée parmi les opportunités ouvertes (ni gagnée ni perdue). */
  openDealStage: string | null
  quotesSent: number
}

export type Level = "chaud" | "tiede" | "froid" | "jamais"
export type Focus = "tous" | "chauds" | "tiedes" | "froids" | "jamais_contactes"

export const LEVEL_LABEL: Record<Level, string> = { chaud: "🔥 chaud", tiede: "🟡 tiède", froid: "🧊 froid", jamais: "🆕 jamais contacté" }

/** Seuils (en jours), regroupés ici pour être lus et changés au même endroit. */
export const RULES = {
  /** Il a écrit depuis moins de N jours : chaud. */
  hotReplyDays: 14,
  /** Il a écrit et personne ne lui a répondu depuis moins de N jours : chaud et prioritaire. */
  waitingDays: 30,
  /** Au moins N tentatives (appels + messages) sans aucune réponse : froid. */
  coldAttempts: 3,
  /** Aucune activité depuis plus de N jours : froid. */
  coldSilenceDays: 45,
  /** Appelé ou écrit il y a moins de N jours, sans réponse depuis : on ne le propose pas encore (« déjà travaillé »). */
  recentWorkDays: 2,
} as const

const DAY = 86_400_000
const daysBetween = (from: Date, now: Date) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY))
const latest = (...ds: (Date | null)[]) => ds.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null)

export type Assessed = {
  facts: ProspectFacts
  level: Level
  /** Faits qui justifient le niveau, en français, prêts à être cités. */
  signals: string[]
  /** Il a écrit en dernier et personne ne lui a répondu. */
  waitingForUs: boolean
  /** Appelé ou écrit très récemment par nous, sans réponse depuis. */
  recentlyWorked: boolean
  /** Dernier échange ou appel (dans un sens ou dans l'autre). */
  lastActivityAt: Date | null
  /** Informations exploitables sur la fiche (notes, documents, campagne). */
  info: number
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one)
const ago = (d: number) => (d === 0 ? "aujourd'hui" : d === 1 ? "hier" : `il y a ${d} jours`)

export function assess(f: ProspectFacts, now = new Date()): Assessed {
  const touches = f.messagesOut + f.callsDone
  const lastTouchAt = latest(f.lastOutAt, f.lastCallAt)
  const lastActivityAt = latest(f.lastOutAt, f.lastInAt, f.lastCallAt)
  const waitingForUs = !!f.lastInAt && (!lastTouchAt || f.lastInAt > lastTouchAt)
  const recentlyWorked = !!lastTouchAt && !waitingForUs && daysBetween(lastTouchAt, now) < RULES.recentWorkDays
  const info = f.notes + f.docs + f.campaigns
  const advancedDeal = f.openDealStage === "Proposition" || f.openDealStage === "Négociation"
  const silentDays = lastActivityAt ? daysBetween(lastActivityAt, now) : null

  const signals: string[] = []
  let level: Level

  if (touches === 0 && f.messagesIn === 0) {
    level = "jamais"
    signals.push(`jamais contacté (ni appel ni message), ajouté ${ago(daysBetween(f.createdAt, now))}`)
  } else if (waitingForUs && f.lastInAt && daysBetween(f.lastInAt, now) <= RULES.waitingDays) {
    level = "chaud"
    signals.push(`a écrit ${ago(daysBetween(f.lastInAt, now))} et n'a pas eu de réponse`)
  } else if (f.lastInAt && daysBetween(f.lastInAt, now) <= RULES.hotReplyDays) {
    level = "chaud"
    signals.push(`a répondu ${ago(daysBetween(f.lastInAt, now))}`)
  } else if (advancedDeal || f.quotesSent > 0) {
    level = "chaud"
    if (advancedDeal) signals.push(`opportunité à l'étape ${f.openDealStage}`)
    if (f.quotesSent > 0) signals.push(`${f.quotesSent} ${plural(f.quotesSent, "devis envoyé", "devis envoyés")}, en attente`)
  } else if ((touches >= RULES.coldAttempts && f.messagesIn === 0) || (silentDays !== null && silentDays > RULES.coldSilenceDays)) {
    level = "froid"
    if (touches >= RULES.coldAttempts && f.messagesIn === 0) signals.push(`${touches} ${plural(touches, "tentative", "tentatives")} sans aucune réponse`)
    if (silentDays !== null && silentDays > RULES.coldSilenceDays) signals.push(`aucun échange depuis ${silentDays} jours`)
  } else {
    level = "tiede"
    if (silentDays !== null) signals.push(`dernier échange ${ago(silentDays)}`)
    if (f.messagesIn === 0) signals.push("n'a jamais répondu")
  }

  if (level !== "jamais") {
    const parts: string[] = []
    if (f.callsDone > 0) parts.push(`${f.callsDone} ${plural(f.callsDone, "appel", "appels")}`)
    if (f.messagesOut > 0) parts.push(`${f.messagesOut} ${plural(f.messagesOut, "message envoyé", "messages envoyés")}`)
    if (parts.length) signals.push(`déjà : ${parts.join(", ")}`)
  }
  if (f.openDealStage && !advancedDeal) signals.push(`opportunité ouverte (${f.openDealStage})`)
  if (f.overdueTasks > 0) signals.push(`${f.overdueTasks} ${plural(f.overdueTasks, "tâche en retard", "tâches en retard")}`)
  if (info > 0 && level === "jamais") signals.push("fiche renseignée (notes, documents ou campagne)")
  if (f.source && level === "jamais") signals.push(`source : ${f.source}`)

  return { facts: f, level, signals, waitingForUs, recentlyWorked, lastActivityAt, info }
}

const t = (d: Date | null) => (d ? d.getTime() : 0)

/** Ordre à l'intérieur d'un même niveau : le plus urgent ou le plus prometteur d'abord. */
const compare: Record<Level, (a: Assessed, b: Assessed) => number> = {
  // Ceux qui attendent une réponse de notre part d'abord, puis les plus récents.
  chaud: (a, b) => Number(b.waitingForUs) - Number(a.waitingForUs) || t(b.facts.lastInAt) - t(a.facts.lastInAt) || t(b.lastActivityAt) - t(a.lastActivityAt),
  // Fiche renseignée d'abord, puis le plus récent dans le CRM (un nouveau prospect se contacte vite).
  jamais: (a, b) => b.info - a.info || t(b.facts.createdAt) - t(a.facts.createdAt),
  // Le plus en retard de relance d'abord.
  tiede: (a, b) => t(a.lastActivityAt) - t(b.lastActivityAt),
  froid: (a, b) => b.info - a.info || t(b.lastActivityAt) - t(a.lastActivityAt),
}

const GROUP_ORDER: Level[] = ["chaud", "jamais", "tiede", "froid"]
const FOCUS_LEVEL: Record<Exclude<Focus, "tous">, Level> = { chauds: "chaud", tiedes: "tiede", froids: "froid", jamais_contactes: "jamais" }

export type Selection = {
  picks: Assessed[]
  /** Suivants, pour mention courte. */
  others: Assessed[]
  /** Nombre de prospects de chaque niveau parmi TOUS les prospects analysés. */
  counts: Record<Level, number>
  total: number
  /** Écartés car travaillés (appelés ou écrits) depuis moins de 2 jours sans réponse. */
  skippedRecent: number
}

/** Choisit les N prospects à travailler. Aucune sélection au hasard ni « les premiers de la liste » : le résultat dépend seulement des faits. */
export function selectProspects(all: ProspectFacts[], o: { count?: number; focus?: Focus; now?: Date } = {}): Selection {
  const now = o.now ?? new Date()
  const count = Math.min(5, Math.max(1, Math.round(o.count ?? 3)))
  const focus = o.focus ?? "tous"
  const assessed = all.map((f) => assess(f, now))
  const counts: Record<Level, number> = { chaud: 0, tiede: 0, froid: 0, jamais: 0 }
  for (const a of assessed) counts[a.level]++
  const skippedRecent = assessed.filter((a) => a.recentlyWorked).length
  const eligible = assessed.filter((a) => !a.recentlyWorked)
  const levels = focus === "tous" ? GROUP_ORDER : [FOCUS_LEVEL[focus]]
  const ordered = levels.flatMap((lv) => eligible.filter((a) => a.level === lv).sort(compare[lv]))
  return { picks: ordered.slice(0, count), others: ordered.slice(count, count + 3), counts, total: all.length, skippedRecent }
}
