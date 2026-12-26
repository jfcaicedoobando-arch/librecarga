-- La integración exige denegación por defecto, incluso después de los GRANT del arnés.
-- Devolver sólo las tablas comprobadas para el control de cobertura de políticas.
CREATE OR REPLACE FUNCTION pg_temp.librepaq_private_tables() RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE
  tables text[] := ARRAY['lp_connections','lp_outbox','lp_history','lp_supplier_credit_ends','lp_before_cancellation','lp_admin_log','lp_admin_alerts','lp_exception_steps',
    'banco_originales','banco_evidencias','banco_aplicaciones','banco_revision','invoice_expediente',
    'banco_estados','banco_versiones','banco_pdf_fuentes','banco_pdf_decisiones','mcp_accesos','mcp_solicitudes','mcp_oauth_accesos','embarque_terminaciones','lp_bank_pulse'];
  item text;
  target regclass;
  principal text;
  permission text;
BEGIN
  -- Las vistas no tienen políticas propias y no forman parte de la lista
  -- de tablas RLS. Comprobar sus permisos antes y después del GRANT general.
  FOREACH item IN ARRAY ARRAY['lp_financial_sources_before_dates','lp_financial_sources',
                               'lp_paid_commissions','lp_commission_origins'] LOOP
    target := format('public.%I',item)::regclass;
    FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF has_table_privilege(principal,target,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege(principal,target,'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Acceso directo inesperado de % a la vista %',principal,target;
      END IF;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname ~ '^lp_'
    AND (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE'))) THEN
    RAISE EXCEPTION 'Acceso directo inesperado de cliente a una función interna de LibrePaq';
  END IF;
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname ~ '^_mcp_'
    AND (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE')
      OR has_function_privilege('service_role',oid,'EXECUTE'))) THEN
    RAISE EXCEPTION 'Acceso directo inesperado a una función interna de MCP';
  END IF;
  FOREACH item IN ARRAY tables LOOP
    target := format('public.%I',item)::regclass;
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=target AND relkind='r' AND relrowsecurity)
       OR EXISTS (SELECT FROM pg_policy WHERE polrelid=target) THEN
      RAISE EXCEPTION 'LibrePaq requiere RLS sin políticas de cliente en %',target;
    END IF;
    FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF principal='service_role' AND item NOT IN ('lp_supplier_credit_ends','lp_before_cancellation','lp_admin_log','lp_admin_alerts','lp_exception_steps',
        'banco_originales','banco_evidencias','banco_aplicaciones','banco_revision','invoice_expediente',
        'banco_estados','banco_versiones','banco_pdf_fuentes','banco_pdf_decisiones','mcp_accesos','mcp_solicitudes','mcp_oauth_accesos','embarque_terminaciones','lp_bank_pulse') THEN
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
