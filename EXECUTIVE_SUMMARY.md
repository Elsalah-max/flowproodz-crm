# Executive summary — audit Flowproodz

Date de l'audit : 2026-12-17

## Décision

**NON COMMERCIALISABLE en l'état.**

Le socle compile et le build de production réussit. Les tests applicatifs exécutés depuis `apps/web` passent à **303/303** et le lint global est maintenant propre. Le site public répond sur `/` et `/healthz` (HTTP 200). Cela ne suffit toutefois pas à certifier une plateforme SaaS vendable : les connexions Kapso, Composio, Meta, Google et Supabase n'ont pas été testées avec des comptes réels dans cet environnement, et les modifications locales présentes dans l'arbre de travail ne sont pas toutes déployées.

## Ce qui est démontré

- Routage local de production verrouillé sur `qwen3.5:9b-16k` pour le tunnel Flowproodz.
- Chat CRM et Inbox/WhatsApp ont des chemins et consignes distincts.
- Contrôles déterministes pour identité, langue, chiffres CRM, prix, délais, répétitions et actions à confirmer.
- Déduplication des webhooks entrants et verrouillage RLS prévu par migration.
- Build Vite/SSR réussi et endpoint `/healthz` opérationnel.

## Blocages de commercialisation

1. Aucun test réel Kapso/Meta/Composio/Google n'est prouvé dans ce poste.
2. Aucun test Supabase multi-compte en production n'est prouvé.
3. Les migrations locales non suivies et plusieurs corrections locales ne sont pas dans le commit déployé `9377d67`.
4. L'accusé immédiat des webhooks lance encore un traitement en arrière-plan sans file durable ; un redémarrage au mauvais moment peut perdre le traitement après l'ACK.

La prochaine étape sûre est de déployer séparément les corrections validées, appliquer les migrations sur une base de staging, puis exécuter les parcours réels avec des comptes de test isolés.
