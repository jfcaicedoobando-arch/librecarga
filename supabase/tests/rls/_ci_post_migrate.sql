\ir _ci_check_isr_resico_acl.sql
\ir _ci_check_factura_resico_totales_acl.sql
\ir _ci_check_isr_resico_comercial_acl.sql
\ir _ci_check_perfil_fiscal_acl.sql
-- Verify the real replay state before any harness grant can mask drift.
\ir _ci_check_global_catalog_acl.sql

-- Fail before blanket grants if either disabled Pricing lineage function leaked.
\ir _ci_check_pricing_lineage_acl.sql

\ir _ci_check_cotizacion_vendedor_acl.sql

-- 0066 must already have closed both trigger-only broker helpers.
\ir _ci_check_broker_trigger_acl.sql

-- Historical private lookup helpers must be closed before CI touches ACLs.
\ir _ci_check_broker_helper_acl.sql

-- Drizzle 0017 trigger helpers are owner-only, including for service_role.
-- Check the replay BEFORE any CI grant/revoke can hide an existing leak.
-- Keep the assertion session-local and reuse it on the final harness state.
CREATE FUNCTION pg_temp._ci_check_crm_empresa_owner_acl() RETURNS void
LANGUAGE plpgsql AS $crm_empresa_owner_acl$
DECLARE
  v_signature text;
  v_oid oid;
  v_proc pg_catalog.pg_proc%ROWTYPE;
  v_owner oid := pg_catalog.to_regrole('postgres');
  v_role text;
  v_found integer := 0;
BEGIN
  IF current_user <> 'postgres' OR session_user <> current_user OR v_owner IS NULL
     OR pg_catalog.to_regrole('anon') IS NULL
     OR pg_catalog.to_regrole('authenticated') IS NULL
     OR pg_catalog.to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION 'CI_CRM_EMPRESA_OWNER_ACL: exact owner and client roles required';
  END IF;
  FOREACH v_signature IN ARRAY ARRAY[
    'public._crm_empresa_no_borrar_cliente()',
    'public._crm_empresa_no_delete_fisico()'
  ] LOOP
    v_oid := pg_catalog.to_regprocedure(v_signature);
    IF v_oid IS NULL THEN CONTINUE; END IF;
    v_found := v_found + 1;
    SELECT * INTO STRICT v_proc FROM pg_catalog.pg_proc WHERE oid = v_oid;
    IF v_proc.proowner IS DISTINCT FROM v_owner OR v_proc.prokind <> 'f'
       OR v_proc.prorettype <> 'pg_catalog.trigger'::regtype OR v_proc.prosecdef
       OR v_proc.proacl IS NULL
       OR (SELECT count(*) FROM pg_catalog.aclexplode(v_proc.proacl)) <> 1
       OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(v_proc.proacl) a
         WHERE a.grantor <> v_owner OR a.grantee <> v_owner
           OR a.is_grantable OR a.privilege_type <> 'EXECUTE') THEN
      RAISE EXCEPTION 'CI_CRM_EMPRESA_OWNER_ACL: exact owner-only invoker trigger required for %', v_signature;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF pg_catalog.has_function_privilege(v_role, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION 'CI_CRM_EMPRESA_OWNER_ACL: unexpected EXECUTE for % on %', v_role, v_signature;
      END IF;
    END LOOP;
  END LOOP;
  -- Both absent is the pre-0017 replay; a partial replay must fail closed.
  IF v_found = 1 THEN
    RAISE EXCEPTION 'CI_CRM_EMPRESA_OWNER_ACL: incomplete Drizzle 0017 replay';
  END IF;
END
$crm_empresa_owner_acl$;
SELECT pg_temp._ci_check_crm_empresa_owner_acl();

-- ============================================================================
-- Post-migración CI: relaja restricciones que dependen de GoTrue real.
--
-- Las suites RLS generan UUIDs aleatorios para usuarios simulados y los
-- pasan vía request.jwt.claims.sub. No insertan filas reales en auth.users
-- (no hay GoTrue en CI), así que los FK ... REFERENCES auth.users(id)
-- bloquearían los seeds. Soltamos esos FK únicamente en el contenedor CI.
-- ============================================================================

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT n.nspname AS schema_name,
           c.relname AS table_name,
           con.conname
      FROM pg_constraint con
      JOIN pg_class c ON c.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE con.contype = 'f'
       AND con.confrelid = 'auth.users'::regclass
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I DROP CONSTRAINT %I',
      r.schema_name, r.table_name, r.conname
    );
  END LOOP;
