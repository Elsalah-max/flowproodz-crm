-- Monnaie par espace (dinar tunisien par défaut).
ALTER TABLE organization ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'TND';
