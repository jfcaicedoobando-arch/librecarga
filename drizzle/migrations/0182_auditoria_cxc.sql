-- CXC-02/03. Misma comprobación antes del traslado y al cerrar. La anulación
-- de un REP puede haber dado de baja el espejo o liberado el extracto real.
-- Ninguno se reactiva ni se concilia automáticamente.
CREATE OR REPLACE FUNCTION public._refact_validar_abono(p_pago public.pagos_factura)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public'
AS $function$
DECLARE
  v_cuenta uuid := p_pago.cuenta_bancaria_id;
  v_mov public.bbva_movimientos%ROWTYPE;
BEGIN
  IF p_pago.lote_id IS NOT NULL THEN
    SELECT cuenta_bancaria_id INTO v_cuenta FROM public.pagos_factura_lote
     WHERE id = p_pago.lote_id AND organization_id = p_pago.organization_id
       AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_REFACT_LOTE_INVALIDO: revisa el lote de cobro en Tesorería';
    END IF;
  END IF;
  SELECT m.* INTO v_mov FROM public.bbva_movimientos m
   WHERE m.organization_id = p_pago.organization_id AND m.deleted_at IS NULL
     AND ((p_pago.lote_id IS NULL AND m.pago_factura_id = p_pago.id)
          OR m.pago_factura_lote_id = p_pago.lote_id)
   FOR UPDATE;
  -- Cobros sin cuenta ni movimiento bancario (p. ej. efectivo).
  IF NOT FOUND AND v_cuenta IS NULL THEN RETURN; END IF;
  IF v_mov.id IS NULL OR v_mov.estado_conciliacion IS DISTINCT FROM 'Conciliado'
     OR COALESCE(v_mov.abono, 0) <= 0
     OR (v_cuenta IS NOT NULL AND v_mov.cuenta_bancaria_id IS DISTINCT FROM v_cuenta) THEN
    RAISE EXCEPTION 'LC_REFACT_ABONO_PENDIENTE: revisa el depósito en Tesorería. El cobro requiere un abono vigente y conciliado.';
  END IF;
