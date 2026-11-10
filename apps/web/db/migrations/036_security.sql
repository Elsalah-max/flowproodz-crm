-- Sécurité : double authentification (code d'une application) et journal des actions de chaque espace.

-- Double authentification (module two-factor de Better Auth).
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS two_factor_enabled boolean DEFAULT false;
CREATE TABLE IF NOT EXISTS two_factor (
  id text PRIMARY KEY,
  secret text NOT NULL,
  backup_codes text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  verified boolean DEFAULT true,
  failed_verification_count integer DEFAULT 0,
  locked_until timestamp
);
CREATE INDEX IF NOT EXISTS two_factor_user_idx ON two_factor (user_id);
CREATE INDEX IF NOT EXISTS two_factor_secret_idx ON two_factor (secret);

-- Journal des actions : qui a fait quoi et quand (connexion, sécurité, équipe, factures, réglages, exports…).
CREATE TABLE IF NOT EXISTS audit_log (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  user_name text NOT NULL DEFAULT '',
  action text NOT NULL,
  summary text NOT NULL,
  target_type text,
  target_id text,
  ip text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_org_idx ON audit_log (organization_id, created_at DESC);
