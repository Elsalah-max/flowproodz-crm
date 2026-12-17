# Audit des fonctionnalités

| Module | Statut | Preuve | Limite |
|---|---|---|---|
| Accueil public | PASS | `GET https://flowproodz.com/` = 200 | Parcours navigateur non rejoué |
| Health check | PASS | `/healthz` = `{"status":"ok"}` | Ne teste pas la base |
| TypeScript | PASS | `npm run typecheck --workspace web` | — |
| Build production | PASS | `npm run build --workspace web` | — |
| Tests métier | PASS | 303/303 depuis `apps/web` | Tests unitaires, pas fournisseurs |
| Lint | PASS | `npx eslint .` sans erreur ni avertissement | — |
| Chat CRM | PARTIAL | code + tests déterministes | Appel Qwen réel non testé sur site |
| Inbox/WhatsApp | PARTIAL | code, guards et déduplication | Compte WhatsApp réel non testé |
| Contacts/CRM | PARTIAL | tools et requêtes bornées par org | CRUD réel multi-compte non testé |
| Devis/e-mails | PARTIAL | actions avec confirmation | Fournisseur d'envoi non testé |
| Campagnes Ads | PARTIAL | outil `ads_report` lecture seule | Connexions Meta/Google non testées |
| Kapso | BLOCKED | gestion d'erreur et statut présents | `KAPSO_API_KEY`/compte réel non disponibles |
| Composio | BLOCKED | allowlist et statut présents | clé/connecteurs réels non disponibles |
| Multi-tenant | PARTIAL | filtres org + tests de rapprochement | test staging concurrent non exécuté |