END;
$function$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public._refact_validar_abono(public.pagos_factura) FROM PUBLIC, anon, authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.reasignar_pago_factura(p_pago_id uuid, p_factura_destino_id uuid, p_caso_id uuid DEFAULT NULL::uuid, p_ordenante_nombre text DEFAULT NULL::text, p_ordenante_rfc text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_p public.pagos_factura%ROWTYPE;
  v_dest public.facturas%ROWTYPE;
  v_new_id uuid;
  v_aplicado numeric;
  v_saldo numeric;
  v_pagado numeric;
  v_ncs numeric;
  v_ord_nombre text := NULLIF(btrim(COALESCE(p_ordenante_nombre, '')), '');
  v_ord_rfc text := NULLIF(upper(btrim(COALESCE(p_ordenante_rfc, ''))), '');
BEGIN
  SELECT * INTO v_p FROM public.pagos_factura WHERE id = p_pago_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_REFACT_PAGO_NO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public._assert_refacturador(v_p.organization_id);
  IF p_caso_id IS NOT NULL THEN
    PERFORM 1 FROM public.refacturaciones
     WHERE id = p_caso_id AND organization_id = v_p.organization_id AND estado = 'abierto'
       AND factura_original_id = v_p.factura_id AND factura_nueva_id = p_factura_destino_id
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_REFACT_CASO_INCONSISTENTE: revisa las facturas del caso abierto';
    END IF;
  END IF;
  -- Mismo orden que eliminar_pago_cliente. Releer tras los bloqueos para
  -- impedir dos traslados simultáneos del mismo cobro.
  IF v_p.lote_id IS NOT NULL THEN
    PERFORM 1 FROM public.pagos_factura_lote
     WHERE id = v_p.lote_id AND organization_id = v_p.organization_id FOR UPDATE;
  END IF;
  SELECT p.* INTO v_p FROM public.pagos_factura p
   WHERE p.id = p_pago_id AND p.deleted_at IS NULL
     AND p.organization_id = v_p.organization_id AND p.factura_id = v_p.factura_id
     AND p.lote_id IS NOT DISTINCT FROM v_p.lote_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_REFACT_PAGO_NO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;
  IF v_p.uuid_rep IS NOT NULL AND v_p.rep_cancelado_en IS NULL THEN
    RAISE EXCEPTION 'LC_REFACT_REP_VIVO: cancela el complemento de pago (REP) antes de reasignar el pago'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_ord_nombre IS NULL THEN
    RAISE EXCEPTION 'LC_REFACT_ORDENANTE_REQUERIDO: captura el nombre de la empresa que realizó el depósito'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_ord_rfc IS NOT NULL AND NOT public._rfc_valido(v_ord_rfc, true) THEN
    RAISE EXCEPTION 'LC_REFACT_RFC_INVALIDO: el RFC del ordenante (%) no tiene formato válido del SAT', v_ord_rfc
      USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_dest FROM public.facturas WHERE id = p_factura_destino_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_REFACT_FACTURA_NO_ENCONTRADA' USING ERRCODE = 'P0002';
  END IF;
  IF v_dest.organization_id <> v_p.organization_id THEN
    RAISE EXCEPTION 'LC_REFACT_FACTURA_OTRA_ORG' USING ERRCODE = '42501';
  END IF;
  IF v_dest.uuid_fiscal IS NULL OR v_dest.estado IN ('Borrador','Cancelada','Sustituida') THEN
    RAISE EXCEPTION 'LC_REFACT_FACTURA_NO_TIMBRADA: la factura destino debe estar timbrada y vigente'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_dest.moneda <> v_p.moneda THEN
    RAISE EXCEPTION 'LC_REFACT_MONEDA_INCONSISTENTE: el pago está en % y la factura destino en %', v_p.moneda, v_dest.moneda
      USING ERRCODE = 'P0001';
  END IF;
  IF v_dest.moneda <> 'MXN' AND COALESCE(v_p.tipo_cambio, 0) <= 0 THEN
    RAISE EXCEPTION 'LC_REFACT_TC_REQUERIDO: el pago en % requiere tipo de cambio', v_dest.moneda
      USING ERRCODE = 'P0001';
  END IF;
  SELECT COALESCE(SUM(monto_aplicado_factura), 0) INTO v_pagado
  FROM public.pagos_factura
  WHERE factura_id = p_factura_destino_id AND deleted_at IS NULL
    AND NOT public.pago_rep_anulado(estado_rep);
  -- Ola v16 (1): canon único de NC convertidas a la moneda de la factura
  -- (no sumar `monto` crudo, que mezcla monedas).
  v_ncs := public.nc_aplicadas_en_moneda_factura(p_factura_destino_id);
  v_saldo := COALESCE(v_dest.total, 0) - v_pagado - v_ncs;
  -- CXC-05. El aplicado de origen puede estar en otra moneda. Usar
  -- la misma conversión que tg_pagos_factura_monto_convertido.
  v_aplicado := public.convertir_monto_pago_a_factura(
    v_p.monto, v_p.moneda, v_p.tipo_cambio, v_dest.moneda, v_dest.tipo_cambio);
  -- Tolerancia canónica del trigger de sobrepago: 0.005 (medio centavo).
  IF ROUND(v_aplicado, 2) > ROUND(v_saldo, 2) + 0.005 THEN
    RAISE EXCEPTION 'LC_REFACT_SOBREPAGO: el pago (%) excede el saldo de la factura destino (%)',
      v_aplicado, v_saldo USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._refact_validar_abono(v_p);
  -- 1) Baja lógica del pago original.
  UPDATE public.pagos_factura
     SET deleted_at = now(), deleted_by = auth.uid(),
         notas = COALESCE(notas, '') || ' [Reasignado a factura ' || COALESCE(v_dest.numero, '') || ']',
         refacturacion_id = COALESCE(p_caso_id, refacturacion_id)
   WHERE id = p_pago_id;
  -- 2) Alta del pago equivalente en la factura destino.
  INSERT INTO public.pagos_factura (
    factura_id, organization_id, fecha_pago, monto, moneda, tipo_cambio,
    monto_aplicado_factura, forma_pago, referencia, notas,
    diferencia_cambiaria_mxn, embarque_id, cuenta_bancaria_id, created_by,
    ordenante_distinto, ordenante_nombre, ordenante_rfc, refacturacion_id, lote_id
  ) VALUES (
    p_factura_destino_id, v_p.organization_id, v_p.fecha_pago, v_p.monto, v_p.moneda, v_p.tipo_cambio,
    v_aplicado, v_p.forma_pago, v_p.referencia,
    COALESCE(v_p.notas, '') || ' [Reasignado desde pago ' || p_pago_id::text || ']',
    COALESCE(v_p.diferencia_cambiaria_mxn, 0), v_dest.embarque_id, v_p.cuenta_bancaria_id, auth.uid(),
    true, v_ord_nombre, v_ord_rfc, p_caso_id, v_p.lote_id
  )
  RETURNING id INTO v_new_id;
  -- 3) El depósito del lote sigue en su encabezado. En el individual
  -- conservar la conciliación y la identidad del extracto. Sólo el espejo
  -- generado cambia de clave para que eliminar_pago_cliente lo reconozca.
  IF v_p.lote_id IS NULL THEN
    UPDATE public.bbva_movimientos
       SET pago_factura_id = v_new_id,
           hash_dedupe = CASE WHEN origen = 'sistema' AND hash_dedupe = 'cobro-' || p_pago_id::text
                              THEN 'cobro-' || v_new_id::text ELSE hash_dedupe END
     WHERE pago_factura_id = p_pago_id AND organization_id = v_p.organization_id
       AND deleted_at IS NULL;
  END IF;
  IF p_caso_id IS NOT NULL THEN
    UPDATE public.refacturaciones
       SET pago_original_id = COALESCE(pago_original_id, p_pago_id),
           pago_nuevo_id = v_new_id,
           paso_actual = 5
     WHERE id = p_caso_id;
  END IF;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  ) VALUES (
    v_p.organization_id, auth.uid(),
    COALESCE((SELECT email FROM auth.users WHERE id = auth.uid()), ''),
    'refacturacion_pago_reasignado', 'facturacion', p_factura_destino_id,
    COALESCE(v_dest.numero, ''),
    jsonb_build_object('caso_id', p_caso_id, 'pago_original_id', p_pago_id,
                       'pago_nuevo_id', v_new_id, 'monto', v_p.monto, 'moneda', v_p.moneda,
                       'ordenante_nombre', v_ord_nombre)
  );
  RETURN v_new_id;
