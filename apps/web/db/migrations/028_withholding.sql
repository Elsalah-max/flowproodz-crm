-- Retenue à la source : le client retient un pourcentage du TTC et le verse à l'État ; il remet un certificat.
-- Le client paie donc « net à payer » = total TTC − retenue. La facture est soldée quand ce net est encaissé.

ALTER TABLE invoice ADD COLUMN IF NOT EXISTS withholding_rate numeric(5,2) NOT NULL DEFAULT 0;
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS withholding numeric(14,3) NOT NULL DEFAULT 0;
-- Certificat de retenue remis par le client (référence TEJ ou numéro) et date de réception.
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS withholding_cert_ref text;
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS withholding_cert_date date;

-- Taux proposé par défaut et seuil (TTC) à partir duquel le CRM le suggère.
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS withholding_rate numeric(5,2) NOT NULL DEFAULT 1;
ALTER TABLE billing_settings ADD COLUMN IF NOT EXISTS withholding_threshold numeric(14,3) NOT NULL DEFAULT 1000;
