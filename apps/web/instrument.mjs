// Initialisation Sentry (suivi d'erreurs en production).
// Silencieux tant que SENTRY_DSN n'est pas défini (aucun envoi en développement ou pendant les tests).
import * as Sentry from "@sentry/node"

const dsn = (process.env.SENTRY_DSN ?? "").trim()
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENV || process.env.NODE_ENV || "production",
    // Ne jamais envoyer automatiquement les cookies, mots de passe ou données personnelles des clients.
    sendDefaultPii: false,
  })
  console.log("[sentry] Surveillance d'erreurs activée")
}
