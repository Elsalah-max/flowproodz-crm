-- Messages WhatsApp (et bientôt Messenger / Instagram) reçus et envoyés par l'API de Meta.
-- Identifiant du message chez Meta : évite de ranger deux fois le même message (Meta renvoie parfois l'alerte).
ALTER TABLE message ADD COLUMN IF NOT EXISTS external_id text;
CREATE UNIQUE INDEX IF NOT EXISTS message_external_id_idx ON message (external_id) WHERE external_id IS NOT NULL;
-- Suivi d'un message envoyé par l'API : sent, delivered, read, failed.
ALTER TABLE message ADD COLUMN IF NOT EXISTS delivery_status text;
