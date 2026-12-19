# Audit des intégrations

## Kapso / WhatsApp

Le serveur lit le statut Kapso par organisation, vérifie la signature du webhook et transmet les messages à `inbound.ts`. L'absence de `KAPSO_API_KEY` est rendue comme une erreur explicite. Aucun compte Kapso réel n'était disponible pour un test de connexion ou d'envoi.

## Composio

`composio-allowlist.ts` limite les toolkits autorisés. L'activation exige la clé serveur et les configurations OAuth attendues. Aucun connecteur réel n'a été autorisé pendant cet audit.

## Meta / Google

Des routes OAuth, webhooks et rapports existent pour Meta, Gmail, Agenda, Analytics et Google Ads. Les permissions et expirations de jetons doivent être vérifiées avec des comptes de test dédiés.

## Risque fournisseur

Les interfaces présentes ne prouvent pas que les applications Meta/Google sont validées, que les scopes sont acceptés ou que les limites de fenêtre WhatsApp sont respectées. Statut : **BLOCKED** pour la validation externe.
