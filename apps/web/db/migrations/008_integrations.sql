-- Intégrations : e-mail (SMTP), calendrier ICS, webhooks sortants, clés d'API.
CREATE TABLE IF NOT EXISTS integration_email (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  host text NOT NULL,
  port integer NOT NULL DEFAULT 587,
  secure boolean NOT NULL DEFAULT false,
  username text,
  password_enc text,
  from_name text,
  from_email text NOT NULL,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_calendar (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_webhook (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text NOT NULL,
  events text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_webhook_delivery (
  id text PRIMARY KEY,
  webhook_id text NOT NULL REFERENCES integration_webhook(id) ON DELETE CASCADE,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  event text NOT NULL,
  status_code integer,
  ok boolean NOT NULL DEFAULT false,
  error text,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_api_key (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  prefix text NOT NULL,
  last_used_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webhook_org_idx ON integration_webhook (organization_id, active);
CREATE INDEX IF NOT EXISTS webhook_delivery_idx ON integration_webhook_delivery (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS api_key_org_idx ON integration_api_key (organization_id);

ALTER TABLE integration_email ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_calendar ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_webhook ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_webhook_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_api_key ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
