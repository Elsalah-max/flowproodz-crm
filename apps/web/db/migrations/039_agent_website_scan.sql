-- Scan du site web du client (à la demande) : pré-remplit la fiche de l'Agent (secteur, activité, offres)
-- à partir du contenu public du site. URL mémorisée pour permettre de relancer le scan plus tard.

ALTER TABLE agent_profile ADD COLUMN IF NOT EXISTS website_url text;
ALTER TABLE agent_profile ADD COLUMN IF NOT EXISTS website_scanned_at timestamp;
