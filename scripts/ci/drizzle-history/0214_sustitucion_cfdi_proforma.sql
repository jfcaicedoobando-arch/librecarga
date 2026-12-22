-- Mantener una sola conversión por proforma y moneda. El reemplazo conserva
-- el origen en conceptos y sólo recibe el vínculo al cerrarse la sustitución.
-- CREATE OR REPLACE preserva propietarios y permisos de las tres RPC.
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.eliminar_factura_borrador(p_factura_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_factura                public.facturas;
  v_caller_org             uuid;
  v_candidatas             uuid[] := ARRAY[]::uuid[];
  v_revertidas             uuid[] := ARRAY[]::uuid[];
  v_conservadas            uuid[] := ARRAY[]::uuid[];
  v_pid                    uuid;
  v_tiene_hermano_vivo     boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida' USING ERRCODE = '42501';
  END IF;
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'factura_id es obligatorio';
  END IF;
  SELECT * INTO v_factura FROM public.facturas WHERE id = p_factura_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Factura no encontrada';
  END IF;
  IF v_factura.estado <> 'Borrador'::estado_factura THEN
    RAISE EXCEPTION 'Sólo se pueden eliminar facturas en estado Borrador (estado actual: %)', v_factura.estado;
  END IF;
  IF v_factura.facturapi_id IS NOT NULL OR v_factura.uuid_fiscal IS NOT NULL THEN
    RAISE EXCEPTION 'La factura ya fue timbrada y no puede eliminarse';
  END IF;
  v_caller_org := public.current_user_org_id();
  IF NOT (public.has_role(auth.uid(), 'admin_org'::app_role)
          OR public.has_role(auth.uid(), 'contador'::app_role)
          OR public.has_role(auth.uid(), 'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'No tienes permiso para eliminar borradores de factura';
  END IF;
  IF NOT public.has_role(auth.uid(), 'super_admin'::app_role)
     AND v_factura.organization_id IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'No puedes eliminar borradores de otra organización';
  END IF;
  PERFORM public._assert_writer(v_factura.organization_id);
  IF v_factura.deleted_at IS NOT NULL THEN
    RETURN;
  END IF;
  IF v_factura.facturapi_pendiente_id IS NOT NULL
     OR v_factura.snapshot_emision IS NOT NULL THEN
    RAISE EXCEPTION 'La factura tiene una emisión pendiente o registrada y no puede eliminarse';
  END IF;
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_candidatas
  FROM public.proformas
  WHERE factura_id = p_factura_id OR factura_secundaria_id = p_factura_id;
  IF v_factura.proforma_id IS NOT NULL THEN
    v_candidatas := array(SELECT DISTINCT unnest(v_candidatas || ARRAY[v_factura.proforma_id]));
  END IF;
  v_candidatas := array(
    SELECT DISTINCT x
    FROM unnest(
      v_candidatas || COALESCE(
        (
          SELECT array_agg(DISTINCT cf.proforma_id_origen)
          FROM public.conceptos_factura cf
          WHERE cf.factura_id = p_factura_id
            AND cf.proforma_id_origen IS NOT NULL
            AND cf.deleted_at IS NULL
        ),
        ARRAY[]::uuid[]
      )
    ) AS t(x)
    WHERE x IS NOT NULL
  );
  PERFORM id FROM public.proformas
   WHERE id = ANY(v_candidatas)
   ORDER BY id FOR UPDATE;
  IF array_length(v_candidatas, 1) IS NOT NULL THEN
    FOREACH v_pid IN ARRAY v_candidatas LOOP
      SELECT EXISTS (
        SELECT 1
        FROM public.facturas f
        WHERE f.id <> p_factura_id
          AND f.deleted_at IS NULL
          AND f.estado NOT IN ('Cancelada'::estado_factura, 'Sustituida'::estado_factura)
          AND (
            f.proforma_id = v_pid
            OR EXISTS (
              SELECT 1 FROM public.proformas p
              WHERE p.id = v_pid AND f.id IN (p.factura_id, p.factura_secundaria_id)
            )
            OR EXISTS (
              SELECT 1
              FROM public.conceptos_factura cf
              WHERE cf.factura_id = f.id
                AND cf.proforma_id_origen = v_pid
                AND cf.deleted_at IS NULL
            )
          )
      ) INTO v_tiene_hermano_vivo;
      IF v_tiene_hermano_vivo THEN
        v_conservadas := v_conservadas || v_pid;
      ELSE
        v_revertidas := v_revertidas || v_pid;
      END IF;
    END LOOP;
  END IF;
  IF array_length(v_revertidas, 1) IS NOT NULL THEN
    UPDATE public.proformas
       SET factura_id            = NULL,
           factura_secundaria_id = NULL,
           estado_proforma       = 'pendiente',
           fecha_facturacion     = NULL,
           updated_at            = now()
     WHERE id = ANY(v_revertidas);
  END IF;
  UPDATE public.proformas
     SET factura_id = CASE WHEN factura_id = p_factura_id THEN NULL ELSE factura_id END,
         factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN NULL ELSE factura_secundaria_id END,
         updated_at = now()
   WHERE id = ANY(v_conservadas)
     AND (factura_id = p_factura_id OR factura_secundaria_id = p_factura_id);
  UPDATE public.conceptos_factura
     SET deleted_at = now(), deleted_by = auth.uid()
   WHERE factura_id = p_factura_id AND deleted_at IS NULL;
  UPDATE public.facturas
     SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
   WHERE id = p_factura_id;
  IF v_factura.sustituye_a IS NOT NULL THEN
    UPDATE public.factura_embarques SET activa = false
     WHERE factura_id = p_factura_id AND organization_id = v_factura.organization_id AND activa;
    UPDATE public.facturas
       SET sustituida_por = NULL
     WHERE id = v_factura.sustituye_a
       AND sustituida_por = p_factura_id;
  END IF;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  )
  VALUES (
    v_factura.organization_id, auth.uid(),
    (SELECT email FROM auth.users WHERE id = auth.uid()),
    'factura.borrador_eliminado', 'facturacion', p_factura_id, v_factura.numero,
    jsonb_build_object(
      'proformas_revertidas', v_revertidas,
      'proformas_conservadas_por_sibling', v_conservadas,
      'origen', v_factura.origen,
      'baja_logica', true,
      'total_antes_de_baja', v_factura.total
    )
  );
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.cerrar_cancelacion_factura_facturapi(
  p_factura_id uuid,
  p_sustituida_por_factura_id uuid DEFAULT NULL,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_estado_actual public.estado_factura;
  v_cancellation_status_actual text;
  v_sustituida_por uuid;
  v_estado_final public.estado_factura;
  v_now timestamptz := now();
  v_ya_cerrada boolean;
BEGIN
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_REQUERIDA: falta el identificador de la factura' USING ERRCODE = '22023';
  END IF;

  SELECT organization_id, estado, cancellation_status, sustituida_por
    INTO v_org, v_estado_actual, v_cancellation_status_actual, v_sustituida_por
    FROM public.facturas
   WHERE id = p_factura_id
   FOR UPDATE;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_EXISTE: la factura no existe' USING ERRCODE = 'P0002';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'LC_NO_AUTORIZADO: sesión requerida' USING ERRCODE = '42501';
    END IF;
    IF public.is_org_member(v_org) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización' USING ERRCODE = '42501';
    END IF;
    IF public.has_role(v_uid, 'super_admin'::public.app_role) IS NOT TRUE
       AND public.has_any_role_in_org(v_uid, ARRAY['admin','admin_org','contador']::public.app_role[], v_org) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ROL_INSUFICIENTE: necesitas un rol fiscal para cerrar la cancelación' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_ya_cerrada := v_estado_actual IN ('Cancelada'::public.estado_factura, 'Sustituida'::public.estado_factura)
    AND v_cancellation_status_actual = 'accepted';

  IF v_ya_cerrada AND p_sustituida_por_factura_id IS NOT NULL
     AND p_sustituida_por_factura_id IS DISTINCT FROM v_sustituida_por THEN
    RAISE EXCEPTION 'LC_SUSTITUCION_CIERRE_INCOMPATIBLE' USING ERRCODE = '23514';
  END IF;
  IF NOT v_ya_cerrada AND COALESCE(p_sustituida_por_factura_id, v_sustituida_por) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.proformas p WHERE p.organization_id = v_org
       AND p_factura_id IN (p.factura_id, p.factura_secundaria_id) AND p.deleted_at IS NULL) THEN
    -- El borrador no sustituye el vínculo. Sólo lo hereda el CFDI relacionado y timbrado.
    PERFORM 1 FROM public.facturas original JOIN public.facturas nueva ON nueva.id = original.sustituida_por
     WHERE original.id = p_factura_id AND original.deleted_at IS NULL
       AND nueva.id = COALESCE(p_sustituida_por_factura_id, v_sustituida_por)
       AND nueva.sustituye_a = original.id AND nueva.organization_id = v_org
       AND nueva.cliente_id = original.cliente_id AND nueva.moneda = original.moneda
       AND nueva.deleted_at IS NULL AND nueva.estado IN ('Emitida','Pagada','Parcialmente pagada','Vencida')
       AND NULLIF(btrim(nueva.uuid_fiscal), '') IS NOT NULL
       AND upper(nueva.uuid_fiscal) <> upper(original.uuid_fiscal)
     FOR UPDATE OF nueva;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_SUSTITUCION_CFDI_NO_VIGENTE' USING ERRCODE = '23514';
    END IF;
    UPDATE public.proformas
       SET factura_id = CASE WHEN factura_id = p_factura_id THEN v_sustituida_por ELSE factura_id END,
           factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN v_sustituida_por ELSE factura_secundaria_id END
     WHERE organization_id = v_org AND deleted_at IS NULL AND estado_proforma = 'facturada'
       AND p_factura_id IN (factura_id, factura_secundaria_id);
  END IF;
  v_sustituida_por := COALESCE(p_sustituida_por_factura_id, v_sustituida_por);
  v_estado_final := CASE WHEN v_sustituida_por IS NOT NULL
    THEN 'Sustituida'::public.estado_factura
    ELSE 'Cancelada'::public.estado_factura END;

  UPDATE public.facturas
     SET estado = v_estado_final,
         cancellation_status = 'accepted',
         cancelacion_motivo = COALESCE(p_motivo, cancelacion_motivo),
         cancelado_en = COALESCE(cancelado_en, v_now),
         cancelacion_solicitada_en = COALESCE(cancelacion_solicitada_en, v_now),
         sustituida_por = v_sustituida_por
   WHERE id = p_factura_id;

  UPDATE public.factura_embarques
     SET activa = false
   WHERE factura_id = p_factura_id AND activa = true;

  -- Compatibilidad legacy: sólo para cancelación pura (NO sustitución), igual
  -- que el camino síncrono anterior (revertirProformasCancelacion).
  IF v_estado_final = 'Cancelada'::public.estado_factura THEN
    UPDATE public.proformas
       SET factura_id = CASE WHEN factura_id = p_factura_id THEN NULL ELSE factura_id END,
           factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN NULL ELSE factura_secundaria_id END
     WHERE factura_id = p_factura_id OR factura_secundaria_id = p_factura_id;
  END IF;

  -- Libera/revierte la proforma si ya no quedan facturas vivas apuntando a ella.
  PERFORM public.revertir_proforma_al_cancelar_sustitucion(p_factura_id);

  RETURN jsonb_build_object(
    'factura_id', p_factura_id,
    'estado', v_estado_final::text,
    'sustituida_por_factura_id', v_sustituida_por,
    'ya_cerrada', v_ya_cerrada
  );
END;
$$;
