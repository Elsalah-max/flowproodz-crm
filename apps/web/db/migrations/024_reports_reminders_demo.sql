-- Rapports par membre : responsable d'une opportunité / d'une activité, et qui a terminé l'activité.
ALTER TABLE deal ADD COLUMN IF NOT EXISTS owner_id text REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE activity ADD COLUMN IF NOT EXISTS owner_id text REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE activity ADD COLUMN IF NOT EXISTS done_by text REFERENCES "user"(id) ON DELETE SET NULL;

-- Les données existantes sont attribuées au propriétaire de l'espace.
UPDATE deal d SET owner_id = m.user_id
FROM member m WHERE m.organization_id = d.organization_id AND m.role = 'owner' AND d.owner_id IS NULL;
UPDATE activity a SET owner_id = m.user_id
FROM member m WHERE m.organization_id = a.organization_id AND m.role = 'owner' AND a.owner_id IS NULL;

-- Relance automatique des factures impayées (désactivée par défaut).
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS auto_remind boolean NOT NULL DEFAULT false;
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS remind_every_days integer NOT NULL DEFAULT 7;
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS remind_max integer NOT NULL DEFAULT 3;
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS last_reminded_on date;

-- Espaces de démonstration (effacés automatiquement après 24 h).
ALTER TABLE organization ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS organization_demo_idx ON organization (created_at) WHERE is_demo;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
