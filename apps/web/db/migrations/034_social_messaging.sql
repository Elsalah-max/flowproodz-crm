-- Messages privés Facebook (Messenger) et Instagram : le client est reconnu par son identifiant chez Meta
-- (propre à la Page ou au compte Instagram), puisqu'il n'y a ni téléphone ni e-mail.
ALTER TABLE contact ADD COLUMN IF NOT EXISTS messenger_id text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS instagram_id text;
CREATE INDEX IF NOT EXISTS contact_messenger_idx ON contact (organization_id, messenger_id) WHERE messenger_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contact_instagram_idx ON contact (organization_id, instagram_id) WHERE instagram_id IS NOT NULL;
