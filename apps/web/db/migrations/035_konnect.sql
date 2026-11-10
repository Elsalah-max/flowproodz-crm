-- Paiement en ligne avec Konnect (carte bancaire, e-DINAR, wallet).
-- Compte Konnect de l'espace : ses clients paient leurs factures depuis le lien de la facture.
CREATE TABLE IF NOT EXISTS integration_konnect (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  api_key_enc text NOT NULL,
  wallet_id text NOT NULL,
  sandbox boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now()
);

-- Paiement en ligne lancé (facture d'un client, ou abonnement Flowproodz) et son suivi.
CREATE TABLE IF NOT EXISTS online_payment (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  -- invoice : facture payée par le client de l'espace ; subscription : abonnement payé à Flowproodz
  purpose text NOT NULL,
  invoice_id text REFERENCES invoice(id) ON DELETE CASCADE,
  payment_ref text NOT NULL UNIQUE,
  pay_url text NOT NULL,
  amount numeric(14,3) NOT NULL,
  currency text NOT NULL,
  months integer,
  -- pending, completed
  status text NOT NULL DEFAULT 'pending',
  created_at timestamp NOT NULL DEFAULT now(),
  completed_at timestamp
);
CREATE INDEX IF NOT EXISTS online_payment_invoice_idx ON online_payment (invoice_id, status);
