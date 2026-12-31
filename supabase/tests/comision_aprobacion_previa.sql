-- =============================================================
-- comision_aprobacion_previa.sql · Drizzle 0293
--
-- Regla de negocio: para poder pagar las comisiones, el gerente o el
-- administrador debe revisarlas y aprobarlas.
--
-- Casos:
--   1) pago sin aprobación -> LC_LIQUIDACION_SIN_APROBAR, sin cambios
--   2) contabilidad no aprueba -> LC_LIQUIDACION_APROBAR_SIN_ROL
--   3) gerencia aprueba; repetir conserva la primera aprobación
--   4) con aprobación, contabilidad registra el pago
--   5) una liquidación pagada ya no se aprueba
--
-- Todo dentro de BEGIN…ROLLBACK.
-- =============================================================

BEGIN;

INSERT INTO public.organizations (id, nombre)
VALUES ('d9d9d9d9-0000-4000-8000-000000000010', 'Test Org Aprobación Comisiones');

DO $fixture$
BEGIN
  BEGIN
    INSERT INTO auth.users (id, email) VALUES
      ('d9d9d9d9-0000-4000-8000-000000000091', 'ap-contador@test.mx'),
      ('d9d9d9d9-0000-4000-8000-000000000092', 'ap-vendedor@test.mx'),
      ('d9d9d9d9-0000-4000-8000-000000000093', 'ap-gerente@test.mx')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- entorno sin permisos sobre auth (pooler sin rol GoTrue).
  END;
END
$fixture$ LANGUAGE plpgsql;

INSERT INTO public.organization_members (organization_id, user_id, role) VALUES
  ('d9d9d9d9-0000-4000-8000-000000000010', 'd9d9d9d9-0000-4000-8000-000000000091', 'contador'::public.app_role),
  ('d9d9d9d9-0000-4000-8000-000000000010', 'd9d9d9d9-0000-4000-8000-000000000092', 'vendedor'::public.app_role),
  ('d9d9d9d9-0000-4000-8000-000000000010', 'd9d9d9d9-0000-4000-8000-000000000093', 'gerente_comercial'::public.app_role)
ON CONFLICT DO NOTHING;

INSERT INTO public.liquidaciones_comision (id, organization_id, vendedora_id, periodo, total_mxn, estado)
VALUES ('d9d9d9d9-0000-4000-8000-000000000030', 'd9d9d9d9-0000-4000-8000-000000000010',
        'd9d9d9d9-0000-4000-8000-000000000092', '2026-09', 1500, 'Generada');

DO $ap$
DECLARE
  v_liq uuid := 'd9d9d9d9-0000-4000-8000-000000000030';
  v_fecha date := public.fecha_negocio_mx();
  v_row public.liquidaciones_comision;
  v_aprobada timestamptz;
  v_bloqueado boolean;
BEGIN
  -- ── Caso 1: contabilidad no paga lo que nadie aprobó ───────────────────
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', 'd9d9d9d9-0000-4000-8000-000000000091')::text, true);
  v_bloqueado := false;
  BEGIN
    PERFORM public.registrar_pago_liquidacion(v_liq, v_fecha, 'Transferencia', 'REF-AP-001');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%LC_LIQUIDACION_SIN_APROBAR%' THEN RAISE; END IF;
    v_bloqueado := true;
  END;
  IF NOT v_bloqueado THEN RAISE EXCEPTION 'CASO 1 FALLÓ: se pagó una liquidación sin aprobar'; END IF;
  SELECT * INTO v_row FROM public.liquidaciones_comision WHERE id = v_liq;
  IF v_row.estado <> 'Generada' OR v_row.fecha_pago IS NOT NULL THEN
    RAISE EXCEPTION 'CASO 1 FALLÓ: la liquidación cambió (estado=%)', v_row.estado;
  END IF;

  -- ── Caso 2: quien paga no es quien aprueba ─────────────────────────────
  v_bloqueado := false;
  BEGIN
    PERFORM public.aprobar_liquidacion_comision(v_liq);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%LC_LIQUIDACION_APROBAR_SIN_ROL%' THEN RAISE; END IF;
    v_bloqueado := true;
  END;
  IF NOT v_bloqueado THEN RAISE EXCEPTION 'CASO 2 FALLÓ: contabilidad aprobó la liquidación'; END IF;

  -- ── Caso 3: gerencia aprueba; repetir no mueve la primera aprobación ───
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', 'd9d9d9d9-0000-4000-8000-000000000093')::text, true);
  v_row := public.aprobar_liquidacion_comision(v_liq);
  IF v_row.aprobada_at IS NULL OR v_row.aprobada_por <> 'd9d9d9d9-0000-4000-8000-000000000093'
     OR v_row.estado <> 'Generada' THEN
    RAISE EXCEPTION 'CASO 3 FALLÓ: la aprobación no quedó registrada';
  END IF;
  v_aprobada := v_row.aprobada_at;
  v_row := public.aprobar_liquidacion_comision(v_liq);
  IF v_row.aprobada_at IS DISTINCT FROM v_aprobada THEN
    RAISE EXCEPTION 'CASO 3 FALLÓ: la segunda aprobación reescribió la primera';
  END IF;
  IF (SELECT count(*) FROM public.bitacora_actividad
       WHERE entidad_id = v_liq AND accion = 'aprobar_liquidacion_comision') <> 1 THEN
    RAISE EXCEPTION 'CASO 3 FALLÓ: la bitácora no tiene exactamente una aprobación';
  END IF;

  -- ── Caso 4: ya aprobada, contabilidad registra el pago ─────────────────
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', 'd9d9d9d9-0000-4000-8000-000000000091')::text, true);
  v_row := public.registrar_pago_liquidacion(v_liq, v_fecha, 'Transferencia', 'REF-AP-001');
  IF v_row.estado <> 'Pagada' OR v_row.fecha_pago IS DISTINCT FROM v_fecha THEN
    RAISE EXCEPTION 'CASO 4 FALLÓ: no se registró el pago de la liquidación aprobada';
  END IF;

  -- ── Caso 5: lo pagado ya no se aprueba ─────────────────────────────────
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', 'd9d9d9d9-0000-4000-8000-000000000093')::text, true);
  v_bloqueado := false;
  BEGIN
    PERFORM public.aprobar_liquidacion_comision(v_liq);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%LC_LIQUIDACION_YA_PAGADA%' THEN RAISE; END IF;
    v_bloqueado := true;
  END;
  IF NOT v_bloqueado THEN RAISE EXCEPTION 'CASO 5 FALLÓ: se aprobó una liquidación pagada'; END IF;

  PERFORM set_config('request.jwt.claims', NULL, true);
  RAISE NOTICE 'OK: aprobación previa al pago de comisiones';
END;
$ap$;

ROLLBACK;
