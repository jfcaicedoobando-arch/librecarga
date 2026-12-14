-- ============================================================================
-- Verificador de cobertura RLS.
-- Corre después de aplicar todas las migraciones. Falla CI si encuentra:
--
--   1. Tablas en `public` con RLS habilitado pero CERO policies.
--      → la tabla no es legible para nadie excepto bypass roles → los tests
--        de "user_b no debe ver X" pasarían trivialmente con count=0.
--
--   2. Tablas en `public` SIN RLS habilitado (excluyendo whitelist).
--      → la Data API expondría todas las filas.
--
-- Whitelist: tablas que legítimamente no necesitan RLS (configuración global
-- pública, catálogos compartidos, tablas internas no expuestas).
-- ============================================================================

\ir _ci_exempt_tables.sql
\ir _ci_check_librepaq_acl.sql

DO $$

DECLARE
  rec record;
  fail_count int := 0;
  missing_policies text := '';
  missing_rls text := '';
  -- Whitelist centralizada en _ci_exempt_tables.sql (categoría 'sin-rls').
  whitelist text[] := pg_temp.tablas_exentas('sin-rls');
  private_tables text[] := pg_temp.librepaq_private_tables();

BEGIN
  -- 1) Tablas con RLS pero sin policies
  FOR rec IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relrowsecurity = true
       AND NOT EXISTS (
         SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
       )
       AND c.relname <> ALL(private_tables)
       AND c.relname <> ALL(whitelist)
  LOOP
    missing_policies := missing_policies || E'\n  - ' || rec.relname;
    fail_count := fail_count + 1;
  END LOOP;

  -- 2) Tablas sin RLS (excluyendo whitelist)
  FOR rec IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relrowsecurity = false
       AND c.relname <> ALL(whitelist)
  LOOP
    missing_rls := missing_rls || E'\n  - ' || rec.relname;
    fail_count := fail_count + 1;
  END LOOP;

  IF fail_count > 0 THEN
    RAISE EXCEPTION E'RLS COVERAGE FAIL (% problemas):\n\nTablas con RLS pero SIN policies:%\n\nTablas SIN RLS:%\n\nSi alguna es intencional, agregarla al catálogo _ci_exempt_tables.sql (categoría sin-rls)',
      fail_count,
      coalesce(nullif(missing_policies, ''), E'\n  (ninguna)'),
      coalesce(nullif(missing_rls, ''), E'\n  (ninguna)');
  END IF;

  RAISE NOTICE '✓ RLS coverage OK — políticas de negocio y denegación de acceso a tablas privadas comprobadas';
END $$;
