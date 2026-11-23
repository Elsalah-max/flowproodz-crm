// Rapport du matin envoyé au propriétaire sur WhatsApp : ce que l'Agent a fait, ce qui attend le propriétaire, l'état de l'Agent.
// Module pur (aucun accès base, aucun envoi) : il ne fait que mettre en forme des données déjà collectées, pour être testé seul.

export type DigestPart = { count: number; items: string[] }

export type AgentDigestInput = {
  orgName: string
  /** AAAA-MM-JJ, jour de Tunis. */
  today: string
  inboxEnabled: boolean
  /** manual, validation, auto */
  replyMode: string
  /** Réponses réellement envoyées aux clients dans les dernières 24 h, par canal. */
  sentByChannel: { channel: string; n: number }[]
  notesAdded: number
  actionsDone: DigestPart
  pendingReplies: DigestPart
  questions: { count: number; items: { ref: string; text: string }[] }
  handoffs: DigestPart
  unmatched: number
  tasksToday: number
  overdue: number
}

const MAX_ITEMS = 4
const MAX_LEN = 110
const MAX_TOTAL = 3500

const cut = (s: string, n = MAX_LEN) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one)
const dayFr = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : iso)

function modeLine(inboxEnabled: boolean, replyMode: string): string {
  if (!inboxEnabled) return "L'Agent est désactivé : il ne répond à aucun client."
  if (replyMode === "manual") return "L'Agent est en mode manuel : il ne répond à personne."
  if (replyMode === "auto") return "L'Agent répond seul aux nouveaux messages."
  return "L'Agent prépare ses réponses et attend ta validation avant d'envoyer."
}

function more(part: DigestPart): string {
  const rest = part.count - part.items.slice(0, MAX_ITEMS).length
  return rest > 0 ? ` (+${rest} autre${rest > 1 ? "s" : ""})` : ""
}

/** Texte du rapport. Toujours renvoyé, même quand il n'y a rien : un rapport « rien à signaler » prouve que l'Agent est vivant. */
export function formatAgentDigest(d: AgentDigestInput): string {
  const done: string[] = []
  const sentTotal = d.sentByChannel.reduce((s, c) => s + c.n, 0)
  if (sentTotal > 0) {
    const detail = d.sentByChannel.filter((c) => c.n > 0).map((c) => `${c.channel} ${c.n}`).join(", ")
    done.push(`• ${sentTotal} ${plural(sentTotal, "réponse envoyée", "réponses envoyées")} aux clients (${detail})`)
  } else {
    done.push("• Aucune réponse envoyée aux clients")
  }
  if (d.notesAdded > 0) done.push(`• ${d.notesAdded} ${plural(d.notesAdded, "note ajoutée", "notes ajoutées")} aux fiches`)
  if (d.actionsDone.count > 0) {
    done.push(`• ${d.actionsDone.count} ${plural(d.actionsDone.count, "action exécutée", "actions exécutées")} : ${d.actionsDone.items.slice(0, MAX_ITEMS).map((s) => cut(s, 60)).join(" ; ")}${more(d.actionsDone)}`)
  }

  const todo: string[] = []
  for (const q of d.questions.items.slice(0, MAX_ITEMS)) todo.push(`• ❓ ${cut(q.text)}\n   → écris : REPONSE ${q.ref} : <ta réponse>`)
  if (d.questions.count > d.questions.items.slice(0, MAX_ITEMS).length) todo.push(`• … et ${d.questions.count - d.questions.items.slice(0, MAX_ITEMS).length} autre(s) question(s) en attente`)
  if (d.pendingReplies.count > 0) {
    todo.push(`• ${d.pendingReplies.count} ${plural(d.pendingReplies.count, "réponse proposée à valider", "réponses proposées à valider")} dans l'Inbox : ${d.pendingReplies.items.slice(0, MAX_ITEMS).map((s) => cut(s, 50)).join(", ")}${more(d.pendingReplies)}`)
  }
  if (d.handoffs.count > 0) {
    todo.push(`• ${d.handoffs.count} ${plural(d.handoffs.count, "conversation transmise à reprendre", "conversations transmises à reprendre")} : ${d.handoffs.items.slice(0, MAX_ITEMS).map((s) => cut(s, 50)).join(", ")}${more(d.handoffs)}`)
  }
  if (d.unmatched > 0) todo.push(`• ${d.unmatched} ${plural(d.unmatched, "message à rapprocher", "messages à rapprocher")} (Inbox, onglet « À rapprocher ») : l'Agent n'y répond pas`)
  if (d.tasksToday > 0 || d.overdue > 0) {
    const parts: string[] = []
    if (d.tasksToday > 0) parts.push(`${d.tasksToday} ${plural(d.tasksToday, "tâche", "tâches")} aujourd'hui`)
    if (d.overdue > 0) parts.push(`${d.overdue} en retard`)
    todo.push(`• ${parts.join(", ")}`)
  }

  const lines = [
    `📋 Rapport du ${dayFr(d.today)} — ${cut(d.orgName, 60)}`,
    "",
    "✅ Fait par l'Agent (dernières 24 h)",
    ...done,
    "",
    "⏳ À faire par toi",
    ...(todo.length ? todo : ["• Rien ne t'attend 👍"]),
    "",
    "🤖 État de l'Agent",
    `• ${modeLine(d.inboxEnabled, d.replyMode)}`,
  ]
  const text = lines.join("\n")
  return text.length > MAX_TOTAL ? `${text.slice(0, MAX_TOTAL - 1).trimEnd()}…` : text
}
