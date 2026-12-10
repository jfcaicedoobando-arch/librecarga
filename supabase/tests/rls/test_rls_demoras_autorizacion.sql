-- ============================================================================
-- Suite RLS — 0129 Demoras: autorización administrativa, re-pendiente y papelera
-- ============================================================================
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $test$
DECLARE
  fx record;
  v_coord uuid := gen_random_uuid();
  v_cli uuid := gen_random_uuid();
  v_emb uuid := gen_random_uuid();
  v_cc_id uuid := gen_random_uuid();
  v_cc_rej uuid := gen_random_uuid();
  v_revision timestamptz;
  v_rechazo_revision timestamptz;
  v_err text;
  v_estado text;
  v_del timestamptz;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('DEMORA-AUTH', 'admin_org');

  PERFORM pg_temp.seed_auth_user(v_coord);
  INSERT INTO public.organization_members(organization_id, user_id, role)
  VALUES (fx.org_a, v_coord, 'coordinador_logistico');
  INSERT INTO public.user_roles(user_id, role)
  VALUES (v_coord, 'coordinador_logistico')
  ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;

  INSERT INTO public.clientes(id, organization_id, nombre, email)
  VALUES (v_cli, fx.org_a, 'Cliente Demoras', 'demoras@test.local');
  INSERT INTO public.embarques(id, organization_id, cliente_id, expediente, modo, tipo, tipo_cambio_usd)
  VALUES (v_emb, fx.org_a, v_cli, 'DEMO-2026-001', 'Marítimo', 'Importación', 20);

  INSERT INTO public.conceptos_costo(id, organization_id, embarque_id, concepto, monto, moneda, origen)
  VALUES
    (v_cc_id, fx.org_a, v_emb, 'Demoras contenedor 1', 500, 'USD', 'demoras_auto'),
    (v_cc_rej, fx.org_a, v_emb, 'Demoras contenedor 2', 250, 'USD', 'demoras_auto');

  SELECT autorizacion_estado INTO v_estado FROM public.conceptos_costo WHERE id = v_cc_id;
  PERFORM pg_temp.assert(v_estado = 'pendiente', '0129: demora nace pendiente');

  SELECT coalesce(updated_at,created_at) INTO v_revision FROM public.conceptos_costo WHERE id=v_cc_id;
  SELECT coalesce(updated_at,created_at) INTO v_rechazo_revision FROM public.conceptos_costo WHERE id=v_cc_rej;

  -- No-admin no puede autorizar
  PERFORM pg_temp.as_user(v_coord);
  BEGIN
    PERFORM public.autorizar_demora(v_cc_id, 'costo', 'autorizar', 500, 'USD', v_revision, NULL);
    RAISE EXCEPTION 'RLS TEST FAIL: coordinador autorizó demora';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_DEMORA_SIN_PERMISO:%', '0129: esperaba LC_DEMORA_SIN_PERMISO, got ' || v_err);
  END;

  -- Admin de otra organización no puede autorizar
  PERFORM pg_temp.as_user(fx.admin_b);
  BEGIN
    PERFORM public.autorizar_demora(v_cc_id, 'costo', 'autorizar', 500, 'USD', v_revision, NULL);
    RAISE EXCEPTION 'RLS TEST FAIL: admin_b autorizó demora de org A';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_DEMORA_SIN_PERMISO:%', '0129: cross-tenant esperaba LC_DEMORA_SIN_PERMISO, got ' || v_err);
  END;

  -- Admin de org A autoriza y luego editar monto vuelve a pendiente
  PERFORM pg_temp.as_user(fx.admin_a);
  BEGIN
    PERFORM public.autorizar_demora(v_cc_id, 'costo', NULL, 500, 'USD', v_revision, NULL);
    RAISE EXCEPTION 'Una decisión ausente se registró';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.autorizar_demora(v_cc_id, 'costo', 'autorizar', 450, 'USD', v_revision, NULL);
    RAISE EXCEPTION 'OPE-H01: se aceptó un importe obsoleto';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN
    PERFORM public.autorizar_demora(v_cc_id, 'costo', 'rechazar', 500, 'MXN', v_revision, 'Motivo de ejemplo');
    RAISE EXCEPTION 'OPE-H01: se aceptó una moneda obsoleta';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN
    PERFORM public.autorizar_demora(v_cc_id, 'costo', 'autorizar', 500, 'USD', v_revision - interval '1 second', NULL);
    RAISE EXCEPTION 'OPE-H01: se aceptó una revisión obsoleta';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  PERFORM public.autorizar_demora(v_cc_id, 'costo', 'autorizar', 500, 'USD', v_revision, NULL);
  PERFORM pg_temp.as_postgres();
  SELECT autorizacion_estado INTO v_estado FROM public.conceptos_costo WHERE id = v_cc_id;
  PERFORM pg_temp.assert(v_estado = 'autorizada', '0129: autorizar_demora cambia estado a autorizada');

  UPDATE public.conceptos_costo SET monto = 650 WHERE id = v_cc_id;
  SELECT autorizacion_estado INTO v_estado FROM public.conceptos_costo WHERE id = v_cc_id;
  PERFORM pg_temp.assert(v_estado = 'pendiente', '0129: cambiar monto de autorizada vuelve a pendiente');

  -- Rechazar manda el cargo a papelera con motivo
  PERFORM pg_temp.as_user(fx.admin_a);
  PERFORM public.autorizar_demora(v_cc_rej, 'costo', 'rechazar', 250, 'USD', v_rechazo_revision, 'Sin soporte de naviera');
  PERFORM pg_temp.as_postgres();
  SELECT autorizacion_estado, deleted_at INTO v_estado, v_del FROM public.conceptos_costo WHERE id = v_cc_rej;
  PERFORM pg_temp.assert(v_estado = 'rechazada' AND v_del IS NOT NULL,
    '0129: rechazar demora marca rechazada y deleted_at');

  RAISE NOTICE 'OK test_rls_demoras_autorizacion (pendiente, ACL, cross-tenant, re-pendiente, rechazo->papelera)';
END $test$;

ROLLBACK;
