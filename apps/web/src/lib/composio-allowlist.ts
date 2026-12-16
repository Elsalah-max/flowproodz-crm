// Liste blanche STRICTE des plateformes Composio autorisées dans Flowproodz.
// Aucune autre des 250+ applications Composio (Slack, GitHub, Discord, Jira…) ne peut être affichée ni connectée.
// Module pur (sans accès base ni réseau) : utilisable par le serveur, les tests et l'interface.

// Cette liste est l'interface publique de Flowproodz. Composio reste le moteur
// interne : son nom ne doit jamais apparaître comme une intégration proposée au client.
export const COMPOSIO_TOOLKIT_IDS = [
  "gmail",
  "outlook",
  "googlecalendar",
  "googledocs",
  "googledrive",
  "googlesheets",
  "googlebusinessprofile",
  "googleanalytics",
  "googlesearchconsole",
  "googletagmanager",
  "googleads",
  "metaads",
  "facebook",
  "instagram",
  "linkedin",
] as const
export type ComposioToolkit = (typeof COMPOSIO_TOOLKIT_IDS)[number]

export type ComposioToolkitMeta = {
  id: ComposioToolkit
  label: string
  envAuthConfigKey: string
  descriptionFr: string
  descriptionEn: string
}

export const COMPOSIO_CATALOG: Record<ComposioToolkit, ComposioToolkitMeta> = {
  gmail: {
    id: "gmail",
    label: "Gmail",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GMAIL",
    descriptionFr: "Envoyez vos devis, factures et réponses clients depuis votre adresse Gmail.",
    descriptionEn: "Send your quotes, invoices and customer replies from your Gmail address.",
  },
  outlook: {
    id: "outlook",
    label: "Outlook",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_OUTLOOK",
    descriptionFr: "Envoyez vos devis et relances depuis votre adresse Outlook.",
    descriptionEn: "Send your quotes and reminders from your Outlook address.",
  },
  googlecalendar: {
    id: "googlecalendar",
    label: "Google Calendar",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLECALENDAR",
    descriptionFr: "Synchronisez vos créneaux libres et les rendez-vous pris par l'Agent.",
    descriptionEn: "Sync your free slots and appointments booked by the Agent.",
  },
  googledocs: {
    id: "googledocs",
    label: "Google Docs",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLEDOCS",
    descriptionFr: "Créez et mettez à jour vos devis, contrats et documents clients.",
    descriptionEn: "Create and update your quotes, contracts and customer documents.",
  },
  googledrive: {
    id: "googledrive",
    label: "Google Drive",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLEDRIVE",
    descriptionFr: "Classez et retrouvez les fichiers de vos clients dans Google Drive.",
    descriptionEn: "Organize and find your customer files in Google Drive.",
  },
  googleanalytics: {
    id: "googleanalytics",
    label: "Google Analytics 4",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLEANALYTICS",
    descriptionFr: "Permettez au CRM et à l'Agent de lire les visiteurs et pages vues de votre site.",
    descriptionEn: "Let the CRM and Agent read your website visitors and top pages.",
  },
  googlesheets: {
    id: "googlesheets",
    label: "Google Sheets",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLESHEETS",
    descriptionFr: "Importez ou synchronisez vos tableaux de prospects depuis Google Sheets.",
    descriptionEn: "Import or sync your lead spreadsheets from Google Sheets.",
  },
  googlebusinessprofile: {
    id: "googlebusinessprofile",
    label: "Google Business Profile",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLEBUSINESSPROFILE",
    descriptionFr: "Suivez votre fiche Google, vos établissements et vos avis clients.",
    descriptionEn: "Manage your Google profile, locations and customer reviews.",
  },
  googlesearchconsole: {
    id: "googlesearchconsole",
    label: "Google Search Console",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLESEARCHCONSOLE",
    descriptionFr: "Suivez les recherches Google qui amènent des visiteurs sur votre site.",
    descriptionEn: "Track Google searches that bring visitors to your website.",
  },
  googletagmanager: {
    id: "googletagmanager",
    label: "Google Tag Manager",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLETAGMANAGER",
    descriptionFr: "Gérez les balises marketing et les conversions de votre site.",
    descriptionEn: "Manage your website marketing tags and conversions.",
  },
  googleads: {
    id: "googleads",
    label: "Google Ads",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_GOOGLEADS",
    descriptionFr: "Suivez vos campagnes Google Ads, dépenses et prospects.",
    descriptionEn: "Track your Google Ads campaigns, spend and leads.",
  },
  metaads: {
    id: "metaads",
    label: "Meta Ads",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_METAADS",
    descriptionFr: "Suivez vos campagnes Facebook et Instagram, dépenses et prospects.",
    descriptionEn: "Track your Facebook and Instagram campaigns, spend and leads.",
  },
  facebook: {
    id: "facebook",
    label: "Facebook Page",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_FACEBOOK",
    descriptionFr: "Connectez votre Page Facebook et vos formulaires de prospects Meta.",
    descriptionEn: "Connect your Facebook Page and Meta Lead Forms.",
  },
  instagram: {
    id: "instagram",
    label: "Instagram",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_INSTAGRAM",
    descriptionFr: "Connectez votre compte Instagram professionnel au CRM.",
    descriptionEn: "Connect your professional Instagram account to the CRM.",
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn",
    envAuthConfigKey: "COMPOSIO_AUTH_CONFIG_LINKEDIN",
    descriptionFr: "Suivez vos prospects et votre activité LinkedIn professionnelle.",
    descriptionEn: "Track your professional LinkedIn leads and activity.",
  },
}

export function isAllowedComposioToolkit(value: string): value is ComposioToolkit {
  return (COMPOSIO_TOOLKIT_IDS as readonly string[]).includes(value)
}

/**
 * Retourne la liste des plateformes Composio réellement ouvertes aux clients sur ce serveur :
 * 1. Il faut COMPOSIO_API_KEY.
 * 2. La plateforme doit faire partie de COMPOSIO_TOOLKIT_IDS (liste blanche stricte).
 * 3. Son COMPOSIO_AUTH_CONFIG_<TOOLKIT> doit être défini, ET si COMPOSIO_ENABLED_TOOLKITS est renseigné (ex. "gmail,googlecalendar"),
 *    seules les plateformes citées dedans sont activées.
 */
export function resolveEnabledComposioToolkits(env: Record<string, string | undefined>): { id: ComposioToolkit; authConfigId: string; label: string }[] {
  const apiKey = (env.COMPOSIO_API_KEY ?? "").trim()
  if (!apiKey) return []
  const filterRaw = (env.COMPOSIO_ENABLED_TOOLKITS ?? "").trim()
  const filter = filterRaw
    ? new Set(
        filterRaw
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      )
    : null

  const out: { id: ComposioToolkit; authConfigId: string; label: string }[] = []
  for (const id of COMPOSIO_TOOLKIT_IDS) {
    if (filter && !filter.has(id)) continue
    const meta = COMPOSIO_CATALOG[id]
    const authConfigId = (env[meta.envAuthConfigKey] ?? "").trim()
    if (!authConfigId) continue
    out.push({ id, authConfigId, label: meta.label })
  }
  return out
}
