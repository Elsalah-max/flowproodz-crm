-- Module « Clients » : ce qu'un client actif représente pour l'espace (agence ou tout autre métier),
-- séparé des prospects. Responsable et date de début sur le contact, documents fournis par/pour le
-- client, et ses campagnes ou projets (saisis à la main : nom, plateforme, budget, dates, résultats).

ALTER TABLE contact ADD COLUMN IF NOT EXISTS owner_id text REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS client_since date;

CREATE TABLE IF NOT EXISTS contact_document (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  contact_id text NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  text_content text,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_document_contact_idx ON contact_document (contact_id);

-- Campagne publicitaire (agence) ou projet/service (autres métiers) mené pour ce client.
CREATE TABLE IF NOT EXISTS contact_campaign (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  contact_id text NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  name text NOT NULL,
  platform text,
  budget numeric(12,2),
  start_date date,
  end_date date,
  -- planifiee, en_cours, terminee
  status text NOT NULL DEFAULT 'en_cours',
  results text,
  link text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_campaign_contact_idx ON contact_campaign (contact_id);