END $$;

-- ============================================================================
-- GRANTs por defecto del esquema public.
-- Supabase Cloud los aplica vía Data API; en el Postgres bare de CI hay que
-- emitirlos explícitamente o cualquier SELECT bajo el rol authenticated
-- falla con "permission denied". RLS sigue siendo el único gate de aislamiento.
-- ============================================================================
\ir _ci_selector148_capture_acl.sql
\ir _ci_check_librepaq_acl.sql
SELECT pg_temp.librepaq_private_tables();

-- Las funciones internas del puente no otorgaban EXECUTE ni a service_role.
-- Conservar esa distinción antes de aplicar los permisos masivos del arnés.
CREATE TEMP TABLE _ci_lp_functions AS
  SELECT oid::regprocedure AS fn, has_function_privilege('service_role',oid,'EXECUTE') AS server_access
  FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname ~ '^lp_' AND prokind='f';

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
-- FIX-45-HARDENING: ya NO se otorga todo a `anon`. El grant masivo a anon
-- neutralizaba fix45_anon_execute_whitelist.sql (200+ funciones SECURITY
-- DEFINER "expuestas" artificialmente) y hacía a CI infiel a prod, donde
-- solo llegan a anon los GRANTs explícitos de las migraciones (p.ej.
-- demo_leads). USAGE en el schema se conserva.
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
-- Reponer las ACL que se acaban de comprobar antes del GRANT general.
REVOKE ALL ON public.lp_financial_sources_before_dates,public.lp_financial_sources,
  public.lp_paid_commissions,public.lp_commission_origins FROM authenticated,service_role;
REVOKE ALL ON public.lp_connections,public.lp_outbox,public.lp_history FROM authenticated;
REVOKE ALL ON public.lp_supplier_credit_ends,public.lp_before_cancellation,public.lp_admin_alerts,public.lp_admin_log,public.lp_exception_steps FROM authenticated,service_role;
REVOKE ALL ON public.banco_originales,public.banco_evidencias,public.banco_aplicaciones,public.banco_revision,public.invoice_expediente FROM authenticated,service_role;
REVOKE ALL ON public.banco_pdf_fuentes,public.banco_pdf_decisiones FROM authenticated,service_role;
REVOKE ALL ON public.banco_estados,public.banco_versiones,public.mcp_accesos,
  public.mcp_solicitudes,public.mcp_oauth_accesos,public.embarque_terminaciones,public.lp_bank_pulse FROM authenticated,service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;
-- 0231. Mantener privados la versión anterior, la prevalidación y el comparador.
REVOKE EXECUTE ON FUNCTION public.banco_estado_pdf_0230(uuid,text,jsonb),
  public.banco_pdf_para_ia(uuid,uuid,uuid,uuid), public.banco_pdf_evaluar(public.banco_estados,int,jsonb)
  FROM authenticated,service_role;
-- 0219 a 0223. El arnés conserva el acceso por las mismas RPC y roles que las migraciones.
REVOKE EXECUTE ON FUNCTION public.banco_pdf_validar(public.banco_estados,public.cuentas_bancarias,jsonb),
  public.banco_pdf_proyectar(public.banco_estados,jsonb), public.banco_pdf_solape(),
  public._mcp_perfil(uuid,uuid), public._mcp_consulta(uuid,jsonb), public._mcp_resumen(uuid,jsonb),
  public._mcp_aplicar(public.mcp_solicitudes), public.banco_version_saldo(public.bbva_movimientos,numeric),
  public.banco_version_linea(public.banco_evidencias,uuid),
  public.banco_traspaso(public.banco_evidencias,text,jsonb,date), public.invoice_cobertura(uuid,uuid,date),
  public.invoice_documentar_previo(uuid,jsonb), public._embarque_soporte(uuid,uuid,uuid)
  FROM authenticated,service_role;