END;
$function$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cerrar_caso_refacturacion(p_caso_id uuid, p_cancelar boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_c public.refacturaciones%ROWTYPE;
  v_val jsonb;
  v_estado_nueva text;
  v_uuid_nueva text;
  v_pago public.pagos_factura%ROWTYPE;
  v_pago_ok boolean := false;
BEGIN
  SELECT * INTO v_c FROM public.refacturaciones WHERE id = p_caso_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_REFACT_CASO_NO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public._assert_refacturador(v_c.organization_id);
  IF p_cancelar IS NOT TRUE THEN
    IF v_c.factura_nueva_id IS NULL THEN
      RAISE EXCEPTION 'LC_REFACT_CIERRE_INCONSISTENTE: falta generar y timbrar la nueva factura'
        USING ERRCODE = 'P0001';
    END IF;
    -- CXC-04. Misma condición de cancelación que guard_estado_factura,
    -- incluso cuando un REP fue cancelado y ya no consume saldo.
    PERFORM 1 FROM public.facturas
     WHERE id IN (v_c.factura_original_id, v_c.factura_nueva_id)
       AND organization_id = v_c.organization_id ORDER BY id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.pagos_factura
                WHERE factura_id = v_c.factura_original_id AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'LC_REFACT_CIERRE_INCONSISTENTE: resuelve todos los pagos de la factura original antes de cerrar';
    END IF;
    SELECT estado::text, uuid_fiscal INTO v_estado_nueva, v_uuid_nueva
    FROM public.facturas WHERE id = v_c.factura_nueva_id AND deleted_at IS NULL
      AND organization_id = v_c.organization_id
      AND COALESCE(cancellation_status, 'none') NOT IN ('pending','verifying','accepted');
    IF v_uuid_nueva IS NULL OR v_estado_nueva IN ('Borrador','Cancelada','Sustituida') THEN
      RAISE EXCEPTION 'LC_REFACT_CIERRE_INCONSISTENTE: la nueva factura debe estar timbrada y vigente'
        USING ERRCODE = 'P0001';
    END IF;
    v_val := public.refacturacion_validar_consistencia(p_caso_id);
    IF NOT (v_val->>'ok')::boolean THEN
      RAISE EXCEPTION 'LC_REFACT_CIERRE_INCONSISTENTE: %',
        COALESCE((v_val->'hallazgos'->0->>'mensaje'), 'la nueva factura no es consistente con la original')
        USING ERRCODE = 'P0001';
    END IF;
    -- Validar cada aplicación, no sólo el último ID guardado por el asistente.
    FOR v_pago IN
      SELECT * FROM public.pagos_factura
       WHERE factura_id = v_c.factura_nueva_id AND organization_id = v_c.organization_id
         AND deleted_at IS NULL AND NOT public.pago_rep_anulado(estado_rep)
       ORDER BY lote_id, id FOR UPDATE
    LOOP
      PERFORM public._refact_validar_abono(v_pago);
      IF v_c.pago_nuevo_id IS NULL OR v_c.pago_nuevo_id = v_pago.id THEN
        v_pago_ok := true;
      END IF;
    END LOOP;
    IF NOT v_pago_ok THEN
      RAISE EXCEPTION 'LC_REFACT_CIERRE_INCONSISTENTE: el pago recibido aún no está aplicado a la nueva factura'
        USING ERRCODE = 'P0001';
    END IF;
    -- Trazabilidad: la proforma origen debe apuntar a la factura viva
    UPDATE public.proformas
       SET factura_id = v_c.factura_nueva_id, updated_at = now()
     WHERE factura_id = v_c.factura_original_id
       AND organization_id = v_c.organization_id
       AND deleted_at IS NULL;
    UPDATE public.proformas
       SET factura_secundaria_id = v_c.factura_nueva_id, updated_at = now()
     WHERE factura_secundaria_id = v_c.factura_original_id
       AND organization_id = v_c.organization_id
       AND deleted_at IS NULL;
  END IF;
  UPDATE public.refacturaciones
     SET estado = CASE WHEN p_cancelar THEN 'cancelado' ELSE 'completado' END,
         paso_actual = CASE WHEN p_cancelar THEN paso_actual ELSE 5 END,
         cerrado_at = now()
   WHERE id = p_caso_id;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  ) VALUES (
    v_c.organization_id, auth.uid(),
    COALESCE((SELECT email FROM auth.users WHERE id = auth.uid()), ''),
    CASE WHEN p_cancelar THEN 'refacturacion_cancelada' ELSE 'refacturacion_completada' END,
    'facturacion', v_c.factura_original_id, '',
    jsonb_build_object('caso_id', p_caso_id, 'factura_nueva_id', v_c.factura_nueva_id)
  );
