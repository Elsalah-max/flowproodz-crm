-- Guide de démarrage : carte « Bien démarrer » masquable par espace, message de bienvenue vu une fois par utilisateur.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS onboarding_hidden_at timestamp;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS welcomed_at timestamp;
-- Les comptes qui existent déjà ne reçoivent pas le message de bienvenue (il est pour les nouveaux).
UPDATE "user" SET welcomed_at = now() WHERE welcomed_at IS NULL;
