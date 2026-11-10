-- Rattrapage : la colonne des e-mails de rappel du guide avait été ajoutée au fichier 030 après son application en production.
-- Sans danger si elle existe déjà.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS onboarding_reminder integer NOT NULL DEFAULT 0;
-- Les espaces existants (plus d'un jour) ne reçoivent pas les rappels du guide.
UPDATE organization SET onboarding_reminder = 3 WHERE onboarding_reminder = 0 AND created_at < now() - interval '1 day';
