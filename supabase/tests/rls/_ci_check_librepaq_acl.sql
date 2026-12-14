-- La integración exige denegación por defecto, incluso después de los GRANT del arnés.
-- Devolver sólo las tablas comprobadas para el control de cobertura de políticas.
CREATE OR REPLACE FUNCTION pg_temp.librepaq_private_tables() RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE
  tables text[] := ARRAY['lp_connections','lp_outbox','lp_history','lp_supplier_credit_ends','lp_before_cancellation','lp_admin_log','lp_admin_alerts'];
  item text;
  target regclass;
  principal text;
  permission text;
BEGIN
  FOREACH item IN ARRAY tables LOOP
    target := format('public.%I',item)::regclass;
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=target AND relkind='r' AND relrowsecurity)
       OR EXISTS (SELECT FROM pg_policy WHERE polrelid=target) THEN
      RAISE EXCEPTION 'LibrePaq requiere RLS sin políticas de cliente en %',target;
    END IF;
    FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF principal='service_role' AND item NOT IN ('lp_supplier_credit_ends','lp_before_cancellation','lp_admin_log','lp_admin_alerts') THEN
        FOREACH permission IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
          IF NOT has_table_privilege(principal,target,permission) THEN
            RAISE EXCEPTION 'Falta % de service_role en %',permission,target;
          END IF;
        END LOOP;
      ELSIF has_table_privilege(principal,target,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege(principal,target,'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Acceso directo inesperado de % en %',principal,target;
      END IF;
    END LOOP;
  END LOOP;
  RETURN tables;
END $$;
