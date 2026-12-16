-- Les webhooks WhatsApp du numéro du propriétaire peuvent être livrés plusieurs fois.
-- On mémorise leur identifiant avant d'appeler le modèle afin qu'un doublon
-- ne relance ni les outils CRM ni l'envoi WhatsApp.
CREATE TABLE IF NOT EXISTS agent_owner_inbound_receipt (
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  channel text NOT NULL,
  external_id text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, channel, external_id)
);
