# Multi-client et charge

## Isolation statique

Les requêtes de l'Agent, des contacts, des intégrations et des conversations prennent `organizationId` depuis la session serveur. Les tests de rapprochement couvrent les associations entre organisations et passent.

## Tests exécutés

- Tests unitaires de contact/conversation : 41/41.
- Test de charge de cinq utilisateurs simultanés sur une base staging : **NOT TESTED**.
- Test d'inscription de deux comptes et vérification croisée : **NOT TESTED**.

## Risques

La base unique d'idempotence `message_inbound_external_id_uniq` est globale à la table `message`. Les identifiants externes doivent donc être réellement uniques entre fournisseurs ; une future migration devrait porter l'identité du canal et de l'organisation dans une clé dédiée.