END;
$function$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cobranza_listado(p_cliente_id uuid DEFAULT NULL::uuid, p_moneda text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_estatus text DEFAULT NULL::text, p_limit integer DEFAULT 2000)
 RETURNS TABLE(id uuid, numero text, cliente_id uuid, cliente_nombre text, expediente text, moneda text, total numeric, pagado numeric, notas_credito_aplicadas numeric, saldo numeric, fecha_emision date, fecha_vencimiento date, dias_vencido integer, estatus_cobranza text, estado_factura text, tipo_cambio numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid := public.org_scope();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 2000), 1), 5000);
BEGIN
  IF v_org IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH cartera AS (
    SELECT
      f.id,
      f.numero,
      f.cliente_id,
      f.cliente_nombre,
      COALESCE(NULLIF(btrim(f.expediente), ''), e.expediente)::text AS expediente,
      f.moneda::text AS moneda,
      f.total,
      COALESCE(pg.pagado, 0)::numeric AS pagado,
      COALESCE(nc.notas, 0)::numeric AS notas,
      GREATEST(0, f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0))::numeric AS saldo,
      f.fecha_emision,
      f.fecha_vencimiento,
      (public.fecha_negocio_mx() - COALESCE(f.fecha_vencimiento, f.fecha_emision))::integer AS dias_vencido,
      f.estado::text AS estado_factura,
      f.tipo_cambio
    FROM facturas f
    LEFT JOIN public.embarques e ON e.id = f.embarque_id
      AND e.organization_id = f.organization_id AND e.deleted_at IS NULL
    LEFT JOIN LATERAL (
      SELECT SUM(pf.monto_aplicado_factura) AS pagado
      FROM pagos_factura pf
      WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
        AND NOT public.pago_rep_anulado(pf.estado_rep)
    ) pg ON true
    LEFT JOIN LATERAL (
      SELECT public._nc_aplicadas_moneda_factura(f.id) AS notas
    ) nc ON true
    WHERE f.deleted_at IS NULL
      AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
        OR (f.estado = 'Pagada' AND COALESCE(pg.pagado, 0) > 0
          AND ROUND(f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0), 2) > 0))
      -- CXC-01. Mismo alcance fiscal que cxc_aging_clientes.
      AND COALESCE(f.cancellation_status, 'none') NOT IN ('pending','verifying','accepted')
      AND f.sustituida_por IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.refacturaciones r
        WHERE r.factura_original_id = f.id AND r.estado = 'completado'
      )
      AND f.organization_id = v_org
      AND (p_cliente_id IS NULL OR f.cliente_id = p_cliente_id)
      AND (p_moneda IS NULL OR f.moneda::text = p_moneda)
      AND (
        p_search IS NULL OR p_search = ''
        OR f.numero ILIKE '%' || p_search || '%'
        OR f.cliente_nombre ILIKE '%' || p_search || '%'
      )
  ), clasificada AS (
    SELECT c.*,
      CASE
        WHEN ROUND(c.saldo, 2) <= 0 THEN 'Sin saldo'
        WHEN c.dias_vencido > 0 THEN 'Vencida'
        WHEN c.dias_vencido BETWEEN -7 AND 0 THEN 'Por vencer'
        ELSE 'Vigente'
      END AS estatus
    FROM cartera c
  )
  SELECT
    cl.id, cl.numero, cl.cliente_id, cl.cliente_nombre, cl.expediente,
    cl.moneda, cl.total, cl.pagado, cl.notas, cl.saldo,
    cl.fecha_emision, cl.fecha_vencimiento, cl.dias_vencido,
    cl.estatus, cl.estado_factura, cl.tipo_cambio
  FROM clasificada cl
  WHERE p_estatus IS NULL OR p_estatus = '' OR p_estatus = 'todos'
     OR cl.estatus = p_estatus
  ORDER BY cl.fecha_vencimiento ASC
  LIMIT v_limit;
