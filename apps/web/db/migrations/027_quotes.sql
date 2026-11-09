-- Devis : numérotation propre (DEV-2026-0001), acceptation en ligne par le client, conversion en facture.

ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS quote_prefix text NOT NULL DEFAULT 'DEV';
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS quote_next_number integer NOT NULL DEFAULT 1;
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS quote_validity_days integer NOT NULL DEFAULT 30;

CREATE TABLE IF NOT EXISTS quote (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  number text NOT NULL,
  -- draft, sent, accepted, declined (« expiré » est déduit de la date de validité)
  status text NOT NULL DEFAULT 'draft',
  company_id text REFERENCES company(id) ON DELETE SET NULL,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  client_name text NOT NULL,
  client_address text,
  client_tax_id text,
  client_email text,
  issue_date date NOT NULL,
  valid_until date NOT NULL,
  template text NOT NULL DEFAULT 'classique',
  currency text NOT NULL,
  subtotal numeric(14,3) NOT NULL DEFAULT 0,
  tax_total numeric(14,3) NOT NULL DEFAULT 0,
  stamp numeric(14,3) NOT NULL DEFAULT 0,
  total numeric(14,3) NOT NULL DEFAULT 0,
  notes text,
  share_token text UNIQUE,
  emailed_at timestamp,
  -- Réponse du client (ou saisie par l'équipe)
  decided_at timestamp,
  decided_by text,
  decision_note text,
  -- Facture créée à partir du devis
  invoice_id text REFERENCES invoice(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_org ON quote (organization_id, issue_date DESC);

CREATE TABLE IF NOT EXISTS quote_item (
  id text PRIMARY KEY,
  quote_id text NOT NULL REFERENCES quote(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  description text NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit_price numeric(14,3) NOT NULL DEFAULT 0,
  tax_rate numeric(5,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS quote_item_quote ON quote_item (quote_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
