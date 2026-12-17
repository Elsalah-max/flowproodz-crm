# Audit du commercial IA

## Séparation des rôles

- `agent-chat.ts` sert le chat interne du propriétaire/équipe.
- `agent-inbox-core.ts` sert les messages clients (WhatsApp, e-mail et social).
- Les consignes respectives imposent le rôle CRM analytique ou commercial client.

## Garde-fous démontrés par les tests

- Détection FR/EN/arabe/tunisien latin et arabe.
- Présentation déterministe et non répétée.
- Mémoire logicielle des faits, montants fournis par le client, questions répétées et retours après silence.
- Prix, délais, remises, témoignages, identité et informations non vérifiées contrôlés avant envoi.
- Actions d'écriture proposées puis confirmées explicitement.
- Réponse CRM bornée à deux étapes et 512 tokens dans le chat interne.

## Outils

Les outils de lecture incluent CRM overview, contacts, deals, tâches, facturation, conversations, prospects, analytics et rapports Ads. Les outils d'écriture sont préfixés `propose_` et ne sont exécutés qu'après confirmation.

## Limites

- Le contexte du chat interne est limité aux 12 derniers messages en base.
- Une génération Qwen locale réelle, un redémarrage pendant traitement et une reprise durable n'ont pas été validés en production.
- Une IA locale ne constitue pas à elle seule une garantie anti-hallucination ; les contrôles doivent rester actifs.

Statut global : **PARTIAL**.