END;
$function$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cobranza_agregados(p_cliente_id uuid DEFAULT NULL::uuid, p_moneda text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  WITH cartera AS (
    SELECT
      f.moneda::text AS moneda,
      GREATEST(0, f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0)) AS saldo,
      (public.fecha_negocio_mx() - COALESCE(f.fecha_vencimiento, f.fecha_emision)) AS dias_vencido
    FROM facturas f
    LEFT JOIN LATERAL (
      SELECT SUM(pf.monto_aplicado_factura) AS pagado
      FROM pagos_factura pf
      WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
        AND NOT public.pago_rep_anulado(pf.estado_rep)
    ) pg ON true
    LEFT JOIN LATERAL (
      SELECT public._nc_aplicadas_moneda_factura(f.id) AS notas
    ) nc ON true
    WHERE f.deleted_at IS NULL
      AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
        OR (f.estado = 'Pagada' AND COALESCE(pg.pagado, 0) > 0
          AND ROUND(f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0), 2) > 0))
      -- CXC-01. Mismo alcance fiscal que cxc_aging_clientes.
      AND COALESCE(f.cancellation_status, 'none') NOT IN ('pending','verifying','accepted')
      AND f.sustituida_por IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.refacturaciones r
        WHERE r.factura_original_id = f.id AND r.estado = 'completado'
      )
      AND f.organization_id = public.org_scope()
      AND (p_cliente_id IS NULL OR f.cliente_id = p_cliente_id)
      AND (p_moneda IS NULL OR f.moneda::text = p_moneda)
  )
  SELECT jsonb_build_object(
    'total_mxn',          COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'MXN' AND ROUND(saldo, 2) > 0), 0),
    'total_usd',          COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'USD' AND ROUND(saldo, 2) > 0), 0),
    'total_eur',          COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'EUR' AND ROUND(saldo, 2) > 0), 0),
    'vencido_mxn',        COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'MXN' AND ROUND(saldo, 2) > 0 AND dias_vencido > 0), 0),
    'vencido_usd',        COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'USD' AND ROUND(saldo, 2) > 0 AND dias_vencido > 0), 0),
    'vencido_eur',        COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'EUR' AND ROUND(saldo, 2) > 0 AND dias_vencido > 0), 0),
    'por_vencer_7d_mxn',  COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'MXN' AND ROUND(saldo, 2) > 0 AND dias_vencido BETWEEN -7 AND 0), 0),
    'por_vencer_7d_usd',  COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'USD' AND ROUND(saldo, 2) > 0 AND dias_vencido BETWEEN -7 AND 0), 0),
    'facturas_vencidas',  COUNT(*) FILTER (WHERE ROUND(saldo, 2) > 0 AND dias_vencido > 0),
    'facturas_con_saldo', COUNT(*) FILTER (WHERE ROUND(saldo, 2) > 0)
  ) INTO v_result
  FROM cartera;
  RETURN v_result;
