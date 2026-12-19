BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $test$
DECLARE
  fx record;
  cli uuid := gen_random_uuid();
  fac uuid := gen_random_uuid();
  pago uuid := gen_random_uuid();
  pago_legacy uuid := gen_random_uuid();
  cuenta uuid := gen_random_uuid();
  cuenta_b uuid := gen_random_uuid();
  mov uuid := gen_random_uuid();
  mov_erroneo uuid := gen_random_uuid();
  mov_legacy uuid := gen_random_uuid();
  prov uuid := gen_random_uuid();
  provfac uuid := gen_random_uuid();
  cat uuid := gen_random_uuid();
  actor_sin_permiso uuid := gen_random_uuid();
  hoy date := public.fecha_negocio_mx();
  partidas jsonb := '[{"descripcion":"Maniobra","cantidad":1,"monto":100,"iva":0,"ieps":0}]';
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('AUD-ARQ122','contador');
  PERFORM pg_temp.seed_auth_user(actor_sin_permiso, 'arq122-sin-permiso@example.invalid');
  INSERT INTO public.organization_members(organization_id,user_id,role)
    VALUES(fx.org_a,actor_sin_permiso,'coordinador_logistico');

  INSERT INTO public.clientes(id, organization_id, nombre, email)
    VALUES(cli, fx.org_a, 'Cliente pruebas', 'arq122-cliente@example.invalid');
  INSERT INTO public.embarques(organization_id, cliente_id, cliente_nombre, expediente, modo, tipo, estado)
    SELECT fx.org_a, cli, 'Cliente pruebas', 'ELNAC9' || lpad(i::text, 5, '0'),
      'Terrestre', 'Importación', 'Confirmado' FROM generate_series(1, 501) i;
  INSERT INTO public.embarques(organization_id, cliente_id, cliente_nombre, expediente, modo, tipo, estado)
    VALUES(fx.org_a, cli, 'Cliente pruebas', 'ELNAC999999', 'Terrestre', 'Importación', 'Cancelado');

  INSERT INTO public.facturas(id, organization_id, cliente_id, cliente_nombre, numero,
    fecha_emision, fecha_vencimiento, moneda, subtotal, iva, total, estado, uuid_fiscal, timbrado_en)
    VALUES(fac, fx.org_a, cli, 'Cliente pruebas', 'ARQ-122', hoy, hoy+7, 'MXN',
      500, 0, 500, 'Emitida', gen_random_uuid()::text, now());
  INSERT INTO public.pagos_factura(id, factura_id, organization_id, fecha_pago, monto, moneda,
    tipo_cambio, monto_aplicado_factura, forma_pago, referencia, notas, diferencia_cambiaria_mxn)
    VALUES(pago, fac, fx.org_a, hoy, 100, 'MXN', 1, 100, 'Transferencia', 'AUD-ARQ122', '', 0),
      (pago_legacy, fac, fx.org_a, hoy, 50, 'MXN', 1, 50, 'Transferencia', 'AUD-ARQ122-LEGACY', '', 0);
  INSERT INTO public.cuentas_bancarias(id, organization_id, alias, moneda, saldo_inicial, fecha_saldo_inicial)
    VALUES(cuenta, fx.org_a, 'Banco pruebas', 'MXN', 0, hoy-30);
  INSERT INTO public.bbva_movimientos(id, organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
    cargo, abono, hash_dedupe, estado_conciliacion)
    VALUES(mov,fx.org_a,cuenta,hoy,'Prueba','AUD-ARQ122',0,100,'arq122-ok','Pendiente'),
      (mov_erroneo,fx.org_a,cuenta,hoy,'Prueba','AUD-ARQ122-B',100,0,'arq122-error','Pendiente'),
      (mov_legacy,fx.org_a,cuenta,hoy,'Prueba','AUD-ARQ122-LEGACY',0,50,'arq122-old','Pendiente');

  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,subtipo_gasto)
    VALUES(prov,fx.org_a,'Proveedor pruebas','GastoOperativo','Otros');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(cat,fx.org_a,'Pruebas');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
    fecha_emision,moneda,tipo_cambio_usd,subtotal,total,estado,estado_aprobacion)
    VALUES(provfac,fx.org_a,prov,cat,'AUD-ARQ122',hoy,'MXN',1,100,100,'Vigente','aprobada');

  PERFORM pg_temp.as_user(fx.admin_b);
  PERFORM pg_temp.assert((SELECT count(*) FROM public.portal_embarques_distribucion(ARRAY[cli])) = 0,
    'RLS excluye embarques ajenos del agregado');
  BEGIN
    PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago);
    RAISE EXCEPTION 'Debe rechazar una conciliación de otra organización';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'LC_CONCILIACION_CONCURRENTE' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.completar_conceptos_captura_proveedor(provfac,fx.org_a,partidas);
    RAISE EXCEPTION 'Debe rechazar conceptos de una factura ajena';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM pg_temp.as_user(actor_sin_permiso);
  BEGIN
    PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago);
    RAISE EXCEPTION 'Coordinación carece de permiso financiero para conciliar';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM pg_temp.as_user(fx.admin_a);
  PERFORM pg_temp.assert((SELECT total FROM public.portal_embarques_distribucion(ARRAY[cli]) WHERE estado='Confirmado')=501,
    'agregado incluye más de 500 embarques');
  PERFORM pg_temp.assert(NOT EXISTS (SELECT FROM public.portal_embarques_distribucion(ARRAY[cli]) WHERE estado='Cancelado'),
    'excluye embarques inactivos');
  BEGIN
    PERFORM public.conciliar_movimiento_pago(mov_erroneo,'cxc',pago);
    RAISE EXCEPTION 'El cargo no puede conciliarse con un cobro';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'LC_MOVIMIENTO_SENTIDO_COBRO:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
  INSERT INTO public.cuentas_bancarias(id, organization_id, alias, moneda, saldo_inicial, fecha_saldo_inicial)
    VALUES(cuenta_b, fx.org_a, 'Banco secundario', 'MXN', 0, hoy-30);
  UPDATE public.pagos_factura SET cuenta_bancaria_id=cuenta_b WHERE id=pago;
  PERFORM pg_temp.as_user(fx.admin_a);
  BEGIN
    PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago);
    RAISE EXCEPTION 'Se aceptó un cobro de otra cuenta';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT LIKE 'LC_MOVIMIENTO_CUENTA_COBRO:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
  UPDATE public.pagos_factura SET cuenta_bancaria_id=NULL, forma_pago='01' WHERE id=pago;
  PERFORM pg_temp.as_user(fx.admin_a);
  BEGIN
    PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago);
    RAISE EXCEPTION 'Se aceptó efectivo como depósito';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT LIKE 'LC_MOVIMIENTO_COBRO_EFECTIVO:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
  UPDATE public.pagos_factura SET cuenta_bancaria_id=cuenta, forma_pago='Transferencia' WHERE id=pago;
  PERFORM pg_temp.as_user(fx.admin_a);
  PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago);
  UPDATE public.bbva_movimientos SET pago_factura_id=pago_legacy, estado_conciliacion='Conciliado',
    conciliado_por=auth.uid(), conciliado_at=now() WHERE id=mov_legacy;
  PERFORM public.completar_conceptos_captura_proveedor(provfac,fx.org_a,partidas);
  PERFORM public.completar_conceptos_captura_proveedor(provfac,fx.org_a,partidas);
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.assert((SELECT count(*) FROM public.bitacora_actividad WHERE entidad_id=mov
    AND accion='Concilió movimiento bancario' AND organization_id=fx.org_a AND usuario_id=fx.admin_a)=1,
    'conciliación y bitácora llevan el mismo actor y tenant');
  PERFORM pg_temp.assert(NOT EXISTS (SELECT 1 FROM public.bitacora_actividad WHERE entidad_id=mov_legacy
    AND accion='Concilió movimiento bancario'), 'la escritura del cliente anterior conserva su propia bitácora');
  PERFORM pg_temp.assert((SELECT estado_conciliacion FROM public.bbva_movimientos WHERE id=mov_erroneo)='Pendiente',
    'la transacción fallida no modifica el movimiento');
  PERFORM pg_temp.assert((SELECT count(*) FROM public.proveedor_facturas_conceptos
    WHERE proveedor_factura_id=provfac AND concepto_costo_id IS NULL)=1,
    'un reintento con la misma partida no la duplica');
END;
$test$;

ROLLBACK;
