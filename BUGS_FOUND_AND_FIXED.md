# Problèmes trouvés et corrections

## Corrigé pendant cet audit

### B-001 — Déduplication non bornée par organisation

- Priorité : CRITIQUE sécurité / ÉLEVÉ fiabilité.
- Cause : `alreadyReceived(externalId)` interrogeait `message` sans vérifier l'organisation de la conversation.
- Correction : signature `alreadyReceived(orgId, externalId)` et jointure `conversation.organization_id` dans `apps/web/src/server/inbound.ts`.
- Validation : typecheck + 41 tests ciblés passent.

## Déjà présents et validés partiellement

- ACK webhooks rapide pour limiter les retransmissions.
- Déduplication mémoire + index PostgreSQL.
- Routage production vers `qwen3.5:9b-16k`.
- Séparation chat CRM / commercial WhatsApp.

## Restant

- File durable pour traitement webhook après ACK.
- Tests réels fournisseurs et multi-tenant staging.
