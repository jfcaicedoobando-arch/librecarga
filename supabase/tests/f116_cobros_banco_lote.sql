-- F116-001/002/004/008. Dos facturas emitidas en una organización de prueba.
-- Las capturas y bajas usan el rol efectivo y las RPC de la interfaz.
BEGIN;
INSERT INTO public.organizations (id, nombre)
VALUES ('fa160000-0000-4000-8000-000000000001', 'Regio Forwarding QA');
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('fa160000-0000-4000-8000-000000000002', 'cobros-qa@example.test', '{"skip_auto_org":true}');
INSERT INTO public.organization_members (organization_id, user_id, role)
VALUES ('fa160000-0000-4000-8000-000000000001', 'fa160000-0000-4000-8000-000000000002', 'contador');
INSERT INTO public.clientes (id, organization_id, nombre, email)
VALUES ('fa160000-0000-4000-8000-000000000003', 'fa160000-0000-4000-8000-000000000001',
        'Refacciones Industriales Regiomontanas', 'compras@example.test');
INSERT INTO public.facturas (id, organization_id, cliente_id, cliente_nombre, numero,
  subtotal, iva, total, moneda, metodo_pago, fecha_emision, fecha_vencimiento, estado)
VALUES ('fa160000-0000-4000-8000-000000000004', 'fa160000-0000-4000-8000-000000000001',
  'fa160000-0000-4000-8000-000000000003', 'Refacciones Industriales Regiomontanas', 'QA-COBRO-1',
  1000, 0, 1000, 'MXN', 'PPD', public.fecha_negocio_mx() - 1, public.fecha_negocio_mx() + 30, 'Borrador');
INSERT INTO public.conceptos_factura (factura_id, organization_id, descripcion, cantidad, precio_unitario, total, moneda)
VALUES ('fa160000-0000-4000-8000-000000000004', 'fa160000-0000-4000-8000-000000000001',
        'Coordinación logística Ningbo–Manzanillo', 1, 1000, 1000, 'MXN');
UPDATE public.facturas SET estado = 'Emitida', uuid_fiscal = 'fa160000-0000-4000-8000-000000000005'
WHERE id = 'fa160000-0000-4000-8000-000000000004';
INSERT INTO public.cuentas_bancarias (id, organization_id, alias, banco, moneda,
  saldo_inicial, fecha_saldo_inicial, activa)
VALUES ('fa160000-0000-4000-8000-000000000006', 'fa160000-0000-4000-8000-000000000001',
        'Cobros QA MXN', 'BBVA', 'MXN', 0, public.fecha_negocio_mx() - 30, true);

-- RF-002: la cuenta pudo dejar de estar disponible después de abrir la captura.
INSERT INTO public.cuentas_bancarias (id, organization_id, alias, banco, moneda,
  saldo_inicial, fecha_saldo_inicial, activa, deleted_at)
VALUES ('fa160000-0000-4000-8000-000000000009', 'fa160000-0000-4000-8000-000000000001',
        'Inactiva QA', 'BBVA', 'MXN', 0, public.fecha_negocio_mx() - 30, false, NULL),
       ('fa160000-0000-4000-8000-000000000010', 'fa160000-0000-4000-8000-000000000001',
        'Archivada QA', 'BBVA', 'MXN', 0, public.fecha_negocio_mx() - 30, true, now());

INSERT INTO public.facturas (id, organization_id, cliente_id, cliente_nombre, numero,
  subtotal, iva, total, moneda, metodo_pago, fecha_emision, fecha_vencimiento, estado)
VALUES ('fa160000-0000-4000-8000-000000000014', 'fa160000-0000-4000-8000-000000000001',
  'fa160000-0000-4000-8000-000000000003', 'Refacciones Industriales Regiomontanas', 'QA-COBRO-2',
  1000, 0, 1000, 'MXN', 'PPD', public.fecha_negocio_mx() - 1, public.fecha_negocio_mx() + 30, 'Borrador');
INSERT INTO public.conceptos_factura (factura_id, organization_id, descripcion, cantidad, precio_unitario, total, moneda)
VALUES ('fa160000-0000-4000-8000-000000000014', 'fa160000-0000-4000-8000-000000000001',
        'Coordinación logística Ningbo–Manzanillo', 1, 1000, 1000, 'MXN');