-- Los auxiliares MCP se invocan exclusivamente dentro de la RPC autorizada.
REVOKE EXECUTE ON FUNCTION public._mcp_estado_bancario(public.banco_estados,public.banco_versiones,public.lp_connections),
  public._mcp_cobertura_bancaria(uuid,jsonb), public._mcp_detalle_linea_bancaria(public.banco_evidencias),
  public._mcp_detalle_bancario(uuid,jsonb), public._mcp_consulta_0220(uuid,jsonb),
  public._mcp_resumen_0220(uuid,jsonb), public._mcp_resumen_vinculos(uuid,jsonb),
  public._mcp_aplicar_0220(public.mcp_solicitudes)
  FROM authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb), public.mcp_erp(uuid,text,jsonb),
  public.banco_operar(uuid,text,jsonb), public.banco_vinculos_pdf_movimiento(uuid[]),
  public.invoice_documentar(uuid,jsonb), public.invoice_control(uuid),
  public.embarque_terminacion(uuid,uuid,jsonb), public.embarque_margen_servicio(uuid,date,int)
  FROM service_role;
-- 0187, 0193 y 0194. Los cambios de estado pasan por RPC. Las consultas del
-- portal y las solicitudes de salida usan exclusivamente la sesión del cliente.
REVOKE INSERT, UPDATE, DELETE ON public.almacenaje_servicios, public.almacenaje_salidas FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.portal_almacenajes(uuid),
  public.almacenaje_solicitar_salida(uuid, date, text, uuid) FROM service_role;
DO $lp_restore$
DECLARE item record;
BEGIN
  FOR item IN SELECT fn FROM pg_temp._ci_lp_functions WHERE NOT server_access LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated, service_role',item.fn);
  END LOOP;
END $lp_restore$;
-- Restore the historical helper boundary; never change product definitions.
REVOKE EXECUTE ON FUNCTION public._broker_actual(uuid) FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public._broker_de_pago(uuid, uuid, uuid) FROM authenticated, service_role;
\ir _ci_check_broker_helper_acl.sql
-- Undo only harness-added EXECUTE; no service-role-only capability is granted.
REVOKE EXECUTE ON FUNCTION public._comision_kam_broker() FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public._comision_broker_sync() FROM authenticated, service_role;
\ir _ci_check_broker_trigger_acl.sql
-- 0031 keeps this data-by-ID helper owner-only; undo only the two grants
-- introduced above, then reassert the same ACL checked before the harness.
REVOKE EXECUTE ON FUNCTION public._cotizacion_margen_pct(uuid) FROM authenticated, service_role;
\ir _ci_check_cotizacion_margen_acl.sql
-- Remove only the two CI-added grants; 0022 and replay ACL stay immutable.
REVOKE EXECUTE ON FUNCTION public._cotizacion_vendedor_misma_org() FROM authenticated, service_role;
-- Undo only the CI-added EXECUTE grants on the already-verified 0017 helpers.
-- Do not put them in _ci_service_role_only: that would grant a new privilege.
DO $crm_empresa_owner_restore$
DECLARE v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public._crm_empresa_no_borrar_cliente()',
    'public._crm_empresa_no_delete_fisico()'
  ] LOOP
    IF pg_catalog.to_regprocedure(v_signature) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated, service_role', v_signature);
    END IF;
  END LOOP;
