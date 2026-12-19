# Problèmes restants

## Critiques avant vente

1. Valider RLS et isolation avec deux organisations de staging.
2. Tester un vrai numéro Meta et un vrai numéro Kapso, réception et réponse.
3. Tester OAuth Composio/Google avec scopes minimaux et révocation.
4. Ajouter une file durable pour les webhooks ACKés avant d'annoncer une fiabilité production.

## Élevés

- Ajouter un script de test au workspace afin d'éviter les chemins relatifs erronés depuis la racine.
- Vérifier l'application des migrations `059` à `064` sur la base staging puis production.
- Établir un fallback opérationnel si le PC Ollama est arrêté.

## Non vérifiés

- Création de compte, connexion et session dans un navigateur réel.
- Enregistrement Supabase de prospect/facture/dashboard.
- Lecture PDF/image en environnement déployé.
- Rapport Ads avec comptes Meta/Google connectés.
