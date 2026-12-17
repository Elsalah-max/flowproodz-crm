# Audit sécurité

## Contrôles présents

- Middleware d'authentification sur les server functions.
- Requêtes filtrées par organisation et validation Zod des entrées principales.
- Secrets traités côté serveur ; aucun secret n'a été ajouté au rapport.
- Migration `064_rls_lockdown.sql` : RLS sur les tables publiques et retrait des privilèges API publics.
- Actions Agent réservées, confirmées et atomiques contre le double clic.
- Signatures de webhooks et déduplication des événements entrants.

## Correction pendant l'audit

`alreadyReceived` dans `inbound.ts` est désormais borné à l'organisation via une jointure sur `conversation`.

## Non vérifié

L'état réel de RLS dans la base Supabase de production, les rôles effectivement utilisés et les secrets Hostinger nécessitent une connexion d'administration. Aucun test d'intrusion ou de compte croisé n'a été effectué.
