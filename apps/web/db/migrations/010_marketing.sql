-- Origine des contacts (Google Ads, réseaux sociaux...) et liens de réseaux sociaux.
ALTER TABLE contact ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS campaign text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS website text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS linkedin text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS facebook text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS instagram text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS twitter text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS tiktok text;

-- Formulaire de capture de leads pour le site de l'espace (jeton public).
CREATE TABLE IF NOT EXISTS integration_lead_form (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now()
);
ALTER TABLE integration_lead_form ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
