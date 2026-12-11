BEGIN;
\i supabase/tests/rls/_helpers.sql
\i supabase/tests/_audit40_importacion_fixture.sql

DO $prueba$
DECLARE
  v_org record;
  v_cuenta uuid := gen_random_uuid();
  v_cuenta_sin_movimientos uuid := gen_random_uuid();
  v_movimiento uuid;
  v_fila jsonb;
  v_hoy date := public.fecha_negocio_mx();
BEGIN
  SELECT * INTO STRICT v_org FROM pg_temp.seed_org_pair('FIN116IMPORTACION');
  INSERT INTO public.cuentas_bancarias(id, organization_id, alias, moneda, saldo_inicial, fecha_saldo_inicial)
  VALUES (v_cuenta, v_org.org_a, 'Prueba de precisión', 'MXN', 0, v_hoy - 1),
         (v_cuenta_sin_movimientos, v_org.org_a, 'Prueba de desactivación', 'MXN', 0, v_hoy - 1);

  PERFORM pg_temp.as_user(v_org.admin_a);
  v_movimiento := pg_temp.audit40_espejo(v_org.org_a, v_cuenta, 100, v_hoy);
  v_fila := pg_temp.audit40_fila(v_movimiento, 'fin116-extracto');
  PERFORM pg_temp.audit40_rechazo(v_cuenta,
    jsonb_build_array(v_fila || jsonb_build_object('abono', 100.004)), 'LC_IMPORTACION_PRECISION');
  PERFORM pg_temp.audit40_rechazo(v_cuenta,
    jsonb_build_array(v_fila || jsonb_build_object('abono', 100.006)), 'LC_IMPORTACION_REVISION_CAMBIO');
  PERFORM public.absorber_espejos_importacion(v_cuenta, jsonb_build_array(v_fila));
  PERFORM public.absorber_espejos_importacion(v_cuenta, jsonb_build_array(v_fila));
  PERFORM pg_temp.assert((SELECT abono = 100 AND hash_dedupe = 'fin116-extracto'
    FROM public.bbva_movimientos WHERE id = v_movimiento), 'FIN116-004 perdió el abono exacto');

  v_fila := jsonb_build_object('abono', 25, 'fecha', v_hoy, 'hash_dedupe', 'fin116-cuenta-desactivada');
  PERFORM public.absorber_espejos_importacion(v_cuenta_sin_movimientos, jsonb_build_array(v_fila));
  PERFORM pg_temp.as_postgres();
  UPDATE public.cuentas_bancarias SET activa = false WHERE id = v_cuenta_sin_movimientos;
  PERFORM pg_temp.as_user(v_org.admin_a);
  PERFORM pg_temp.audit40_rechazo(v_cuenta_sin_movimientos, jsonb_build_array(v_fila), 'LC_IMPORTACION_REVISION_CAMBIO');
  BEGIN
    INSERT INTO public.bbva_movimientos(cuenta_bancaria_id, organization_id, fecha, concepto, abono, cargo, hash_dedupe)
    VALUES (v_cuenta_sin_movimientos, v_org.org_a, v_hoy, 'Prueba de desactivación', 25, 0, 'fin116-cuenta-desactivada');
    RAISE EXCEPTION 'FIN116-006 registró un movimiento después de desactivar la cuenta';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.assert(SQLERRM LIKE 'LC_IMPORTACION_CUENTA_INACTIVA:%', 'FIN116-006 rechazó por una causa distinta');
  END;
  PERFORM pg_temp.assert(NOT EXISTS (
    SELECT 1 FROM public.bbva_movimientos WHERE cuenta_bancaria_id = v_cuenta_sin_movimientos
  ), 'FIN116-006 produjo un movimiento para la cuenta inactiva');
END;
$prueba$;
ROLLBACK;
