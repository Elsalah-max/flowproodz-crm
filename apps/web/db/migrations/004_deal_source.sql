-- Source de l'opportunité (pipeline par canal sur le tableau de bord).
ALTER TABLE deal ADD COLUMN IF NOT EXISTS source text;
