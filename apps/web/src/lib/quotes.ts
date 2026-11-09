// Devis : statuts (partagés entre le navigateur et le serveur).

/** Statut enregistré en base. « Expiré » est déduit : envoyé et date de validité dépassée. */
export type QuoteStoredStatus = "draft" | "sent" | "accepted" | "declined"
export type QuoteStatus = QuoteStoredStatus | "expired"
export const QUOTE_STATUSES: readonly QuoteStatus[] = ["draft", "sent", "accepted", "declined", "expired"]

export function deriveQuoteStatus(q: { status: string; validUntil: string }, today: string): QuoteStatus {
  if (q.status === "sent" && q.validUntil < today) return "expired"
  return q.status as QuoteStoredStatus
}
