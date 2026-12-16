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

REVOKE ALL ON FUNCTION public.reasignar_pago_factura(uuid, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reasignar_pago_factura(uuid, uuid, uuid, text, text) TO authenticated, service_role;

-- 7) Cierre del caso: exige consistencia final.
