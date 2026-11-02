-- E-mails autorisés à s'inscrire quand les inscriptions libres sont fermées (client qui a payé).
CREATE TABLE IF NOT EXISTS signup_invite (
  email text PRIMARY KEY,
  note text,
  created_at timestamp NOT NULL DEFAULT now(),
  used_at timestamp
);
ALTER TABLE signup_invite ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
