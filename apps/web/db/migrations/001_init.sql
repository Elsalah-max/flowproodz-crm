-- Flowproodz CRM : schéma complet, idempotent (sûr sur base vide ou existante).

CREATE TABLE IF NOT EXISTS "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session (
  id text PRIMARY KEY,
  expires_at timestamp NOT NULL,
  token text NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS account (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamp,
  refresh_token_expires_at timestamp,
  scope text,
  password text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamp NOT NULL,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS organization (
  id text PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS member (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id),
  UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS company (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name text NOT NULL,
  website text,
  email text,
  phone text,
  address text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contact (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  first_name text NOT NULL,
  last_name text NOT NULL DEFAULT '',
  email text,
  phone text,
  company_id text,
  status text NOT NULL DEFAULT 'prospect',
  tags text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
ALTER TABLE contact ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'prospect';

CREATE TABLE IF NOT EXISTS deal (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name text NOT NULL,
  amount numeric(12,2) NOT NULL DEFAULT 0,
  stage text NOT NULL DEFAULT 'Prospect',
  probability integer NOT NULL DEFAULT 10,
  expected_close_at timestamp,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  company_id text REFERENCES company(id) ON DELETE SET NULL,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
ALTER TABLE deal ADD COLUMN IF NOT EXISTS probability integer NOT NULL DEFAULT 10;
ALTER TABLE deal ADD COLUMN IF NOT EXISTS expected_close_at timestamp;
ALTER TABLE deal ALTER COLUMN stage SET DEFAULT 'Prospect';

CREATE TABLE IF NOT EXISTS activity (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  description text,
  due_date timestamp,
  done boolean NOT NULL DEFAULT false,
  completed_at timestamp,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  company_id text REFERENCES company(id) ON DELETE SET NULL,
  deal_id text REFERENCES deal(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
ALTER TABLE activity ADD COLUMN IF NOT EXISTS completed_at timestamp;

CREATE TABLE IF NOT EXISTS conversation (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  channel text NOT NULL DEFAULT 'Interne',
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  priority text NOT NULL DEFAULT 'normal',
  assigned_to text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS message (
  id text PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  content text NOT NULL,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  author_name text NOT NULL DEFAULT '',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_org_idx ON contact (organization_id, archived);
CREATE INDEX IF NOT EXISTS contact_company_idx ON contact (company_id);
CREATE INDEX IF NOT EXISTS company_org_idx ON company (organization_id, archived);
CREATE INDEX IF NOT EXISTS deal_org_idx ON deal (organization_id, archived, stage);
CREATE INDEX IF NOT EXISTS activity_org_idx ON activity (organization_id, done, due_date);
CREATE INDEX IF NOT EXISTS conversation_org_idx ON conversation (organization_id, status);
CREATE INDEX IF NOT EXISTS message_conv_idx ON message (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS session_user_idx ON session (user_id);
