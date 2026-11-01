-- Dépenses de l'entreprise (salaires, loyer, fournisseurs…) : base du calcul du bénéfice dans « Résultats ».
CREATE TABLE IF NOT EXISTS expense (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  spent_at date NOT NULL,
  category text NOT NULL,
  label text NOT NULL,
  amount numeric(14, 3) NOT NULL,
  supplier text,
  notes text,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expense_org_date_idx ON expense (organization_id, spent_at DESC);
ALTER TABLE expense ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
