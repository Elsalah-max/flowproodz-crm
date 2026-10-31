-- Administrateur de la plateforme (éditeur du CRM), indépendant de l'adresse e-mail.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS platform_admin boolean NOT NULL DEFAULT false;

-- Installations existantes : le plus ancien compte devient administrateur s'il n'y en a pas encore.
UPDATE "user" SET platform_admin = true
WHERE id = (SELECT id FROM "user" ORDER BY created_at LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "user" WHERE platform_admin);
