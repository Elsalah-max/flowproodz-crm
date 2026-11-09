-- Factures récurrentes : un modèle (client, lignes, fréquence) qui crée une facture à chaque échéance (tâche du matin).
CREATE TABLE IF NOT EXISTS invoice_recurrence (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  -- active, paused, ended (date de fin dépassée)
  status text NOT NULL DEFAULT 'active',
  company_id text REFERENCES company(id) ON DELETE SET NULL,
  contact_id text REFERENCES contact(id) ON DELETE SET NULL,
  client_name text NOT NULL,
  client_address text,
  client_tax_id text,
  client_email text,
  template text NOT NULL DEFAULT 'classique',
  apply_stamp boolean NOT NULL DEFAULT false,
  withholding_rate numeric(5,2) NOT NULL DEFAULT 0,
  notes text,
  -- [{ description, quantity, unitPrice, taxRate }]
  items jsonb NOT NULL,
  -- 1 = chaque mois, 3 = trimestre, 6 = semestre, 12 = année
  interval_months integer NOT NULL DEFAULT 1,
  -- Jour du mois d'origine (31 → dernier jour des mois plus courts).
  anchor_day integer NOT NULL,
  next_date date NOT NULL,
  end_date date,
  terms_days integer NOT NULL DEFAULT 30,
  -- draft : facture créée en brouillon à vérifier ; send : envoyée automatiquement par e-mail au client
  mode text NOT NULL DEFAULT 'draft',
  generated_count integer NOT NULL DEFAULT 0,
  last_invoice_id text,
  last_run_at timestamp,
  last_error text,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_recurrence_due_idx ON invoice_recurrence (next_date) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS invoice_recurrence_org_idx ON invoice_recurrence (organization_id);

ALTER TABLE invoice ADD COLUMN IF NOT EXISTS recurrence_id text REFERENCES invoice_recurrence(id) ON DELETE SET NULL;
