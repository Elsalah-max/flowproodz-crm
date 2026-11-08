-- Prix de l'abonnement de chaque client (hors taxes, pour la période billing_months) et coordonnées de facturation.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS price numeric(14,3);
ALTER TABLE organization ADD COLUMN IF NOT EXISTS billing_months integer NOT NULL DEFAULT 12;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS billing_tax_id text;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS billing_address text;

-- Paiements d'abonnement reçus des clients (tableau de bord vendeur), liés à la facture créée dans l'espace de l'administrateur.
CREATE TABLE IF NOT EXISTS subscription_payment (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  amount numeric(14,3) NOT NULL,
  currency text NOT NULL,
  months integer NOT NULL,
  paid_at date NOT NULL,
  method text NOT NULL DEFAULT 'virement',
  period_from date,
  period_to date,
  invoice_id text REFERENCES invoice(id) ON DELETE SET NULL,
  invoice_number text,
  emailed_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscription_payment_paid_idx ON subscription_payment (paid_at);

-- Résumé du matin : activé par défaut, langue de l'e-mail, dernier envoi (évite les doublons).
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS daily_digest boolean NOT NULL DEFAULT true;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS mail_lang text NOT NULL DEFAULT 'fr';
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS last_digest date;

ALTER TABLE subscription_payment ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
