-- Automatisations : e-mails envoyés tout seuls (remerciement d'un nouveau prospect, relance, accusé de réception,
-- remerciement après une vente gagnée), avec l'historique des envois.

-- D'où vient un contact : form (formulaire du site), meta (Facebook / Instagram), api, message (il a écrit),
-- manual (saisi dans le CRM), import (fichier). Vide pour les contacts créés avant cette version.
ALTER TABLE contact ADD COLUMN IF NOT EXISTS origin text;

CREATE TABLE IF NOT EXISTS automation (
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  kind text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  subject text NOT NULL,
  body text NOT NULL,
  delay_days integer NOT NULL DEFAULT 3,
  include_manual boolean NOT NULL DEFAULT false,
  -- Date d'activation : la relance ne vise que les prospects arrivés après (jamais les anciens d'un coup).
  enabled_at timestamp,
  updated_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, kind)
);

CREATE TABLE IF NOT EXISTS automation_log (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  kind text NOT NULL,
  -- Ce qui a déclenché l'envoi (contact, opportunité, conversation du jour) : un seul envoi par déclencheur.
  ref text NOT NULL,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  sent_to text,
  subject text,
  status text NOT NULL DEFAULT 'pending',
  error text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS automation_log_once ON automation_log (organization_id, kind, ref);
CREATE INDEX IF NOT EXISTS automation_log_recent ON automation_log (organization_id, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
