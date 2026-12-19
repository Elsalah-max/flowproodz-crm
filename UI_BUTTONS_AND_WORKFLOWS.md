# Pages, boutons et workflows

## Pages recensées

Routes applicatives présentes : dashboard, contacts, clients, entreprises, opportunités, Inbox, activités, calendrier, automatisations, Agent, publicités, intégrations, facturation, rapports, réglages, équipe.

## Vérification

- Le build compile toutes les routes.
- Les actions serveur utilisent `authed` sur les opérations CRM sensibles.
- Les actions de l'Agent qui écrivent ou envoient (`propose_*`) créent une action en attente ; `confirmAgentAction` la réserve avant exécution pour éviter le double-clic.
- L'écran Intégrations expose des panneaux Kapso, Composio, Meta, Google, e-mail, API et import CSV, avec erreurs rendues à l'utilisateur.

## Non vérifié

Le clic réel de chaque bouton avec une session navigateur, un compte OAuth et une base de staging n'a pas été exécuté. Ces workflows sont donc **PARTIAL**, pas PASS.
