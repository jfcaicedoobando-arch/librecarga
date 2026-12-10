-- Read-only preflight for the existing write RPC. No grants on the writer change.
CREATE FUNCTION public.pricing_vinculo_cliente_disponible() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $body$
DECLARE
  writer regprocedure := to_regprocedure('public.crm_vincular_cotizacion_cliente_pricing(uuid,uuid,uuid,uuid)');
  source text;
  v_catalog jsonb;
  v_helpers jsonb;
  v_policies jsonb;
BEGIN
  IF auth.uid() IS NULL OR writer IS NULL OR NOT has_function_privilege(current_user, writer, 'EXECUTE') THEN
    RETURN false;
  END IF;
  -- Use the pins of the installed writer, including reviewed forward updates.
  SELECT prosrc INTO source FROM pg_catalog.pg_proc WHERE oid = writer;
  v_policies := nullif(split_part(source, '$policies$', 2), '')::jsonb;
  v_helpers := nullif(split_part(source, '$helpers$', 2), '')::jsonb;
  IF v_policies IS NULL OR v_helpers IS NULL THEN RETURN false; END IF;
  SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) INTO v_catalog
    FROM pg_catalog.pg_policies p WHERE schemaname='public'
    AND tablename IN ('clientes','costeo_agentes','costeo_tarifas','cotizaciones','crm_etapas_pipeline','crm_oportunidades','crm_solicitudes_pricing','organization_members');
  IF v_catalog IS DISTINCT FROM v_policies THEN
    RETURN false;
  END IF;
  SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,
    'source_md5',md5(p.prosrc),'config',p.proconfig,'security_definer',p.prosecdef,
    'volatility',p.provolatile) ORDER BY p.oid::regprocedure::text) INTO v_catalog
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('_crm_es_pricing','current_agente_id','current_agente_org','current_user_client_ids','current_user_org_id','default_user_org_id','es_admin_catalogo','get_user_org_ids','has_role','is_org_admin','is_org_member','org_scope','puede_escribir_cotizaciones','rls_tenant_scope_ok','roles_jerarquia');
  IF v_catalog IS DISTINCT FROM v_helpers THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('clientes','costeo_agentes','costeo_tarifas','cotizaciones','crm_etapas_pipeline','crm_oportunidades','crm_solicitudes_pricing','organization_members')
      AND (NOT c.relrowsecurity OR NOT has_table_privilege('authenticated',c.oid,'SELECT')))
     OR NOT has_table_privilege('authenticated','public.cotizaciones','UPDATE')
     OR NOT has_table_privilege('authenticated','public.crm_oportunidades','UPDATE') THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$body$;
REVOKE ALL ON FUNCTION public.pricing_vinculo_cliente_disponible() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pricing_vinculo_cliente_disponible() TO authenticated;

-- PostgREST computed field: filter before range/count, with the caller's row policies.
CREATE FUNCTION public.estado_bandeja_pricing(public.crm_solicitudes_pricing) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $body$
  SELECT CASE WHEN $1.estado <> 'cancelada' AND EXISTS (
    SELECT 1 FROM public.cotizaciones c
    WHERE c.organization_id = $1.organization_id AND c.pricing_solicitud_id = $1.id
      AND c.deleted_at IS NULL AND c.estado <> 'Archivada'
      AND ($1.recotizada_at IS NULL OR c.created_at >= $1.recotizada_at)
  ) THEN 'cotizada' ELSE $1.estado END;
$body$;
REVOKE ALL ON FUNCTION public.estado_bandeja_pricing(public.crm_solicitudes_pricing) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estado_bandeja_pricing(public.crm_solicitudes_pricing) TO authenticated;
