-- API publique : droits des clés (lecture / écriture) et journal des appels visible par le propriétaire.
ALTER TABLE integration_api_key ADD COLUMN IF NOT EXISTS scopes text NOT NULL DEFAULT 'read,write';

CREATE TABLE IF NOT EXISTS api_request_log (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  key_id text,
  key_name text,
  method text NOT NULL,
  path text NOT NULL,
  status integer NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_request_log_org_idx ON api_request_log (organization_id, created_at DESC);
ALTER TABLE api_request_log ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;

-- Distingue les messages reçus du client des réponses de l'équipe ou d'un outil connecté.
ALTER TABLE message ADD COLUMN IF NOT EXISTS from_customer boolean NOT NULL DEFAULT false;
UPDATE message SET from_customer = true WHERE author_id IS NULL AND from_customer = false AND NOT EXISTS (SELECT 1 FROM _migrations WHERE name = '017_api_v1.sql');
