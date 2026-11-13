-- Classification par secteur d'activité (immobilier, restauration, santé…) pour les sociétés et les contacts,
-- même liste de secteurs que celle utilisée pour le profil de l'Agent.

ALTER TABLE company ADD COLUMN IF NOT EXISTS sector text;
ALTER TABLE contact ADD COLUMN IF NOT EXISTS sector text;
