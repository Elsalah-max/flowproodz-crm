/** Les numéros à huit chiffres sans indicatif sont locaux à la Tunisie. */
function canonicalPhone(raw: string) {
  const value = raw.replace(/[\s().-]/g, "")
  if (!/^(?:\+|00)?\d{8,15}$/.test(value)) return ""
  if (/^\d{8}$/.test(value) && !value.startsWith("00")) return "216" + value
  const international = value.replace(/^(?:\+|00)/, "")
  return /^[1-9]\d{7,14}$/.test(international) ? international : ""
}

export function matchesOwnerNumber(owner: string | null | undefined, caller: string) {
  const stored = canonicalPhone(owner ?? "")
  return !!stored && stored === canonicalPhone(caller)
}

export function canDecideChatAction(role: string, kind: string) {
  if (role === "owner") return true
  return !["quote_send", "create_and_send_quote", "send_existing_quote", "send_invoice", "invoice_send"].includes(kind)
}

export function ownerDecision<T extends { id: string; summary: string }>(text: string, pending: T[]) {
  const match = text.trim().match(/^(oui|ok|okay|d'accord|daccord|confirme|confirmer|vas-y|vasy|go|yes|yep|non|annule|annuler|stop|cancel|no)(?:\s+#?([a-f0-9-]{8,36}))?[.!]*$/i)
  if (!match) return null
  const approve = !/^(non|annule|annuler|stop|cancel|no)$/i.test(match[1]!)
  const ref = match[2]?.toLowerCase()
  if (!pending.length && !ref) return null
  const choices = ref ? pending.filter(a => a.id.toLowerCase().startsWith(ref)) : pending
  if (choices.length === 1) return { action: choices[0]!, approve }
  if (!choices.length) return { message: "Référence introuvable ou déjà traitée. Aucune action effectuée." }
  const list = choices.slice(0, 8).map(a => {
    const short = a.id.slice(0, 8)
    const code = pending.some(b => b.id !== a.id && b.id.startsWith(short)) ? a.id : short
    return code + " — " + a.summary.replace(/\s+/g, " ").slice(0, 200)
  })
  return { message: ["Plusieurs demandes en attente. Aucune action effectuée.", ...list,
    "Réponds OUI ou NON suivi de la référence exacte de la demande."].join("\n") }
}
