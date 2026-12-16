-- Regresión transaccional con fixtures normales del producto.
BEGIN;
DO $fixture$
DECLARE
  v_org  uuid := 'e1111111-1111-1111-1111-111111111111';
  v_uid  uuid := 'e5555555-5555-5555-5555-555555555555';
  v_prov uuid := 'e3333333-3333-3333-3333-333333333333';
  v_cat  uuid := 'e6666666-6666-6666-6666-666666666666';
BEGIN
  INSERT INTO public.organizations (id, nombre) VALUES (v_org, 'Test Org E Anticipos')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.users (id, email) VALUES (v_uid, 'anticipos-e@test.mx')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (v_org, v_uid, 'contador') ON CONFLICT DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (v_uid, 'contador')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.proveedores (id, organization_id, nombre, categoria, subtipo_gasto)
  VALUES (v_prov, v_org, 'Test Prov E', 'GastoOperativo', 'Otros')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.presupuesto_categorias (id, organization_id, nombre, orden, activa, tipo_contable)
  VALUES (v_cat, v_org, 'Cat E', 0, true, 'CostoDirectoEmbarque')
  ON CONFLICT (id) DO NOTHING;

  -- fecha_saldo_inicial explícita: el DEFAULT usa la fecha UTC, que puede ser
  -- posterior a public.fecha_negocio_mx() (CDMX) y bloquearía el guard de movimientos.
  INSERT INTO public.cuentas_bancarias (id, organization_id, alias, moneda, fecha_saldo_inicial, saldo_inicial)
  VALUES ('e7777777-7777-7777-7777-777777777777', v_org, 'MXN E', 'MXN'::public.moneda, public.fecha_negocio_mx(), 500)
  ON CONFLICT (id) DO NOTHING;

  -- Contrato de OP116-012: cuenta que se desactivó antes del primer egreso.
  INSERT INTO public.cuentas_bancarias (id, organization_id, alias, moneda, fecha_saldo_inicial, activa)
  VALUES ('ea000000-0000-0000-0000-00000000000d', v_org, 'MXN inactiva', 'MXN', public.fecha_negocio_mx(), false);
  -- Facturas MXN abiertas para el pago en lote (mínimo 2 renglones).
  INSERT INTO public.proveedor_facturas (
    id, organization_id, proveedor_id, proveedor_nombre, folio_proveedor,
    categoria_presupuesto_id, moneda, subtotal, iva, total,
    estado, estado_aprobacion, fecha_emision
  ) VALUES (
    'eb000000-0000-0000-0000-00000000000b', v_org, v_prov, 'Test Prov E', 'MNY-P12-01',
    v_cat, 'MXN'::public.moneda, 300, 0, 300, 'Vigente', 'aprobada',
    public.fecha_negocio_mx() - 5
  ), (
    'eb000000-0000-0000-0000-00000000000c', v_org, v_prov, 'Test Prov E', 'MNY-P12-02',
    v_cat, 'MXN'::public.moneda, 200, 0, 200, 'Vigente', 'aprobada',
    public.fecha_negocio_mx() - 5
  ) ON CONFLICT (id) DO NOTHING;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END
$fixture$ LANGUAGE plpgsql;

DO $regresion$
DECLARE
  p uuid := 'e3333333-3333-3333-3333-333333333333';
  c uuid := 'e7777777-7777-7777-7777-777777777777';
  inactiva uuid := 'ea000000-0000-0000-0000-00000000000d';
  f uuid := 'eb000000-0000-0000-0000-00000000000b';
  d date := public.fecha_negocio_mx();
  a public.anticipos_proveedor; b public.anticipos_proveedor;
  ap public.anticipos_aplicaciones; reap public.anticipos_aplicaciones;
  k uuid := gen_random_uuid(); h uuid := gen_random_uuid();
