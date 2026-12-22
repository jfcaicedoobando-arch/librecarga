CREATE OR REPLACE FUNCTION public.duplicar_factura_para_sustitucion(p_factura_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_old public.facturas%ROWTYPE;
  v_sust_estado text;
  v_new_id uuid := gen_random_uuid();
  v_new_numero text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_old FROM public.facturas
  WHERE id = p_factura_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'factura_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_old.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_old.organization_id)
     OR NOT public.has_any_role_in_org_exact(
       v_caller,
       ARRAY['admin_org','admin','super_admin','contador','auxiliar_contable','tesorero']::public.app_role[],
       v_old.organization_id
     ) THEN
    RAISE EXCEPTION 'forbidden: requiere rol admin, contador o tesorero' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(btrim(v_old.uuid_fiscal), '') IS NULL THEN
    RAISE EXCEPTION 'factura_sin_uuid: sólo se puede sustituir un CFDI timbrado' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.sustituida_por IS NOT NULL THEN
    SELECT estado::text INTO v_sust_estado
      FROM public.facturas
     WHERE id = v_old.sustituida_por
       AND deleted_at IS NULL;
    IF v_sust_estado IS NOT NULL AND v_sust_estado NOT IN ('Cancelada','Sustituida') THEN
      RAISE EXCEPTION 'factura_ya_sustituida' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF v_old.estado = 'Cancelada' THEN
    RAISE EXCEPTION 'factura_ya_cancelada' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.estado IN ('Sustituida','Borrador','Por timbrar')
     OR v_old.cancellation_status IN ('pending','verifying','accepted') THEN
    RAISE EXCEPTION 'factura_no_sustituible' USING ERRCODE = 'P0001';
  END IF;
  -- El bloqueo de la factura serializa este guard con el alta de cobros.
  -- Aun con el REP cancelado, reasignar el cobro es una operación explícita.
  IF v_old.estado IN ('Pagada','Parcialmente pagada') OR EXISTS (
    SELECT 1 FROM public.pagos_factura p WHERE p.factura_id = v_old.id AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'LC_FAC_SUSTITUCION_CON_PAGOS: revisa los cobros antes de sustituir o usa la refacturación para reasignarlos'
      USING ERRCODE = '23514';
  END IF;
  IF v_old.proforma_id IS NOT NULL THEN
    -- La factura original conserva la conversión única por proforma y moneda.
    PERFORM 1 FROM public.proformas p
     WHERE p.id = v_old.proforma_id AND p.organization_id = v_old.organization_id
       AND p.cliente_id = v_old.cliente_id AND p.deleted_at IS NULL
       AND p.estado_proforma = 'facturada' AND p.estado_cliente = 'aceptada'
       AND v_old.id IN (p.factura_id, p.factura_secundaria_id)
       AND p.evaluacion_fiscal IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_SUSTITUCION_PROFORMA_NO_VIGENTE' USING ERRCODE = '23514';
    END IF;
  END IF;
  v_new_numero := v_old.numero || '-R';
  WHILE EXISTS (SELECT 1 FROM public.facturas WHERE organization_id = v_old.organization_id AND numero = v_new_numero) LOOP
    v_new_numero := v_new_numero || '1';
  END LOOP;
  INSERT INTO public.facturas (
    id, organization_id, cliente_id, cliente_nombre, expediente,
    cotizacion_id, embarque_id, proforma_id,
    numero, serie, serie_id,
    fecha_emision, fecha_vencimiento, dias_credito,
    moneda, tipo_cambio, subtotal, iva, ret_isr, ret_iva, total,
    metodo_pago, forma_pago, uso_cfdi, rfc_cliente,
    notas, referencia_bl,
    snapshot_emision,
    estado, origen,
    sustituye_a
  ) VALUES (
    v_new_id, v_old.organization_id, v_old.cliente_id, v_old.cliente_nombre, v_old.expediente,
    v_old.cotizacion_id, v_old.embarque_id, NULL,
    v_new_numero, v_old.serie, v_old.serie_id,
    CURRENT_DATE, CURRENT_DATE + COALESCE(v_old.dias_credito, 0), v_old.dias_credito,
    v_old.moneda, v_old.tipo_cambio, v_old.subtotal, v_old.iva, v_old.ret_isr, v_old.ret_iva, v_old.total,
    v_old.metodo_pago, v_old.forma_pago, v_old.uso_cfdi, v_old.rfc_cliente,
    COALESCE(v_old.notas, '') || E'\n[Sustituye a ' || v_old.numero || ']',
    v_old.referencia_bl,
    NULL,
    'Borrador', v_old.origen,
    v_old.id
  );
  UPDATE public.facturas SET sustituida_por = v_new_id WHERE id = v_old.id;
  PERFORM public._copiar_conceptos_factura_reemplazo(v_new_id,v_old.id,NULL);
  IF v_old.proforma_id IS NOT NULL THEN
    -- Las conversiones antiguas podían tener sólo el vínculo de cabecera.
    UPDATE public.conceptos_factura SET proforma_id_origen = v_old.proforma_id
     WHERE factura_id = v_new_id AND organization_id = v_old.organization_id
       AND proforma_id_origen IS NULL AND deleted_at IS NULL;
  END IF;
  INSERT INTO public.factura_embarques (factura_id, embarque_id, organization_id, activa)
  SELECT v_new_id, embarque_id, organization_id, true
  FROM public.factura_embarques
  WHERE factura_id = v_old.id AND organization_id = v_old.organization_id AND activa
  ON CONFLICT DO NOTHING;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  ) VALUES (
    v_old.organization_id,
    v_caller,
    COALESCE((SELECT email FROM auth.users WHERE id = v_caller), ''),
    'factura_duplicada_para_sustitucion',
    'facturacion',
    v_new_id,
    COALESCE(v_new_numero, ''),
    jsonb_build_object('factura_original_id', v_old.id, 'factura_original_uuid', v_old.uuid_fiscal, 'numero_nuevo', v_new_numero)
  );
  RETURN v_new_id;
END;
$$;
