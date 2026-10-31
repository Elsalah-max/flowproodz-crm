-- Module facturation : réglages de l'émetteur, factures, lignes et paiements.
CREATE TABLE IF NOT EXISTS billing_settings (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  legal_name text,
  address text,
  tax_id text,
  phone text,
  email text,
  bank_details text,
  default_tax_rate numeric(5,2) NOT NULL DEFAULT 19,
  payment_terms_days integer NOT NULL DEFAULT 30,
  default_template text NOT NULL DEFAULT 'classique',
  prefix text NOT NULL DEFAULT 'FAC',
  next_number integer NOT NULL DEFAULT 1,
  stamp_amount numeric(14,3) NOT NULL DEFAULT 0,
  footer_note text,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoice (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  company_id text REFERENCES company(id) ON DELETE SET NULL,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  deal_id text REFERENCES deal(id) ON DELETE SET NULL,
  client_name text NOT NULL,
  client_address text,
  client_tax_id text,
  issue_date date NOT NULL,
  due_date date NOT NULL,
  template text NOT NULL DEFAULT 'classique',
  currency text NOT NULL,
  subtotal numeric(14,3) NOT NULL DEFAULT 0,
  tax_total numeric(14,3) NOT NULL DEFAULT 0,
  stamp numeric(14,3) NOT NULL DEFAULT 0,
  total numeric(14,3) NOT NULL DEFAULT 0,
  notes text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (organization_id, number)
);

CREATE TABLE IF NOT EXISTS invoice_item (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoice(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  description text NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit_price numeric(14,3) NOT NULL DEFAULT 0,
  tax_rate numeric(5,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invoice_payment (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoice(id) ON DELETE CASCADE,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  amount numeric(14,3) NOT NULL,
  paid_at date NOT NULL,
  method text NOT NULL DEFAULT 'virement',
  reference text,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS invoice_org_idx ON invoice (organization_id, status, due_date);
CREATE INDEX IF NOT EXISTS invoice_item_idx ON invoice_item (invoice_id, position);
CREATE INDEX IF NOT EXISTS invoice_payment_idx ON invoice_payment (organization_id, paid_at);

-- Verrouillage (API publique Supabase) : l'application accède aux tables en direct.
ALTER TABLE billing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_payment ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
