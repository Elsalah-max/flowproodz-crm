-- Connexions Meta en un clic (Facebook, Instagram, WhatsApp) : un compte par espace et par plateforme.
CREATE TABLE IF NOT EXISTS integration_meta (
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  kind text NOT NULL,
  account_id text NOT NULL,
  account_name text NOT NULL,
  detail text,
  extra text,
  token_enc text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, kind)
);
ALTER TABLE integration_meta ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
