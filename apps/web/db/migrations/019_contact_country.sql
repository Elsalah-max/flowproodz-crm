-- Pays du contact (code ISO à deux lettres, ex. TN, MA, FR). Vide : deviné à l'affichage depuis l'indicatif du téléphone.
ALTER TABLE contact ADD COLUMN IF NOT EXISTS country text;
