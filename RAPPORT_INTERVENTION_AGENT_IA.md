# RAPPORT D'INTERVENTION - FLOWPROODZ AGENT IA

## 1. ÉTAT INITIAL (ce qui existait déjà)

- Routage LLM centralisé dans `apps/web/src/lib/llm-routing.ts`.
- Modèle local de production déclaré : `qwen3:14b-32k` (`PRODUCTION_LOCAL_MODEL`).
- Réponses Inbox structurées par schéma JSON, avec détection de langue (français, anglais, arabe et tunisien), mémoire du contact et dossier commercial.
- Garde-fous existants : informations vérifiées, contrôle des prix/délais/promesses, contrôle de langue, présentation déterministe et limitation des boucles.
- Déduplication entrante déjà présente dans `apps/web/src/server/inbound.ts`, avec verrou en mémoire et index PostgreSQL de la migration `060_inbound_message_idempotency.sql`.
- Déduplication des messages entrants du propriétaire déjà présente dans `062_owner_inbound_idempotency.sql`.
- Connexion Meta directe et connexion Kapso multi-clients déjà séparées dans `meta-messaging.ts` et `kapso-messaging.ts`.
- Les fonctions CRM existantes couvrent déjà les contacts, opportunités, devis, rendez-vous, e-mails et WhatsApp via `agent-tools.ts`.
- Les tables `conversation`, `message`, `agent_settings`, `integration_meta` et `integration_kapso` existent déjà.

## 2. PROBLÈMES IDENTIFIÉS

### P1 — Accusé de réception webhook trop tardif

- Localisation : `routes/api.meta.webhook.ts` et `routes/api.kapso.webhook.ts`.
- Cause : le webhook attendait la génération Qwen, les outils CRM et l'envoi WhatsApp avant de répondre à Meta/Kapso.
- Impact : Meta/Kapso pouvait considérer la livraison en échec et renvoyer le même événement. Cela explique les réponses répétées observées.

### P2 — Indicateur de saisie et délai humain absents

- Localisation : envoi automatique dans `agent-inbox-core.ts`.
- Cause : aucun appel `typing_indicator` ni délai avant l'envoi final.
- Impact : réponse instantanée, aspect robotique.

### P3 — Tests en ligne non reproductibles depuis ce poste

- Les variables locales `DATABASE_URL`, `KAPSO_API_KEY`, Meta et LLM ne sont pas présentes dans ce shell.
- Il est donc impossible de certifier ici une connexion réelle Supabase, Kapso ou Hostinger sans publier puis consulter les journaux du serveur.

### P4 — Nommage de la demande différent du code réel

- Le code contient Kapso et Composio, pas « Capsule API » ni « Compose.io ».
- Les fonctions d'actions CRM existantes ne sont pas exposées comme sept tools WhatsApp autonomes : l'Inbox utilise surtout un schéma de réponse contrôlé, tandis que les tools sont utilisés dans la discussion du propriétaire.

## 3. ACTIONS RÉALISÉES

### Correction P1 : accusé immédiat des webhooks

- Meta valide toujours la signature et le JSON, répond immédiatement `{ ok: true, accepted: true }`, puis traite l'événement en arrière-plan.
- Kapso valide d'abord la signature, puis traite l'événement en arrière-plan lorsqu'il est appelé avec `defer: true`.
- La déduplication PostgreSQL existante reste active ; elle protège aussi les courses entre plusieurs instances.

Fichiers modifiés :

- `apps/web/src/routes/api.meta.webhook.ts`
- `apps/web/src/routes/api.kapso.webhook.ts`
- `apps/web/src/server/kapso-messaging.ts`

### Correction P2 : saisie humaine WhatsApp

- Ajout de `sendWhatsAppTyping()` dans `meta-messaging.ts`.
- Pour les réponses automatiques texte WhatsApp, l'Agent envoie un indicateur de saisie best-effort puis attend par défaut entre 3 et 5 secondes.
- Les réponses longues peuvent attendre jusqu'à 8 secondes.
- Le délai est appliqué uniquement à la réponse automatique finale, pas à la réception du webhook.
- Variables optionnelles : `AGENT_REPLY_DELAY_MIN_MS` et `AGENT_REPLY_DELAY_MAX_MS` (bornées à 8 secondes).

