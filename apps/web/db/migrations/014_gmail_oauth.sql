-- Gmail en un clic (OAuth Google) : fournisseur d'envoi, jeton de renouvellement chiffré et adresse connectée.
ALTER TABLE integration_email ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'smtp';
ALTER TABLE integration_email ADD COLUMN IF NOT EXISTS oauth_refresh_enc text;
ALTER TABLE integration_email ADD COLUMN IF NOT EXISTS oauth_email text;
