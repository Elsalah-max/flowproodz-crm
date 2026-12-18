export const RESPONSE_GUIDE = "\nPour chaque champ, sois concis. Une phrase courte par justification interne. N’invente jamais une règle de paiement. Si une information manque, renseigne ask_owner. Priorité au dernier message. En tunisien, garde le même alphabet et une formulation naturelle. Exemples de style uniquement, sans reprendre les faits : « تنجم توضّحلي أكثر شنوة تقصد؟ », « نتثبّتلك ونرجعلك », « Nethabetlek w narja3lek ». Le nom du prospect ne permet de déduire ni son besoin ni son secteur."

/** Un JSON coupé ou un contenu interne ne doit jamais tenir lieu de réponse client. */
export function readReplyEnvelope(text: string) {
  const parsed = JSON.parse(text) as Record<string, unknown>
  if (typeof parsed.reply !== "string" || /^\s*[[{]|<\/?think>|"(?:analysis|understanding|ask_owner)"\s*:/i.test(parsed.reply)) throw new Error("Réponse non exploitable")
  return parsed
}
