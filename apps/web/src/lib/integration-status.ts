export type IntegrationService = "Composio" | "Kapso"

/** Message sûr pour l'interface : aucune requête SQL, token ou réponse brute n'est montrée à l'utilisateur. */
export function integrationStatusMessage(service: IntegrationService, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (/relation .*integration_(composio|kapso).*does not exist|table .*integration_(composio|kapso).*does not exist|column .* does not exist/i.test(raw)) {
    return `${service} : la base de données n'est pas à jour. Lancez les migrations puis réessayez.`
  }
  return `${service} : service momentanément indisponible. Réessayez.`
}
