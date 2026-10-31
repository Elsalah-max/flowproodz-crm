-- Verrouille les tables : aucun accès via l'API publique de Supabase (anon / authenticated).
-- L'application se connecte directement avec le rôle propriétaire, qui n'est pas concerné.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user','session','account','verification','organization','member',
                           'company','contact','deal','activity','conversation','message','_migrations']
  LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
