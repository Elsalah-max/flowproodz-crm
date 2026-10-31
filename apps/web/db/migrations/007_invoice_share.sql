-- Lien de consultation public (non devinable) pour que le client voie sa facture.
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS share_token text;
UPDATE invoice SET share_token = md5(random()::text || clock_timestamp()::text || id) WHERE share_token IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS invoice_share_token_idx ON invoice (share_token);