UPDATE public.facturas SET estado = 'Emitida', uuid_fiscal = 'fa160000-0000-4000-8000-000000000015'
WHERE id = 'fa160000-0000-4000-8000-000000000014';

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('fa160000-0000-4000-8000-000000000043', 'tesoreria-qa@example.test', '{"skip_auto_org":true}');
INSERT INTO public.organization_members (organization_id, user_id, role)
VALUES ('fa160000-0000-4000-8000-000000000001', 'fa160000-0000-4000-8000-000000000043', 'tesorero');
SELECT set_config('request.jwt.claims', '{"sub":"fa160000-0000-4000-8000-000000000043","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  v_fac uuid := 'fa160000-0000-4000-8000-000000000004';
  v_cuenta uuid := 'fa160000-0000-4000-8000-000000000006';
  v_llave uuid := 'fa160000-0000-4000-8000-000000000007';
  v_id uuid;
  v_res jsonb;
BEGIN
  v_res := public.registrar_pago_factura_atomico(v_fac, public.fecha_negocio_mx(), 100, 'MXN', 1, 100,
    '03', 'SPEI-1', 'Original', 0, v_cuenta, v_llave);
  v_id := (v_res->>'pago_id')::uuid;
  v_res := public.registrar_pago_factura_atomico(v_fac, public.fecha_negocio_mx(), 100, 'MXN', 1, 100,
    '03', '  SPEI-1 ', 'Nota del reintento', 0, v_cuenta, v_llave);
  IF (v_res->>'pago_id')::uuid IS DISTINCT FROM v_id OR (v_res->>'reintento')::boolean IS NOT TRUE
     OR (SELECT count(*) FROM public.bbva_movimientos WHERE pago_factura_id = v_id AND abono = 100 AND deleted_at IS NULL) <> 1 THEN
    RAISE EXCEPTION 'F116-002: el tesorero debe poder abonar una sola vez';
  END IF;
  BEGIN
    PERFORM public.registrar_pago_factura_atomico(v_fac, public.fecha_negocio_mx(), 100, 'MXN', 1, 100,
      '03', 'SPEI-2', '', 0, v_cuenta, v_llave);
    RAISE EXCEPTION 'F116-008: admitió una transferencia distinta con la misma llave';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT LIKE 'LC_PAGO_REINTENTO_DISTINTO:%' THEN RAISE; END IF;
  END;
  IF NOT EXISTS (SELECT 1 FROM public.pagos_factura WHERE id = v_id AND notas = 'Original' AND referencia = 'SPEI-1') THEN
    RAISE EXCEPTION 'F116-008: se alteró el cobro original';
  END IF;
  BEGIN
    PERFORM public.registrar_pago_factura_atomico(v_fac, public.fecha_negocio_mx(), 100, 'MXN', 1, 100,
      '03', 'SPEI-3', '', 0, 'fa160000-0000-4000-8000-000000000009', gen_random_uuid());
    RAISE EXCEPTION 'F116-002: el tesorero pudo usar una cuenta inactiva';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_COBRO_CUENTA_INACTIVA:%' THEN RAISE; END IF;
  END;
  PERFORM public.eliminar_pago_cliente(v_id);
END
$test$;

SELECT set_config('request.jwt.claims', '{"sub":"fa160000-0000-4000-8000-000000000002","role":"authenticated"}', true);
DO $test$
DECLARE
  v_lote jsonb;
  v_payload jsonb;
  v_a uuid;
  v_b uuid;
  v_id uuid;
  v_res jsonb;
  v_tipo text;
  v_saldo numeric := public.saldo_factura_bruto('fa160000-0000-4000-8000-000000000004');
BEGIN
  FOREACH v_tipo IN ARRAY ARRAY['sistema', 'estado_cuenta', 'rep'] LOOP
    v_payload := jsonb_build_object(
      'cliente_id', 'fa160000-0000-4000-8000-000000000003',
      'moneda', 'MXN', 'forma_pago', '03', 'referencia', 'LOTE-' || v_tipo,
      'cuenta_bancaria_id', CASE WHEN v_tipo <> 'estado_cuenta' THEN 'fa160000-0000-4000-8000-000000000006' END,
      'importe_recibido', 200,
      'request_id', gen_random_uuid(), 'renglones',
      '[{"factura_id":"fa160000-0000-4000-8000-000000000004","monto":100},
        {"factura_id":"fa160000-0000-4000-8000-000000000014","monto":100}]'::jsonb);
    v_lote := public.registrar_pago_cliente_lote(v_payload);
    v_id := (v_lote->>'lote_id')::uuid;
    v_a := (v_lote#>>'{pagos,0,pago_id}')::uuid;
    v_b := (v_lote#>>'{pagos,1,pago_id}')::uuid;
    IF v_tipo = 'estado_cuenta' THEN
      -- Simular una conciliación con línea de cartola. El trigger determina su origen por hash.
      INSERT INTO public.bbva_movimientos (organization_id, cuenta_bancaria_id, fecha, hash_dedupe,
        concepto, abono, estado_conciliacion, pago_factura_lote_id, conciliado_por, conciliado_at)
      VALUES ('fa160000-0000-4000-8000-000000000001', 'fa160000-0000-4000-8000-000000000006',
        public.fecha_negocio_mx(), 'qa-cartola-' || v_id, 'SPEI importado', 200, 'Conciliado', v_id, auth.uid(), now());
    END IF;
    v_res := public.eliminar_pago_cliente(v_a);
    IF (v_res->>'lote_pendiente_revision')::boolean IS NOT TRUE OR NOT EXISTS (
      SELECT 1 FROM public.bbva_movimientos WHERE pago_factura_lote_id = v_id AND deleted_at IS NULL
        AND motivo_ignorar LIKE '%revisar lote%' AND abono = 200) THEN
      RAISE EXCEPTION 'F116-001: el lote parcial debe conservar su depósito y advertir la revisión';
    END IF;
    IF (public.eliminar_pago_cliente(v_a)->>'ya_eliminado')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'F116-001: segunda baja no idempotente';
    END IF;
    BEGIN
      PERFORM public.registrar_pago_cliente_lote(v_payload);
      RAISE EXCEPTION 'F116-001: reactivó el lote parcial';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM NOT LIKE 'LC_COBRO_LOTE_REVERTIDO:%' THEN RAISE; END IF;
    END;
    IF v_tipo = 'rep' THEN
      UPDATE public.pagos_factura SET estado_rep = 'Cancelado', rep_cancelado_en = now() WHERE id = v_b;
    ELSE
      v_res := public.eliminar_pago_cliente(v_b);
    END IF;
    IF EXISTS (SELECT 1 FROM public.bbva_movimientos WHERE pago_factura_lote_id = v_id AND deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM public.pagos_factura_lote WHERE id = v_id AND deleted_at IS NULL)
       OR public.saldo_factura_bruto('fa160000-0000-4000-8000-000000000004') IS DISTINCT FROM v_saldo
       OR public.saldo_factura_bruto('fa160000-0000-4000-8000-000000000014') IS DISTINCT FROM v_saldo THEN
      RAISE EXCEPTION 'F116-001: lote sin aplicaciones sigue activo o con saldo incorrecto (%)', v_tipo;
    END IF;
    IF v_tipo = 'estado_cuenta' AND ((v_res->>'movimientos_desvinculados')::int IS DISTINCT FROM 1 OR NOT EXISTS (
      SELECT 1 FROM public.bbva_movimientos WHERE hash_dedupe = 'qa-cartola-' || v_id AND deleted_at IS NULL
        AND pago_factura_lote_id IS NULL AND estado_conciliacion = 'Pendiente' AND conciliado_por IS NULL
        AND conciliado_at IS NULL AND abono = 200)) THEN
      RAISE EXCEPTION 'F116-001: la línea importada debe quedar libre para conciliar';
    ELSIF v_tipo = 'sistema' AND (v_res->>'movimientos_baja')::int IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'F116-001: no se dio de baja el espejo';
    END IF;
  END LOOP;
END
$test$;

-- F116-004. Un cobro confirmado cuyo espejo necesita reparación no es
-- equivalente a un alta rechazada por la cuenta bancaria.
RESET ROLE;
-- Cobro heredado sin espejo en una cuenta ya inactiva.
INSERT INTO public.pagos_factura (organization_id, factura_id, fecha_pago, monto, moneda, tipo_cambio,
  monto_aplicado_factura, forma_pago, referencia, cuenta_bancaria_id, client_request_id, created_by)
VALUES ('fa160000-0000-4000-8000-000000000001', 'fa160000-0000-4000-8000-000000000004',
  public.fecha_negocio_mx(), 30, 'MXN', 1, 30, '03', 'REPARAR', 'fa160000-0000-4000-8000-000000000009',
  'fa160000-0000-4000-8000-000000000029', 'fa160000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
  BEGIN
    PERFORM public.registrar_pago_factura_atomico('fa160000-0000-4000-8000-000000000004',
      public.fecha_negocio_mx(), 30, 'MXN', 1, 30, '03', 'REPARAR', '', 0,
      'fa160000-0000-4000-8000-000000000009', 'fa160000-0000-4000-8000-000000000029');
    RAISE EXCEPTION 'F116-004: no avisó de la reparación pendiente';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT LIKE 'LC_COBRO_REPARACION_PENDIENTE:%' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM public.pagos_factura WHERE deleted_at IS NULL
      AND client_request_id = 'fa160000-0000-4000-8000-000000000029') <> 1 THEN
    RAISE EXCEPTION 'F116-004: la reparación pendiente no debe duplicar ni dar de baja el cobro';
  END IF;
END
$test$;
ROLLBACK;