Fichiers modifiés :

- `apps/web/src/server/meta-messaging.ts`
- `apps/web/src/server/agent-inbox-core.ts`

### Simplification de l'écran Intégrations

- L'interface affiche désormais une seule carte **WhatsApp** ; Kapso reste le fournisseur technique invisible derrière cette carte.
- Le doublon Kapso/WhatsApp a été supprimé de l'affichage.
- Les anciennes cartes directes (e-mail, réseaux sociaux, paiements, publicités, etc.) restent dans le code mais sont masquées du catalogue principal pour éviter la confusion.
- Le catalogue visible conserve WhatsApp, Composio, l'API, l'import CSV et les statistiques du site ; les outils Composio restent limités à la liste blanche configurée côté serveur.

Fichier modifié :

- `apps/web/src/components/integrations/integrations.tsx`

## 4. TESTS EFFECTUÉS

| Scénario | Résultat | Preuve |
|---|---|---|
| Vérification TypeScript | Succès | `npm run typecheck --workspace web` |
| Build production client + SSR | Succès | `npm run build --workspace web` |
| Vérification des espaces/patchs | Succès | `git diff --check` |
| Test réel Supabase/Kapso/Meta | Non exécuté | Secrets et URL de production absents du shell local |
| Test WhatsApp réel avec indicateur | Non exécuté | Nécessite une connexion Meta/Kapso active et un numéro de test |
| Vitest | Non exécuté | Vitest n'est pas une dépendance du projet ; aucune modification de dépendance faite |

## 5. CE QUI FONCTIONNE MAINTENANT

- Le modèle de production reste verrouillé sur `qwen3:14b-32k` lorsque l'endpoint local de production est utilisé.
- Les événements Meta et Kapso sont accusés réception rapidement, ce qui évite les retransmissions dues aux délais Qwen.
- Les doublons entrants sont bloqués par la déduplication existante et l'index PostgreSQL.
- Les réponses WhatsApp automatiques texte peuvent afficher « en train d'écrire » puis attendre avant l'envoi.
- Les règles de langue, mémoire, vérification des informations et réponses courtes déjà présentes n'ont pas été remplacées.

## 6. CE QUI RESTE À FAIRE (si applicable)

1. Déployer ces changements sur Hostinger, appliquer les migrations déjà présentes et vérifier les logs du serveur.
2. Vérifier que `LOCAL_LLM_BASE_URL` et `LOCAL_LLM_MODEL` sont configurés côté Hostinger ; sinon l'Agent sera considéré comme désactivé.
3. Ajouter `KAPSO_API_KEY` côté serveur uniquement si Kapso doit servir aux clients.
4. Effectuer un test réel avec un numéro Meta direct et un numéro Kapso client.
5. Pour une garantie absolue après redémarrage pendant un traitement, remplacer le traitement arrière-plan par une file durable Supabase/worker. Le correctif actuel élimine le principal déclencheur de doublons, mais un worker durable est la solution de niveau production la plus robuste.

## 7. RECOMMANDATIONS

- Ne jamais mettre `KAPSO_API_KEY`, `META_APP_SECRET` ou une clé LLM dans le navigateur, Git ou un message.
- Garder Meta direct pour le numéro Flowproodz et Kapso pour les numéros des clients, comme prévu par l'architecture actuelle.
- Surveiller les événements `whatsapp.message.received`, `delivered`, `read` et `failed` dans les journaux.
- Ne pas forcer l'arabe tunisien pour tous les clients : la détection de langue existante répond dans la langue et l'alphabet du client.
- Tester d'abord avec un numéro WhatsApp de test avant toute vente ou connexion client réelle.

## 8. NOTES TECHNIQUES

- Modèle local attendu : `qwen3:14b-32k`.
- Route locale : `LOCAL_LLM_BASE_URL` avec suffixe `/v1` normalisé par le code.
- Clé Kapso serveur : `KAPSO_API_KEY`.
- Webhook Meta : `/api/meta/webhook`.
- Webhook Kapso : `/api/kapso/webhook`.
- Le typing indicator est volontairement best-effort : s'il est refusé par une version d'API, l'envoi de la réponse continue normalement.
- Aucun secret n'est inclus dans ce rapport.
