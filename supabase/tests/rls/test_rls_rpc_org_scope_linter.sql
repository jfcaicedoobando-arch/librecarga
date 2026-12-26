-- ============================================================================
-- Suite RLS — Linter de ancla tenant en RPCs SECURITY DEFINER (Ola 8, H3/M-13)
-- ============================================================================
-- Regla: TODA función `public` SECURITY DEFINER ejecutable por `authenticated`
-- debe referenciar en su cuerpo al menos un ANCLA de tenant:
--   organization_id · organization_members · current_user_org_id ·
--   default_user_org_id · has_role_in_org · has_any_role_in_org(_exact) ·
--   current_agente_org · current_agente_id · current_user_client_ids ·
--   client_users · agente_users · llamada a org_scope()
-- (mismo criterio de anclas que test_rls_policy_linter.sql, más los helpers
-- de identidad por org/agente que envuelven esas tablas).
-- La delegación de 0222 se prueba por firma, definición completa y permisos
-- de ambas funciones, y con dos organizaciones en test_rls_invoice_documentar.
--
-- Motivo: la clase de bugs cross-tenant de la Ola 1 (RPC que chequea rol
-- global en user_roles y opera sobre IDs de otra org). Las RPCs nuevas deben
-- autorizar por membresía en la org del documento (Ola 8).
--
-- Recortes deliberados del análisis estático:
--   · Se excluyen funciones que devuelven `trigger`: no son invocables por
--     PostgREST/RPC (sólo como trigger), auditarlas aquí sería ruido.
--   · La comparación es textual sobre prosrc: una función que menciona
--     organization_id pero lo usa mal NO pasa el linter (no es su objetivo);
--     una función pura que no toca tablas tenant queda en la whitelist.
--
-- WHITELIST CONGELADA (inventario real 2026-08-27, hecho por replay de
-- migraciones sobre base limpia + verificación contra la BD local):
--   53 funciones. El review estimó ~38 contando sólo las que leen
--   `user_roles` directamente; el patrón textual también captura helpers
--   puros (conversión de moneda, colas de email) y funciones-por-ID cuya
--   tenancy la garantiza el caller vía RLS — deuda real pero distinta.
--   Delta documentado: 42 = 11 helpers de rol/plataforma + 3 portal/token +
--   6 colas/jobs + 6 cálculo puro + 16 funciones-por-ID (deuda por-ID).
--   FIX4 tanda 4: 8 entradas salieron de la whitelist porque la lista
--   canónica service_role-only (_ci_service_role_only.sql) las re-cierra en
--   CI igual que en prod (enqueue_email, read_email_batch, delete_email,
--   move_to_dlq, marcar_facturas_vencidas, crm_backfill_cotizaciones_sin_
--   oportunidad, seed_demo_organization_guarded, _recalc_estado_proveedor_
--   factura): ya no son ejecutables por authenticated en el snapshot.
--
-- Cómo mantenerla:
--   · RPC NUEVA sin ancla → el linter falla: añade el ancla, NO la whitelist.
--   · Función whitelisteada que gana ancla o deja de existir → el linter
--     falla con "entrada muerta": bórrala de la lista (deuda saldada).
--
-- Cómo ejecutarlo:
--   psql "$DATABASE_URL" -f supabase/tests/rls/test_rls_rpc_org_scope_linter.sql
-- ============================================================================

BEGIN;

DO $$
DECLARE
  flagged text[];
  fuera text[];
  muertas text[];
  delegada oid;
  anclas text := '(organization_id|organization_members|current_user_org_id|default_user_org_id|has_role_in_org|has_any_role_in_org|current_agente_org|current_agente_id|current_user_client_ids|client_users|agente_users|\morg_scope[[:space:]]*\()';
  whitelist text[] := ARRAY[
    -- ── A. Helpers de rol/plataforma: el rol de plataforma vive en
    --    user_roles por diseño (super_admin está PROHIBIDO en
    --    organization_members); son los helpers que las demás RPCs llaman.
    'has_role',
    'has_any_role',
    'es_escritor_financiero',
    'es_admin_catalogo',
    'is_finance',
    'is_operations',
    'is_sales',
    'can_admin_tenant',
    'can_view_financials',
    'puede_escribir_cotizaciones',
    -- rls_tenant_scope_ok usa org_scope(): ya no necesita excepción.
    -- ── B. Portal/token público: identidad por token firmado, no por org
    --    (mismo criterio que la whitelist anon de FIX-45).
    'portal_obtener_proforma_por_token',
    'log_client_error_v1',
    -- 0204 cerró check_ratelimit a service_role (sólo callers SECURITY DEFINER).
    -- ── C. Colas y jobs internos (cron/edge/service): operan tablas de
    --    infraestructura global (email, logs, webhooks), no documentos tenant.
    -- Drizzle 0134 closed email_queue_dispatch to service_role.
    -- Drizzle 0051 closed this job to service_role; the CI ACL catalog
    -- preserves that boundary, so purgar_facturapi_webhook_eventos is no debt.
    'seed_demo_organization',
    -- ── D. Cálculo puro / conversión / estado derivado: reciben IDs o
    --    importes, no leen tablas tenant directamente o son helpers de
    --    aritmética de moneda. idempotency_store es por (key, user_id),
    --    patrón personal ya exento en el linter de policies.
    'a_mxn_doc',
    'tc_dof_vigente',
    'tc_para_documento',
    -- v13.782.0 (Sub-ola D): helpers de paridad DOF; leen sólo el catálogo
    -- global de tipos de cambio (tabla no-tenant) y reciben importes/fechas.
    'tc_dof_moneda',
    'convertir_monto_dof',
    -- v13.821.3: idempotency_store salió de la whitelist — desde la Ola P1
    -- ancla por organización (PK compuesta), así que ya no es deuda.

    -- ── E. Deuda real por-ID: saldada en Drizzle 0133 y 0134 (cerradas a
    --    service_role o ancladas a org_scope/rls_tenant_scope_ok).
    -- ── F. Helpers de visibilidad por rol efectivo (v13.773.0, enmascarado
    --    de costos) y los wrappers de tablero que los usan. Los helpers
    --    delegan en `has_any_role_efectivo`, que SÍ resuelve membresía por
    --    org; los wrappers sólo llaman a `*_datos()` (service_role-only y
    --    anclados) y enmascaran el jsonb según el rol. No leen tablas tenant.
    'puede_ver_costos_cotizacion',
    'puede_ver_costos_dashboard',
    'puede_ver_dashboard_direccion',
    'dashboard_summary',
    'dashboard_details',
    -- Wrappers delgados que delegan de inmediato a helpers anclados al tenant
    -- (`_cerrar_embarque_confirmado`, `_cxc_org_contador` + `_cxc_calcular_corte`).
    'cerrar_embarque',
    'forzar_cierre_embarque',
    'previsualizar_corte_cxc'
  ];
