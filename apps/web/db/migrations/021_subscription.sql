-- Abonnement des clients : date de fin (vide = illimité), suspension manuelle, dernier rappel envoyé.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS paid_until date;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS suspended_at timestamp;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS last_reminder text;
-- Invitation : durée offerte à l'inscription (mois, 0 = illimité) et date d'envoi de l'e-mail.
ALTER TABLE signup_invite ADD COLUMN IF NOT EXISTS months integer NOT NULL DEFAULT 1;
ALTER TABLE signup_invite ADD COLUMN IF NOT EXISTS email_sent_at timestamp;