END
$crm_empresa_owner_restore$;
-- H14 helpers are owner-only in the forward migration. Undo only the two
-- blanket CI grants above; placing them in _ci_service_role_only would add a
-- service_role capability that does not exist in the reviewed migration.
DO $h14_owner_restore$
DECLARE v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public._h14_assert_actor_baja_embarque(uuid)',
    'public._h14_proformas_baja_embarque(uuid,uuid)',
    'public._h14_facturas_baja_embarque(uuid,uuid,uuid[])',
    'public._h14_cxp_baja_embarque(uuid,uuid)',
    'public._h14_dependencias_baja_embarque(uuid,uuid,boolean)',
    'public._h14_mutex_baja_embarque(uuid,boolean)',
    'public._h14_validar_actor_org_baja(uuid)',
    'public._h14_grafo_fila_baja(uuid,text,jsonb)',
    'public._h14_validar_fila_org_baja(uuid,text,jsonb)',
    'public._h14_embarque_visible_actor_baja(uuid,uuid)',
    'public._h14_documento_bloqueante_baja(uuid,text,uuid)',
    'public._h14_fila_bloqueante_baja(uuid,text,jsonb)',
    'public._h14_guard_escritor_baja()',
    'public._h14_guard_baja_embarque()'
  ] LOOP
    IF pg_catalog.to_regprocedure(v_signature) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated, service_role', v_signature);
    END IF;
  END LOOP;
END
$h14_owner_restore$;
-- The broad CI-only CRUD grant above must not reopen direct DOF writes.
REVOKE INSERT, UPDATE, DELETE ON public.tipos_cambio_dof FROM authenticated;
\ir _ci_check_global_catalog_acl.sql
\ir _ci_selector148_restore_acl.sql

-- ============================================================================
-- Re-cierre de funciones de plataforma (regla H6).
-- El GRANT masivo de arriba (necesario para el Postgres bare de CI) pisa los
-- REVOKE explícitos de las migraciones. Las funciones que sólo debe invocar
-- `service_role` (jobs de pg_cron y sus helpers) se vuelven a cerrar aquí para
-- que CI sea fiel a prod y las regresiones tipo FIX-45 detecten fugas reales.
--
-- FIX4 (P3): la lista ya NO vive inline — es la lista canónica única
-- `_ci_service_role_only.sql`, la misma que audita el candado bidireccional
-- `_ci_check_service_role_only.sql` ANTES de este re-cierre. Así una función
-- service_role-only sin REVOKE en su migración rompe CI en vez de quedar
-- enmascarada por este archivo.
-- ============================================================================
\ir _ci_service_role_only.sql

DO $$
DECLARE
  v_fn text;
BEGIN
  FOR v_fn IN SELECT fn FROM _ci_service_role_only

  LOOP
    IF to_regprocedure(v_fn) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_fn);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_fn);
    END IF;
  END LOOP;
END $$;

-- Tras el re-cierre, cada función debe conservar el permiso real de la migración.
DO $lp_verify$
BEGIN
  IF EXISTS (SELECT FROM pg_temp._ci_lp_functions
    WHERE has_function_privilege('authenticated',fn,'EXECUTE')
       OR has_function_privilege('service_role',fn,'EXECUTE') IS DISTINCT FROM server_access) THEN
    RAISE EXCEPTION 'CI alteró los permisos de ejecución de LibrePaq';
  END IF;
END $lp_verify$;

-- ============================================================================
-- FIX2 B-1: re-cierre de las columnas internas de `public.embarques`.
-- El `GRANT SELECT ... ON ALL TABLES` de arriba reinstala el privilegio a
-- nivel tabla, lo que anula los REVOKE por columna de las migraciones
-- 20260824033159 / 20260824033552. Se repite aquí el mismo patrón
-- (revoke de tabla + grant columna por columna) para que CI sea fiel a prod.
-- La lista de columnas internas vive en un catálogo único compartido con las
-- suites `fix2_embarques_interno_y_nc.sql` y
-- `embarques_listado_sin_select_estrella.sql`.
-- ============================================================================
\ir ../_catalogo_columnas_internas.sql

DO $$

DECLARE
  v_cols text;
  v_internas text[] := pg_temp.columnas_internas_embarques();
