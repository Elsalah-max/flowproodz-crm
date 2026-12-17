# Architecture réelle

## Dépôt et exécution

- Monorepo npm/Turbo.
- Application `apps/web`, TypeScript/React/TanStack Start/Vite.
- Serveur Node : `apps/web/node-server.mjs`.
- Base : PostgreSQL via Drizzle (`apps/web/src/db`).
- Authentification serveur : Better Auth et middleware `authed`.
- IA : client OpenAI-compatible dans `apps/web/src/server/agent-llm.ts`, route locale définie par `apps/web/src/lib/llm-routing.ts`.

## Flux principal

```text
Navigateur -> route TanStack -> server function authed -> PostgreSQL
                                      |
                                      +-> agent-chat (équipe)
                                      +-> agent-inbox-core (clients/WhatsApp)
                                      +-> agent-tools (lecture/actions confirmées)
                                      +-> LLM local via tunnel Cloudflare

Meta/Kapso webhook -> vérification -> inbound.ts -> conversation/message
                                      -> automatisations -> Agent Inbox -> réponse autorisée
```

## Isolation

Les tables métier portent `organization_id` et les requêtes serveur filtrent généralement par organisation. La migration `064_rls_lockdown.sql` active RLS et retire les privilèges aux rôles API publics. L'application utilise son rôle serveur PostgreSQL ; une validation Supabase réelle reste à faire.

## Intégrations

- Meta direct : `meta-messaging.ts`, routes Meta OAuth/webhook.
- Kapso : `kapso-messaging.ts`, route `/api/kapso/webhook`, stockage par organisation.
- Composio : `composio-run.ts`, liste blanche `composio-allowlist.ts`.
- Gmail/Agenda/Analytics/Ads : modules serveur dédiés et OAuth/configurations stockées en base.