BEGIN
  -- Regresión: reconocer el helper oficial, no un nombre parecido ni una RPC sin ancla.
  IF 'SELECT public.org_scope()' !~* anclas
     OR 'SELECT public.org_scope ()' !~* anclas
     OR 'SELECT public.fake_org_scope()' ~* anclas
     OR 'SELECT public.org_scope_backup()' ~* anclas
     OR 'SELECT * FROM public.facturas WHERE id = p_id' ~* anclas THEN
    RAISE EXCEPTION 'RPC ORG-SCOPE LINTER FAIL: regresión en la detección de anclas';
  END IF;

  -- 0222 valida la factura antes de leer o escribir mediante el cuerpo privado
  -- de 0217. Este exige org_scope(), membresía y proveedor y factura de esa org.
  -- Se revisaron ambas definiciones en PG 17. Si cambia cualquiera, revisar la
  -- delegación de nuevo. Nunca eximir el nombre ni otras sobrecargas.
  SELECT rpc.oid INTO delegada
    FROM pg_proc rpc JOIN pg_proc interno ON interno.proowner = rpc.proowner
   WHERE rpc.oid = 'public.invoice_documentar(uuid,jsonb)'::regprocedure
     AND interno.oid = 'public.invoice_documentar_previo(uuid,jsonb)'::regprocedure
     AND interno.prosrc ~* anclas
     AND has_function_privilege('authenticated', rpc.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', rpc.oid, 'EXECUTE')
     AND NOT has_function_privilege('authenticated', interno.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', interno.oid, 'EXECUTE')
     AND NOT has_function_privilege('service_role', interno.oid, 'EXECUTE')
     AND encode(sha256(convert_to(replace(pg_get_functiondef(rpc.oid), chr(13), ''), 'UTF8')), 'hex')
         = '1e1ff84a6e52da220742ab6ee89bbcae6db924eb2da35c0f604f98665be99339'
     AND encode(sha256(convert_to(replace(pg_get_functiondef(interno.oid), chr(13), ''), 'UTF8')), 'hex')
         = '0b584b342cdf1a0c3e8206954420c9192e008b43f71f7102ba1b7ab0744b4a22';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RPC ORG-SCOPE LINTER FAIL: revisar definición, permisos y delegación de invoice_documentar a invoice_documentar_previo';
  END IF;

  -- Funciones SECURITY DEFINER ejecutables por authenticated SIN ancla tenant.
  SELECT array_agg(p.proname ORDER BY p.proname)
    INTO flagged
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prosecdef = true
     AND p.prokind = 'f'
     AND p.prorettype <> 'pg_catalog.trigger'::regtype
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND p.oid IS DISTINCT FROM delegada
     AND p.prosrc !~* anclas;

  -- 1) Nuevas sin ancla y fuera de la whitelist → FAIL.
  SELECT array_agg(f ORDER BY f)
    INTO fuera
    FROM unnest(COALESCE(flagged, '{}'::text[])) AS f
   WHERE f <> ALL (whitelist);

  IF fuera IS NOT NULL AND array_length(fuera, 1) > 0 THEN
    RAISE EXCEPTION E'RPC ORG-SCOPE LINTER FAIL: función(es) SECURITY DEFINER ejecutables por authenticated SIN ancla tenant y fuera de la whitelist congelada:\n  %\nAñade una referencia de tenant (organization_id / has_any_role_in_org / current_user_org_id…) a la RPC; no amplíes la whitelist sin documentar la excepción.', fuera;
  END IF;

  -- 2) Entradas muertas: whitelisteada y ya con ancla, o inexistente → FAIL
  --    (deuda saldada o drift de inventario; quitar la entrada).
  SELECT array_agg(w ORDER BY w)
    INTO muertas
    FROM unnest(whitelist) AS w
   WHERE w <> ALL (COALESCE(flagged, '{}'::text[]));

  IF muertas IS NOT NULL AND array_length(muertas, 1) > 0 THEN
    RAISE EXCEPTION E'RPC ORG-SCOPE LINTER FAIL: entrada(s) muertas en la whitelist (ya tienen ancla tenant o ya no existen):\n  %\nQuítalas de la lista — la deuda congelada sólo puede BAJAR.', muertas;
  END IF;

  RAISE NOTICE '✓ test_rls_rpc_org_scope_linter: 0 hallazgos; whitelist congelada en % funciones (inventario 2026-08-27)', array_length(whitelist, 1);
END;
$$;

ROLLBACK;
