-- ============================================================================
-- Suite RLS — Cobertura Drizzle 0123, 0128, 0131 y 0134
-- ============================================================================
-- Verifica:
--   · 0123: ACL de funciones trigger revocadas, RLS por rol en
--     facturapi_credenciales y aislamiento cross-org en aplicar_anticipo_a_factura.
--   · 0128: crear_concepto_costo_y_vincular_atomico (reconciliación sin
--     duplicar, idempotencia, sync de embarque_id, bloqueo cross-org) y ACL
--     de _trg_pfc_sync_factura_embarque.
--   · 0131: registrar_pago_proveedor_atomico rechaza NaN / Infinity / -Infinity
--     en p_tipo_cambio_usd.
--   · 0134: 6 RPCs revocadas a authenticated + ancla tenant en
--     embarque_admin_pendientes_resumen y resolver_sin_comision.
-- ============================================================================

BEGIN;

\i supabase/tests/rls/_helpers.sql

DO $test$
DECLARE
  fx record;
  v_coord uuid := gen_random_uuid();
  v_cli uuid := gen_random_uuid();
  v_prov uuid := gen_random_uuid();
  v_cat uuid := gen_random_uuid();
  v_cta uuid := gen_random_uuid();
  v_emb_a uuid := gen_random_uuid();
  v_cc_est uuid := gen_random_uuid();
  v_fac_mxn uuid := gen_random_uuid();
  v_fac_usd uuid := gen_random_uuid();
  v_ant_a uuid := gen_random_uuid();
  v_cred_a uuid := gen_random_uuid();
  v_req_id uuid := gen_random_uuid();
  v_res1 jsonb;
  v_res2 jsonb;
  v_resumen jsonb;
  v_sin_com boolean;
  v_emb_sync uuid;
  v_cnt int;
  v_fn text;
  v_err text;
  v_tc_bad numeric;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('DRZ-23283134', 'admin_org');

  BEGIN
    INSERT INTO auth.users(id, email) VALUES (v_coord, 'drz-coord@test.local')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  INSERT INTO public.organization_members(organization_id, user_id, role)
  VALUES (fx.org_a, v_coord, 'coordinador_logistico');
  INSERT INTO public.user_roles(user_id, role)
  VALUES (v_coord, 'coordinador_logistico')
  ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;

  INSERT INTO public.clientes(id, organization_id, nombre, email)
  VALUES (v_cli, fx.org_a, 'Cli Drz', 'cli-drz@test.local');
  INSERT INTO public.proveedores(id, organization_id, nombre, categoria, subtipo_gasto)
  VALUES (v_prov, fx.org_a, 'Prov Drz', 'GastoOperativo', 'Otros');
  INSERT INTO public.presupuesto_categorias(id, organization_id, nombre)
  VALUES (v_cat, fx.org_a, 'Cat Drz');
  INSERT INTO public.cuentas_bancarias(id, organization_id, alias, moneda, saldo_inicial, fecha_saldo_inicial, activa)
  VALUES (v_cta, fx.org_a, 'Cuenta Drz MXN', 'MXN', 500000, public.fecha_negocio_mx() - 5, true);

  INSERT INTO public.embarques(id, organization_id, cliente_id, expediente, modo, tipo, sin_comision)
  VALUES (v_emb_a, fx.org_a, v_cli, 'ELDRZ00001', 'Marítimo', 'Importación', true);

  INSERT INTO public.conceptos_costo(
    id, organization_id, embarque_id, proveedor_id, proveedor_nombre,
    concepto, monto, moneda, estado_liquidacion, origen
  ) VALUES (
    v_cc_est, fx.org_a, v_emb_a, v_prov, 'Prov Drz',
    'Flete estimado', 1000, 'MXN', 'Pendiente', 'manual'
  );

  INSERT INTO public.proveedor_facturas(
    id, organization_id, proveedor_id, categoria_presupuesto_id,
    folio_proveedor, fecha_emision, moneda, tipo_cambio_usd,
    subtotal, total, estado, estado_aprobacion
  ) VALUES
    (v_fac_mxn, fx.org_a, v_prov, v_cat, 'DRZ-MXN-1', public.fecha_negocio_mx(), 'MXN', 1, 1000, 1000, 'Vigente', 'aprobada'),
    (v_fac_usd, fx.org_a, v_prov, v_cat, 'DRZ-USD-1', public.fecha_negocio_mx(), 'USD', 20, 100, 100, 'Vigente', 'aprobada');

  INSERT INTO public.anticipos_proveedor(
    id, organization_id, proveedor_id, monto, saldo_disponible,
    moneda, tipo_cambio_usd, fecha_anticipo, metodo_pago, referencia, cuenta_bancaria_id
  ) VALUES (
    v_ant_a, fx.org_a, v_prov, 1000, 1000,
    'MXN', 1, public.fecha_negocio_mx(), 'Transferencia', 'ANT-DRZ-1', v_cta
  );

  INSERT INTO public.facturapi_credenciales(organization_id, ambiente)
  VALUES (fx.org_a, 'sandbox');

  -- ── 1) Drizzle 0123: ACLs de triggers + facturapi_credenciales + anticipo cross-org ──
  FOREACH v_fn IN ARRAY ARRAY[
    'public.guard_cxp_cancelacion_rol_financiero()',
    'public.assert_movimiento_pago_consistente()',
    'public._crm_sol_pricing_before_upd()',
    'public._costeo_cargo_fob_agente_misma_org()',
    'public._cxc_reabrir_cortes()',
    'public._crm_pricing_hay_tarifa_vigente(uuid)'
  ] LOOP
    PERFORM pg_temp.assert(
      NOT has_function_privilege('authenticated', v_fn::regprocedure, 'EXECUTE')
      AND NOT has_function_privilege('anon', v_fn::regprocedure, 'EXECUTE')
      AND has_function_privilege('service_role', v_fn::regprocedure, 'EXECUTE'),
      '0123: ACL cerrada para ' || v_fn
    );
  END LOOP;

  -- coordinador_logistico NO debe leer facturapi_credenciales de su propia org
  PERFORM pg_temp.as_user(v_coord);
  SELECT count(*) INTO v_cnt FROM public.facturapi_credenciales WHERE organization_id = fx.org_a;
  PERFORM pg_temp.assert(v_cnt = 0, '0123: coordinador_logistico no debe ver facturapi_credenciales');

  -- admin_a SÍ lee las credenciales de su org; admin_b NO
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_a);
  SELECT count(*) INTO v_cnt FROM public.facturapi_credenciales WHERE organization_id = fx.org_a;
  PERFORM pg_temp.assert(v_cnt = 1, '0123: admin_a debe ver facturapi_credenciales de su org');

  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_b);
  SELECT count(*) INTO v_cnt FROM public.facturapi_credenciales WHERE organization_id = fx.org_a;
  PERFORM pg_temp.assert(v_cnt = 0, '0123: admin_b no debe ver facturapi_credenciales de org_a');

  -- aplicar_anticipo_a_factura cross-org rechazado con 42501
  BEGIN
    PERFORM public.aplicar_anticipo_a_factura(v_ant_a, v_fac_mxn, 100, public.fecha_negocio_mx(), gen_random_uuid());
    RAISE EXCEPTION 'RLS TEST FAIL: 0123 permitió aplicar anticipo cross-org';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_ANTICIPO_OTRA_ORG:%', '0123: esperaba LC_ANTICIPO_OTRA_ORG, got ' || v_err);
  END;

  -- ── 2) Drizzle 0128: reconciliación CxP + idempotencia + sync embarque_id + ACL ──
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.assert(
    NOT has_function_privilege('authenticated', 'public._trg_pfc_sync_factura_embarque()'::regprocedure, 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public._trg_pfc_sync_factura_embarque()'::regprocedure, 'EXECUTE')
    AND has_function_privilege('service_role', 'public._trg_pfc_sync_factura_embarque()'::regprocedure, 'EXECUTE'),
    '0128: _trg_pfc_sync_factura_embarque cerrada a service_role'
  );

  -- Cross-org bloqueado
  PERFORM pg_temp.as_user(fx.admin_b);
  BEGIN
    PERFORM public.crear_concepto_costo_y_vincular_atomico(
      v_fac_mxn, v_emb_a, v_prov, 'Prov Drz', 'Flete estimado', 1000, 'MXN',
      'DRZ-MXN-1', public.fecha_negocio_mx(), gen_random_uuid()
    );
    RAISE EXCEPTION 'RLS TEST FAIL: 0128 permitió vincular costo cross-org';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_CXP_ORG_MISMATCH:%', '0128: esperaba LC_CXP_ORG_MISMATCH, got ' || v_err);
  END;

  -- Reconcilia contra v_cc_est sin duplicar conceptos_costo y sincroniza embarque_id
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_a);
  v_res1 := public.crear_concepto_costo_y_vincular_atomico(
    v_fac_mxn, v_emb_a, v_prov, 'Prov Drz', 'Flete estimado', 1000, 'MXN',
    'DRZ-MXN-1', public.fecha_negocio_mx(), v_req_id
  );
  PERFORM pg_temp.assert(
    (v_res1->>'concepto_id')::uuid = v_cc_est AND (v_res1->>'reintento')::boolean = false,
    '0128: debe reconciliar el concepto estimado existente sin crear uno nuevo, got ' || v_res1::text
  );

  -- Reintento idempotente con el mismo client_request_id
  v_res2 := public.crear_concepto_costo_y_vincular_atomico(
    v_fac_mxn, v_emb_a, v_prov, 'Prov Drz', 'Flete estimado', 1000, 'MXN',
    'DRZ-MXN-1', public.fecha_negocio_mx(), v_req_id
  );
  PERFORM pg_temp.assert(
    (v_res2->>'concepto_id')::uuid = v_cc_est AND (v_res2->>'reintento')::boolean = true,
    '0128: reintento idempotente debe devolver reintento=true, got ' || v_res2::text
  );

  PERFORM pg_temp.as_postgres();
  SELECT count(*) INTO v_cnt FROM public.conceptos_costo WHERE embarque_id = v_emb_a AND deleted_at IS NULL;
  PERFORM pg_temp.assert(v_cnt = 1, format('0128: no debe duplicar conceptos_costo (esperaba 1, hay %s)', v_cnt));

  SELECT embarque_id INTO v_emb_sync FROM public.proveedor_facturas WHERE id = v_fac_mxn;
  PERFORM pg_temp.assert(v_emb_sync = v_emb_a, '0128: proveedor_facturas.embarque_id debe auto-poblarse');

  -- ── 3) Drizzle 0131: rechazar NaN / Infinity / -Infinity en p_tipo_cambio_usd ──
  -- Cuenta en MXN pagando factura en USD (v_cta_mon <> p_moneda) activa el guard 0131.
  PERFORM pg_temp.as_user(fx.admin_a);
  FOREACH v_tc_bad IN ARRAY ARRAY['NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric] LOOP
    BEGIN
      PERFORM public.registrar_pago_proveedor_atomico(
        p_factura_id => v_fac_usd,
        p_fecha_pago => public.fecha_negocio_mx(),
        p_monto => 10,
        p_moneda => 'USD',
        p_metodo_pago => 'Transferencia',
        p_cuenta_bancaria_id => v_cta,
        p_tipo_cambio_usd => v_tc_bad
      );
      RAISE EXCEPTION 'RLS TEST FAIL: 0131 permitió p_tipo_cambio_usd=%', v_tc_bad;
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
      PERFORM pg_temp.assert(
        v_err LIKE 'LC_PAGO_TC_REQUERIDO:%',
        format('0131: esperaba LC_PAGO_TC_REQUERIDO para tc=%s, got: %s', v_tc_bad, v_err)
      );
    END;
  END LOOP;

  -- ── 4) Drizzle 0134: 6 RPCs revocadas + ancla tenant en 2 RPCs cliente ──
  PERFORM pg_temp.as_postgres();
  FOREACH v_fn IN ARRAY ARRAY[
    'public.email_queue_dispatch()',
    'public.assert_transicion_embarque(public.estado_embarque, public.estado_embarque, text)',
    'public.cliente_requiere_autorizacion(uuid, text)',
    'public.convertir_proformas_a_factura_check_embarque_vivo(uuid[])',
    'public.embarque_operativo_completo(uuid)',
    'public.enforce_revalidacion_sin_cambios(uuid)'
  ] LOOP
    PERFORM pg_temp.assert(
      NOT has_function_privilege('authenticated', v_fn::regprocedure, 'EXECUTE')
      AND NOT has_function_privilege('anon', v_fn::regprocedure, 'EXECUTE')
      AND has_function_privilege('service_role', v_fn::regprocedure, 'EXECUTE'),
      '0134: ACL cerrada para ' || v_fn
    );
  END LOOP;

  -- embarque_admin_pendientes_resumen: propio OK, ajeno 42501
  PERFORM pg_temp.as_user(fx.admin_a);
  v_resumen := public.embarque_admin_pendientes_resumen(v_emb_a);
  PERFORM pg_temp.assert(v_resumen ? 'pendientes', '0134: admin_a debe leer resumen propio');

  v_sin_com := public.resolver_sin_comision(v_emb_a);
  PERFORM pg_temp.assert(v_sin_com IS TRUE, '0134: admin_a debe leer resolver_sin_comision propio (=true)');

  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_b);
  BEGIN
    PERFORM public.embarque_admin_pendientes_resumen(v_emb_a);
    RAISE EXCEPTION 'RLS TEST FAIL: 0134 permitió leer embarque_admin_pendientes_resumen cross-org';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    PERFORM pg_temp.assert(v_err LIKE 'LC_NO_AUTORIZADO:%', '0134: esperaba LC_NO_AUTORIZADO, got ' || v_err);
  END;

  v_sin_com := public.resolver_sin_comision(v_emb_a);
  PERFORM pg_temp.assert(v_sin_com IS NULL, '0134: admin_b NO debe leer resolver_sin_comision de org_a');

  PERFORM pg_temp.as_postgres();
  RAISE NOTICE 'OK test_rls_drizzle_0123_0128_0131_0134';
END $test$;

ROLLBACK;
