-- ============================================================================
-- Suite RLS — 0127 sobregiro CxP + 0130 hardening dic2026 + 0133 RPCs cerradas
-- ============================================================================
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $test$
DECLARE
  fx record;
  v_coord uuid := gen_random_uuid();
  v_prov uuid := gen_random_uuid();
  v_cat uuid := gen_random_uuid();
  v_cli uuid := gen_random_uuid();
  v_cta uuid := gen_random_uuid();
  v_fac uuid := gen_random_uuid();
  v_fn text;
  v_err text;
  v_saldo numeric;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('HARD-DIC26', 'admin_org');

  BEGIN
    INSERT INTO auth.users(id, email) VALUES (v_coord, 'hard-coord@test.local')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  INSERT INTO public.organization_members(organization_id, user_id, role)
  VALUES (fx.org_a, v_coord, 'coordinador_logistico');
  INSERT INTO public.user_roles(user_id, role)
  VALUES (v_coord, 'coordinador_logistico')
  ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;

  INSERT INTO public.cuentas_bancarias(id, organization_id, alias, moneda, saldo_inicial, fecha_saldo_inicial, activa)
  VALUES (v_cta, fx.org_a, 'Cuenta A', 'MXN', 100, public.fecha_negocio_mx() - 1, true);
  INSERT INTO public.proveedores(id, organization_id, nombre, categoria, subtipo_gasto)
  VALUES (v_prov, fx.org_a, 'Prov Hardening', 'GastoOperativo', 'Otros');
  INSERT INTO public.presupuesto_categorias(id, organization_id, nombre)
  VALUES (v_cat, fx.org_a, 'Cat Hardening');
  INSERT INTO public.clientes(id, organization_id, nombre, email)
  VALUES (v_cli, fx.org_a, 'Cli Hardening', 'cli-hard@test.local');
  INSERT INTO public.proveedor_facturas(id, organization_id, proveedor_id, categoria_presupuesto_id,
    folio_proveedor, fecha_emision, moneda, tipo_cambio_usd, subtotal, total, estado, estado_aprobacion)
  VALUES (v_fac, fx.org_a, v_prov, v_cat, 'HARD-FAC-1', public.fecha_negocio_mx(), 'MXN', 1, 500, 500, 'Vigente', 'aprobada');

  -- 1) 0133: 6 RPCs revocadas a authenticated
  FOREACH v_fn IN ARRAY ARRAY[
    'public.detectar_alertas_app_logs()',
    'public.expirar_cotizaciones_job()',
    'public.liberar_conceptos_de_proforma(uuid)',
    'public.recalcular_cobro_embarques(uuid[])',
    'public.recalcular_estado_liquidacion_factura(uuid)',
    'public.recompute_embarque_tiene_proforma(uuid)'
  ] LOOP
    PERFORM pg_temp.assert(
      NOT has_function_privilege('authenticated', v_fn::regprocedure, 'EXECUTE')
      AND NOT has_function_privilege('anon', v_fn::regprocedure, 'EXECUTE')
      AND has_function_privilege('service_role', v_fn::regprocedure, 'EXECUTE'),
      '0133: ACL cerrada para ' || v_fn
    );
  END LOOP;

  -- 2) 0133: saldo_cuenta_bancaria solo responde en la propia org
  PERFORM pg_temp.as_user(fx.admin_a);
  v_saldo := public.saldo_cuenta_bancaria(v_cta);
  PERFORM pg_temp.assert(v_saldo = 100, '0133: admin_a lee saldo propio (esperado 100)');

  PERFORM pg_temp.as_user(fx.admin_b);
  v_saldo := public.saldo_cuenta_bancaria(v_cta);
  PERFORM pg_temp.assert(v_saldo IS NULL, '0133: admin_b NO debe leer saldo de cuenta ajena');

  -- 3) 0127: bloqueo de sobregiro en registrar_pago_proveedor_atomico
  PERFORM pg_temp.as_user(fx.admin_a);
  BEGIN
    PERFORM public.registrar_pago_proveedor_atomico(
      p_factura_id => v_fac,
      p_fecha_pago => public.fecha_negocio_mx(),
      p_monto => 200,
      p_moneda => 'MXN',
      p_metodo_pago => 'Transferencia',
      p_cuenta_bancaria_id => v_cta
    );
    RAISE EXCEPTION 'RLS TEST FAIL: permitió pago proveedor en sobregiro';
  EXCEPTION WHEN raise_exception OR invalid_parameter_value THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%',
      '0127: esperaba LC_CUENTA_SALDO_INSUFICIENTE, got ' || v_err);
  END;

  -- 4) 0130: b05_comision_excepcion_no_propia bloquea auto-excepción
  BEGIN
    INSERT INTO public.comisiones_excepciones(organization_id, vendedora_id, cliente_id, porcentaje, motivo)
    VALUES (fx.org_a, fx.admin_a, v_cli, 10, 'Auto excepcion');
    RAISE EXCEPTION 'RLS TEST FAIL: permitió auto-excepción de comisión';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_COMISION_EXCEPCION_PROPIA:%',
      '0130: esperaba LC_COMISION_EXCEPCION_PROPIA, got ' || v_err);
  END;

  -- 5) 0130: b05_cliente_autorizacion_guard bloquea no-admin/contador
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(v_coord);
  BEGIN
    INSERT INTO public.clientes(organization_id, nombre, email, requiere_autorizacion_proforma)
    VALUES (fx.org_a, 'Cli Bypass', 'clibypass@test.local', false);
    RAISE EXCEPTION 'RLS TEST FAIL: coordinador desactivó autorización de cliente';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(
      v_err LIKE 'LC_CLIENTE_AUTORIZACION_SIN_PERMISO:%' OR v_err LIKE '%row-level security%',
      '0130: esperaba bloqueo en clientes.requiere_autorizacion_proforma, got ' || v_err
    );
  END;

  PERFORM pg_temp.as_postgres();
  RAISE NOTICE 'OK test_rls_hardening_dic2026_y_sobregiro (0127, 0130, 0133)';
END $test$;

ROLLBACK;
