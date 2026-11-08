-- Abonnement réglable par client : jours de délai après l'échéance et rappel avant ; pack (essentiel / ia).
ALTER TABLE organization ADD COLUMN IF NOT EXISTS grace_days integer NOT NULL DEFAULT 2;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS reminder_days integer NOT NULL DEFAULT 3;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'essentiel';
ALTER TABLE signup_invite ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'essentiel';

-- Informations libres sur un contact (budget, besoin, ville… et réponses des formulaires publicitaires).
ALTER TABLE contact ADD COLUMN IF NOT EXISTS custom_fields jsonb;

-- Notes et comptes rendus d'échanges avec un contact.
CREATE TABLE IF NOT EXISTS contact_note (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  contact_id text NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  content text NOT NULL,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  author_name text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_note_contact_idx ON contact_note (contact_id, created_at DESC);

-- Prospects déjà importés depuis les formulaires publicitaires Facebook / Instagram (évite les doublons).
CREATE TABLE IF NOT EXISTS meta_lead (
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  lead_id text NOT NULL,
  contact_id text,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, lead_id)
);

ALTER TABLE contact_note ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_lead ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
