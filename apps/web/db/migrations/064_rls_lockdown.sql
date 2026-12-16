-- Verrouillage RLS complet (audit sécurité) : les migrations après 027 avaient cessé
-- d'activer le RLS / de révoquer les rôles API sur leurs nouvelles tables (agent_*,
-- two_factor, contact_brief, media_*, paiements, intégrations Google, etc.).
-- L'application se connecte avec le rôle propriétaire de la base, qui n'est pas concerné
-- par le RLS : aucun impact sur le fonctionnement. Les rôles anon/authenticated
-- (API publique Supabase/PostgREST) n'ont, eux, aucun droit sur ces tables.
DO $$
DECLARE t text;
BEGIN
  -- 1) RLS sur TOUTES les tables publiques existantes au moment de l'exécution.
  --    Aucune politique créée = aucun accès pour anon/authenticated (deny by default).
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;

  -- 2) Retrait des privilèges des rôles API publique sur toutes les tables et séquences.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
  END IF;

  -- 3) Futures tables créées par ce rôle : plus de privilèges par défaut pour les rôles API.
  BEGIN
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon';
  EXCEPTION WHEN OTHERS THEN NULL; -- rôle absent (PostgreSQL hors Supabase) : rien à retirer
  END;
  BEGIN
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END $$;
