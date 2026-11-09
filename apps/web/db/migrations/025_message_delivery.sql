-- Inbox : comment chaque réponse est partie (e-mail envoyé, WhatsApp ouvert, ou simple note interne).
ALTER TABLE message ADD COLUMN IF NOT EXISTS delivery text;
ALTER TABLE message ADD COLUMN IF NOT EXISTS sent_to text;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