BEGIN
  IF has_table_privilege('authenticated', 'public.cierre_embarque_log', 'INSERT')
     OR NOT has_table_privilege('authenticated', 'public.cierre_embarque_log', 'SELECT')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.cerrar_embarque(uuid)'::regprocedure AND prosecdef) THEN
    RAISE EXCEPTION 'OP116-001: el histórico se consulta y solo lo registra el flujo transaccional';
  END IF;
  BEGIN
    PERFORM public.registrar_anticipo_proveedor(p,111,'MXN',d,NULL,'Transferencia','PRUEBA',inactiva);
    RAISE EXCEPTION 'OP116-012: faltó revalidar la cuenta';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'LC_ANTICIPO_CUENTA_INACTIVA:%' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bbva_movimientos WHERE cuenta_bancaria_id=inactiva) THEN
    RAISE EXCEPTION 'OP116-012: movimiento inesperado';
  END IF;

  a := public.registrar_anticipo_proveedor(p,100,'MXN',d,NULL,'Transferencia','OP116',c,NULL,NULL,k);
  b := public.registrar_anticipo_proveedor(p,100,'MXN',d,NULL,'Transferencia','OP116',c,NULL,NULL,k);
  IF a.id IS DISTINCT FROM b.id OR a.saldo_disponible <> 100 THEN
    RAISE EXCEPTION 'OP116-011/013: alta válida no recuperada por contador';
  END IF;
  ap := public.aplicar_anticipo_a_factura(a.id,f,25,d,h);
  reap := public.aplicar_anticipo_a_factura(a.id,f,25,d,h);
  IF ap.id IS DISTINCT FROM reap.id THEN RAISE EXCEPTION 'OP116-011: aplicación duplicada'; END IF;
  PERFORM public.eliminar_pago_proveedor(ap.pago_proveedor_id,'Corrección de la aplicación');
  BEGIN
    PERFORM public.aplicar_anticipo_a_factura(a.id,f,25,d,h);
    RAISE EXCEPTION 'OP116-011: la aplicación revertida debe avisar';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_ANTICIPO_REVERTIDO:%' THEN RAISE; END IF;
  END;
  PERFORM public.cancelar_anticipo_proveedor(a.id,'Corrección del registro');
  BEGIN
    PERFORM public.registrar_anticipo_proveedor(p,100,'MXN',d,NULL,'Transferencia','OP116',c,NULL,NULL,k);
    RAISE EXCEPTION 'OP116-011: el alta anulada debe avisar';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_ANTICIPO_REVERTIDO:%' THEN RAISE; END IF;
  END;

  a := public.registrar_anticipo_proveedor(p,75,'MXN',d,NULL,'Transferencia','OP116-DEV',c);
  b := public.devolver_anticipo_proveedor(a.id,75,d,c,'OP116-DEV','Devolución total','Bancario');
  IF b.estado <> 'devuelto' OR b.saldo_disponible <> 0 THEN RAISE EXCEPTION 'OP116-010: devolución'; END IF;
  BEGIN
    PERFORM public.aplicar_anticipo_a_factura(a.id,f,1,d,gen_random_uuid());
    RAISE EXCEPTION 'OP116-010: la devolución es definitiva';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_ANTICIPO_YA_DEVUELTO:%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.cancelar_anticipo_proveedor(a.id,'Solicitud anterior');
    RAISE EXCEPTION 'OP116-010: anulación posterior a devolución';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_ANTICIPO_YA_DEVUELTO:%' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM public.bbva_movimientos WHERE anticipo_proveedor_id=a.id AND deleted_at IS NULL) <> 2
     OR EXISTS (SELECT 1 FROM public.anticipos_aplicaciones WHERE anticipo_id=a.id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'OP116-010: se alteró la trazabilidad';
  END IF;
  RAISE NOTICE 'RESULTADO OP116-001,010,011,012,013: contrato de permisos, cargo único, reversión, devolución y cuenta';
END $regresion$;

-- OP116-009. El navegador conserva el UUID sólo mientras no hay acuse.
-- Dos envíos del mismo lote parcial deben cargar una sola vez la cuenta.
DO $lote$
DECLARE
  id1 uuid; id2 uuid;
  datos jsonb := jsonb_build_object(
    'proveedor_id','e3333333-3333-3333-3333-333333333333',
    'cuenta_bancaria_id','e7777777-7777-7777-7777-777777777777',
    'moneda','MXN','fecha_pago',public.fecha_negocio_mx(),'metodo_pago','Transferencia',
    'referencia','OP116-009','importe_recibido',100,'request_id',gen_random_uuid(),
    'renglones',jsonb_build_array(
      jsonb_build_object('factura_id','eb000000-0000-0000-0000-00000000000b','monto',75),
      jsonb_build_object('factura_id','eb000000-0000-0000-0000-00000000000c','monto',25)));
BEGIN
  id1 := public.registrar_pago_proveedor_lote(datos);
  id2 := public.registrar_pago_proveedor_lote(datos);
  IF id1 IS NULL OR id1 IS DISTINCT FROM id2
    OR (SELECT count(*) FROM public.pagos_proveedor WHERE lote_id=id1 AND deleted_at IS NULL) <> 2
    OR (SELECT sum(monto) FROM public.pagos_proveedor WHERE lote_id=id1 AND deleted_at IS NULL) <> 100
    OR (SELECT count(*) FROM public.bbva_movimientos WHERE pago_proveedor_lote_id=id1 AND deleted_at IS NULL AND cargo=100) <> 1 THEN
    RAISE EXCEPTION 'OP116-009: se esperaba un lote, dos aplicaciones y un solo cargo de 100 MXN';
  END IF;
  RAISE NOTICE 'RESULTADO OP116-009: mismo lote parcial con dos aplicaciones y un cargo de 100 MXN';
END $lote$;
ROLLBACK;
