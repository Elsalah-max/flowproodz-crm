-- Adresse e-mail du client sur la facture (envoi par e-mail) + date du dernier envoi.
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS client_email text;
ALTER TABLE invoice ADD COLUMN IF NOT EXISTS emailed_at timestamp;