BEGIN
  IF to_regclass('public.embarques') IS NULL THEN
    RETURN;
  END IF;

  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'embarques'
    AND NOT (column_name = ANY (v_internas));

  EXECUTE 'REVOKE SELECT ON public.embarques FROM authenticated';
  EXECUTE 'REVOKE SELECT ON public.embarques FROM anon';
  EXECUTE format('GRANT SELECT (%s) ON public.embarques TO authenticated', v_cols);
  EXECUTE format('GRANT SELECT (%s) ON public.embarques TO anon', v_cols);
END $$;


-- ============================================================================
-- Ola 1 C6: re-cierre del DELETE físico de facturas.
-- El `GRANT ... DELETE ON ALL TABLES` de arriba (necesario en el Postgres bare
-- de CI) reinstala el privilegio que la migración de la Ola 1 revocó. Se cierra
-- de nuevo aquí para que CI sea fiel a prod: las facturas sólo se cancelan.
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.facturas') IS NOT NULL THEN
    EXECUTE 'REVOKE DELETE ON public.facturas FROM authenticated, anon';
  END IF;
END $$;

-- ============================================================================
-- CRM · re-cierre del DELETE físico de leads.
-- En prod el ACL de `public.crm_leads` es `authenticated=arw` (sin DELETE): los
-- leads sólo se archivan con soft-delete. El `GRANT ... DELETE ON ALL TABLES`
-- de arriba reinstala el privilegio en el Postgres bare de CI y hacía fallar el
-- caso E5 de `crm_leads_ownership.sql`.
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.crm_leads') IS NOT NULL THEN
    EXECUTE 'REVOKE DELETE ON public.crm_leads FROM authenticated, anon';
  END IF;
END $$;

-- ============================================================================
-- Triggers de comisiones.
--
-- Antes se dropeaba `trg_pago_factura_comision_ins` aquí para evitar un bug
-- legacy de `calcular_comision_pago(uuid)` que leía `embarques.tipo_cambio`.
-- Ese bug ya fue corregido por la migración 20260616231916 para usar
-- `tipo_cambio_usd`, y `schema-invariants.sql` ahora exige que el trigger
-- exista. No lo removemos en CI: si vuelve a romper, queremos detectarlo.
-- ============================================================================

-- ============================================================================
-- Stub deny-all removido: las 3 policies reales de tracking_externo ya viven
-- en supabase/migrations/20260703185259_*.sql (13.162.0). Sólo limpiamos aquí
-- el stub deny-all que instala _ci_drift.sql antes de aplicar migraciones.
-- ============================================================================
DROP POLICY IF EXISTS "_ci_stub_deny_all" ON public.tracking_externo;


-- ============================================================================
-- Ola P1 (P1-3): re-cierre de los grants directos de `idempotency_keys`.
-- El `GRANT ... ON ALL TABLES` de arriba reinstala lo que la migración
-- 20260908000100 revocó: `anon` no debe tocar la tabla y `authenticated` no
-- debe poder borrar claves (sólo se escriben vía idempotency_claim/store).
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.idempotency_keys') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.idempotency_keys FROM anon';
    EXECUTE 'REVOKE DELETE ON public.idempotency_keys FROM authenticated';
  END IF;
END $$;

-- ============================================================================
-- v13.821.3 · Centinela de bootstrap super_admin.
--
-- El trigger `on_auth_user_created` (restaurado en el squash) corona como
-- super_admin al PRIMER usuario cuando `public.user_roles` está vacía. En una
-- base de pruebas recién creada eso convertía al primer usuario de cada suite
-- en super_admin y rompía las aserciones de rol/organización.
--
-- Sembramos un usuario centinela con su rol para que la corona ya esté puesta,
-- igual que en producción. Las suites que prueban el bootstrap en sí (p. ej.
-- fix4_signup_bootstrap_lock) vacían `user_roles` dentro de su transacción.
-- ============================================================================
DO $$
DECLARE
  v_uid uuid := '00000000-0000-4000-8000-00000000ce41';
BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regclass('public.user_roles') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (v_uid, 'ci-centinela@test.local', '{"skip_auto_org":"true"}'::jsonb)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (v_uid, 'super_admin'::public.app_role)
  ON CONFLICT DO NOTHING;
END $$;

-- Drizzle 0010 grants SELECT/INSERT/UPDATE only: physical deletion is not part
-- of the tarifario contract. Undo the broad test-only DELETE grant above.
DO $$
DECLARE tabla text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['costeo_cargos_fob_agente', 'costeo_cargos_locales_naviera'] LOOP
    IF to_regclass('public.' || tabla) IS NOT NULL THEN
      EXECUTE format('REVOKE DELETE ON public.%I FROM authenticated', tabla);
    END IF;
  END LOOP;
END $$;

-- Pricing lineage remains disabled in the disposable CI database too.
-- Restore only its two reviewed revocations after the blanket grants above.
REVOKE ALL ON FUNCTION public.crm_vincular_cotizacion_cliente_pricing(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_cotizacion_origen_pricing() FROM PUBLIC, anon, authenticated, service_role;
-- 0148: conservar la ACL de los auxiliares internos tras el GRANT masivo del arnés.
REVOKE ALL ON FUNCTION public._cotizacion_tarifa_futura(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._cotizacion_handover_programado_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._embarque_tarifa_aun_no_vigente_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cotizacion_avisar_handover_programado() FROM PUBLIC, anon, authenticated;
-- This final assertion fails on any direct or inherited client EXECUTE leak.
\ir _ci_check_pricing_lineage_acl.sql
SELECT pg_temp._ci_check_crm_empresa_owner_acl();
DROP FUNCTION pg_temp._ci_check_crm_empresa_owner_acl();

\ir _ci_check_cotizacion_vendedor_acl.sql
\ir _ci_check_broker_trigger_acl.sql
\ir _ci_check_broker_helper_acl.sql

-- Restore the exact fiscal table ACL after CI blanket grants.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.perfiles_fiscales_emisor FROM authenticated, service_role;
\ir _ci_check_perfil_fiscal_acl.sql

-- Restore exact stage-2 ACL after blanket CI grants.
REVOKE ALL ON FUNCTION public._evaluar_isr_resico(uuid,uuid,text,numeric,numeric,text), public._isr_guard_concepto(), public._isr_guard_cotizacion(), public._isr_guard_padre(), public._isr_guard_conversion_factura() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.evaluar_isr_resico(uuid,uuid,text,numeric,numeric,text) FROM PUBLIC,anon,service_role;
-- Restore stage-3 fiscal history and RPC boundaries after blanket grants.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.cotizacion_revisiones_fiscales FROM authenticated, service_role;
REVOKE ALL ON FUNCTION public._isr_documento_habilitado(uuid),
  public._isr_snapshot_documento(uuid,uuid,text,jsonb),
  public._evaluar_documento_isr_resico(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.evaluar_documento_isr_resico(uuid,uuid,jsonb,uuid,uuid),
  public.obtener_evaluacion_fiscal_embarque(uuid), public.revisar_cotizacion_fiscal(uuid,text,text)
  FROM PUBLIC,anon,service_role;
REVOKE ALL ON FUNCTION public.validar_cotizacion_fiscal_envio(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.embarque_revisiones_fiscales FROM authenticated, service_role;
REVOKE ALL ON FUNCTION public._isr_base_revision_venta(jsonb),
  public._isr_plan_revision_embarque(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.preparar_revision_fiscal_embarque(uuid,uuid,jsonb,timestamptz) FROM PUBLIC,anon,service_role;
REVOKE ALL ON TABLE public.proforma_liberaciones_portal FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._isr_concepto_proforma_normal(jsonb),
  public._isr_snapshot_proforma_normal(uuid,uuid,uuid,uuid[]), public._isr_guard_proforma_normal(),
  public._isr_validar_vinculo_proforma_normal(jsonb,jsonb), public._liberar_conceptos_proforma_portal(uuid,uuid),
  public._h14_lock_grafo_baja_embarque(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._isr_guard_concepto_consolidado(),
  public._isr_armar_consolidacion_proformas(uuid[],uuid,uuid,uuid), public._isr_insertar_grupos_consolidacion(uuid,uuid,uuid,jsonb),
  public._isr_consolidar_proformas(uuid,uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.aprobar_ajuste_consolidacion_proforma(uuid,text) FROM PUBLIC,anon,service_role;
REVOKE ALL ON FUNCTION public._isr_validar_conversion_proforma(uuid),
  public._isr_insertar_conceptos_factura(uuid,uuid,uuid,boolean,public.moneda),
  public._isr_convertir_proforma_a_facturas(uuid,uuid,text,text,text,integer,text,date),
  public._isr_guard_borrador_convertido(), public._isr_guard_concepto_factura_convertida()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._isr_revisar_factura_emision(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.aplicar_evaluacion_isr_factura_manual(uuid), public.prevalidar_emision_isr_factura(uuid)
  FROM PUBLIC,anon,service_role;
REVOKE ALL ON TABLE public.intentos_timbrado_isr FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._isr_validar_estado_timbrado_factura(public.facturas,public.facturas)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.reservar_timbrado_isr(uuid,uuid,jsonb,jsonb), public.registrar_resultado_timbrado_isr(uuid,text,text,jsonb),
  public.obtener_intento_timbrado_isr(uuid,uuid,text)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public._isr_totales_nota_credito(jsonb), public._isr_notas_credito_vigentes(public.facturas,uuid),
  public._isr_guard_nota_credito()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE public.intentos_nota_credito_isr FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._isr_validar_nota_timbrado() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.reservar_nota_credito_isr(uuid,uuid,uuid,timestamptz),
  public.obtener_intento_nota_credito_isr(uuid,uuid,text), public.registrar_resultado_nota_credito_isr(uuid,uuid,text,text,jsonb)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON TABLE public.intentos_rep_isr FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._isr_guard_timbrado_rep(), public._isr_proyectar_retenciones_rep(public.facturas)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._copiar_conceptos_factura_reemplazo(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.reservar_rep_isr(uuid,uuid,uuid,timestamptz,jsonb), public.obtener_intento_rep_isr(uuid,uuid,text),
  public.registrar_resultado_rep_isr(uuid,uuid,text,text,jsonb), public._isr_rep_confirmado_webhook(uuid,uuid,text,text,text)
  FROM PUBLIC,anon,authenticated;
\ir _ci_check_isr_resico_acl.sql
\ir _ci_check_factura_resico_totales_acl.sql
\ir _ci_check_isr_resico_comercial_acl.sql

-- La imagen PostgreSQL de CI instala pgcrypto en public. Las RPC de MCP
-- llaman al generador nativo en extensions, como en Supabase.
DO $ci_pgcrypto$
BEGIN
  IF to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL
     AND EXISTS (SELECT FROM pg_extension WHERE extname = 'pgcrypto' AND extnamespace = 'public'::regnamespace) THEN
    CREATE FUNCTION extensions.gen_random_bytes(integer) RETURNS bytea
      LANGUAGE sql VOLATILE STRICT SET search_path = '' AS 'SELECT public.gen_random_bytes($1)';
    REVOKE ALL ON FUNCTION extensions.gen_random_bytes(integer) FROM PUBLIC,anon,authenticated,service_role;
  END IF;
END $ci_pgcrypto$;

-- Restaurar la superficie privada de 0244 tras las concesiones globales del laboratorio.
REVOKE ALL ON public.sustituciones_rep FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.sustituciones_rep TO service_role;
REVOKE ALL ON FUNCTION public._sustitucion_rep_paso(), public._sustitucion_rep_guard(), public._sustitucion_rep_cerrar()
  FROM PUBLIC,anon,authenticated;
