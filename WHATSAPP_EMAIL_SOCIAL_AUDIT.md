# WhatsApp, e-mail et social

## Réception

Les routes Meta et Kapso vérifient d'abord la requête. Elles renvoient rapidement un ACK puis traitent le message. `inbound.ts` déduplique les identifiants externes, rapproche le contact et déclenche l'Agent.

## Envoi

Les messages et e-mails sortants passent par des fonctions serveur. Le chat interne ne les envoie pas directement : il crée une action à confirmer.

## Correction appliquée pendant cet audit

La vérification de doublon dans `inbound.ts` filtrait auparavant seulement `external_id`. Elle filtre maintenant aussi `conversation.organization_id`, empêchant qu'une lecture de doublon d'une autre organisation influence le traitement local.

## Risque restant

L'ACK immédiat avec traitement en arrière-plan n'est pas une file durable. Un arrêt du processus entre l'ACK et le traitement peut perdre l'événement. Statut : **PARTIAL**.