END;
$function$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cobranza_conteo_vencidas(p_organization_id uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COUNT(*)
  FROM public.facturas f
  LEFT JOIN LATERAL (
    SELECT SUM(pf.monto_aplicado_factura) AS pagado
    FROM public.pagos_factura pf
    WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
      AND NOT public.pago_rep_anulado(pf.estado_rep)
  ) pg ON true
  WHERE f.organization_id = public.org_scope()
    AND f.organization_id = p_organization_id
    AND f.deleted_at IS NULL
    AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
      OR (f.estado='Pagada' AND COALESCE(pg.pagado,0)>0))
    AND COALESCE(f.cancellation_status, 'none') NOT IN ('pending','verifying','accepted')
    AND f.sustituida_por IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.refacturaciones r
      WHERE r.factura_original_id = f.id AND r.estado = 'completado'
    )
    AND COALESCE(f.fecha_vencimiento, f.fecha_emision) < public.fecha_negocio_mx()
    AND ROUND(f.total - COALESCE(pg.pagado, 0)
      - COALESCE(public._nc_aplicadas_moneda_factura(f.id), 0),2) > 0;
$function$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.venta_embarque_mxn_neta(p_embarque_id uuid, p_tc_usd numeric, p_tc_eur numeric)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT GREATEST(
    COALESCE((
      SELECT SUM(public.convertir_a_mxn(cv.total, cv.moneda::text,
                                        NULLIF(p_tc_usd,0), NULLIF(p_tc_eur,0)))
      FROM public.conceptos_venta cv
      WHERE cv.embarque_id = p_embarque_id AND cv.deleted_at IS NULL), 0)
    - COALESCE((
      -- CXC-06. Sin notas aplicadas no existe importe por convertir.
      SELECT SUM(CASE WHEN nc.importe <> 0 THEN public.convertir_a_mxn(
               nc.importe, f.moneda::text, NULLIF(p_tc_usd,0), NULLIF(p_tc_eur,0))
               ELSE 0 END)
      FROM public.facturas f
      CROSS JOIN LATERAL (
        SELECT public.nc_aplicadas_en_moneda_factura(f.id) AS importe
      ) nc
      WHERE f.embarque_id = p_embarque_id AND f.deleted_at IS NULL
        AND f.estado NOT IN ('Cancelada','Sustituida','Borrador')), 0)
  , 0)::numeric;
$function$;

-- La emisión, el vencimiento y la consulta de paridad del borrador comparten
-- la fecha de negocio aunque la sesión ya esté en el día siguiente.
DO $fecha_refacturacion$
DECLARE
  origen text := pg_get_functiondef('public.duplicar_factura_para_refacturacion(uuid)'::regprocedure);
BEGIN
  IF cardinality(string_to_array(origen, 'CURRENT_DATE')) <> 4
    OR position('tc_dof_vigente(CURRENT_DATE)' IN origen) = 0
    OR position('CURRENT_DATE + COALESCE(v_cli.dias_credito' IN origen) = 0 THEN
    RAISE EXCEPTION 'Definición inesperada de duplicar_factura_para_refacturacion';
  END IF;
  EXECUTE replace(origen, 'CURRENT_DATE', 'public.fecha_negocio_mx()');
END;
$fecha_refacturacion$;
