-- Espejo R4: borrador explícito y snapshot comercial, sin backfill histórico.
CREATE OR REPLACE FUNCTION public.actualizar_embarque_completo(p_embarque_id uuid, p_embarque jsonb, p_conceptos_venta jsonb DEFAULT '[]'::jsonb, p_conceptos_costo jsonb DEFAULT '[]'::jsonb, p_request_id uuid DEFAULT NULL::uuid, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org_id uuid;
  v_resp jsonb;
  cv jsonb;
  cc jsonb;
  v_incoming_venta_ids uuid[];
  v_incoming_costo_ids uuid[];
  v_new_id uuid;
  v_current_updated_at timestamptz;
  v_embarque_actual public.embarques;
  v_cliente_nuevo uuid;
  v_plan_fiscal jsonb;
  v_confirmacion_fiscal jsonb := p_embarque->'revision_fiscal';
  v_revision_id uuid;
  v_lineas_guardadas jsonb;
  v_lineas_confirmadas jsonb;
  v_importes_antes jsonb;
  v_importes_despues jsonb;
  v_tc_usd numeric;
  v_tc_eur numeric;
BEGIN
  SELECT * INTO v_embarque_actual
    FROM embarques
   WHERE id = p_embarque_id
   FOR UPDATE;
  v_org_id := v_embarque_actual.organization_id;
  v_current_updated_at := v_embarque_actual.updated_at;
  v_cliente_nuevo := COALESCE(NULLIF(p_embarque->>'cliente_id','')::uuid, v_embarque_actual.cliente_id);
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'Embarque no encontrado'; END IF;
  PERFORM public._assert_writer(v_org_id);
  v_resp := public.idempotency_claim(p_request_id, 'actualizar_embarque_completo');
  IF v_resp IS NOT NULL THEN
    IF v_resp->>'embarque_id' IS DISTINCT FROM p_embarque_id::text THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    RETURN v_resp;
  END IF;
  IF p_expected_updated_at IS NOT NULL
     AND v_current_updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'LC_CONFLICTO_CONCURRENCIA: otro usuario modificó este embarque. Recarga y vuelve a intentar.'
      USING ERRCODE = '40001',
            HINT = json_build_object(
              'server_updated_at', v_current_updated_at,
              'client_expected_updated_at', p_expected_updated_at
            )::text;
  END IF;
  PERFORM public._assert_relaciones_embarque(
    v_org_id,
    v_cliente_nuevo,
    NULLIF(p_embarque->>'cotizacion_id','')::uuid,
    p_conceptos_costo
  );
  IF v_embarque_actual.estado NOT IN ('Borrador', 'Cotización') THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(lado, moneda, monto) ORDER BY lado, moneda, monto), '[]'::jsonb)
      INTO v_importes_antes
      FROM (
        SELECT 'venta' AS lado, moneda, total AS monto FROM public.conceptos_venta
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
        UNION ALL
        SELECT 'costo', moneda, monto FROM public.conceptos_costo
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
      ) importes;
  END IF;
  v_plan_fiscal := public._isr_plan_revision_embarque(p_embarque_id, v_cliente_nuevo, p_conceptos_venta);
  IF v_plan_fiscal IS NOT NULL OR v_confirmacion_fiscal IS NOT NULL THEN
    IF v_org_id IS DISTINCT FROM public.org_scope() OR NOT public.has_any_role_in_org_exact(auth.uid(),
      ARRAY['admin','admin_org','contador']::public.app_role[], v_org_id) THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_SIN_PERMISO' USING ERRCODE = '42501';
    END IF;
    IF v_plan_fiscal IS NULL OR v_embarque_actual.deleted_at IS NOT NULL OR p_expected_updated_at IS NULL
      OR v_confirmacion_fiscal->>'huella' IS DISTINCT FROM v_plan_fiscal->>'huella'
      OR length(btrim(COALESCE(v_confirmacion_fiscal->>'motivo', ''))) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.embarque_revisiones_fiscales (organization_id, embarque_id, actor_id, transaccion,
      motivo, snapshot_anterior, snapshot_nuevo, conceptos_anteriores)
    VALUES (v_org_id, p_embarque_id, auth.uid(), txid_current(), btrim(v_confirmacion_fiscal->>'motivo'),
      v_plan_fiscal->'antes', v_plan_fiscal->'despues', v_plan_fiscal->'conceptos_anteriores')
    RETURNING id INTO v_revision_id;
  END IF;
  IF NULLIF(p_embarque->>'tarifa_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    WHERE t.id = (p_embarque->>'tarifa_id')::uuid AND t.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_TARIFA_INVALIDA: la tarifa no pertenece a tu organización'
      USING ERRCODE = 'P0001';
  END IF;
  UPDATE embarques SET
    cliente_id = COALESCE((p_embarque->>'cliente_id')::uuid, cliente_id),
    cliente_nombre = COALESCE(p_embarque->>'cliente_nombre', cliente_nombre),
    modo = COALESCE((p_embarque->>'modo')::modo_transporte, modo),
    tipo = COALESCE((p_embarque->>'tipo')::tipo_operacion, tipo),
    incoterm = COALESCE((p_embarque->>'incoterm')::incoterm, incoterm),
    bl_master = CASE WHEN p_embarque ? 'bl_master' THEN p_embarque->>'bl_master' ELSE bl_master END,
    bl_house = CASE WHEN p_embarque ? 'bl_house' THEN p_embarque->>'bl_house' ELSE bl_house END,
    agente_aduanal_id = CASE WHEN p_embarque ? 'agente_aduanal_id' THEN NULLIF(p_embarque->>'agente_aduanal_id','')::uuid ELSE agente_aduanal_id END,
    buque = CASE WHEN p_embarque ? 'buque' THEN NULLIF(btrim(p_embarque->>'buque'),'') ELSE buque END,
    viaje = CASE WHEN p_embarque ? 'viaje' THEN NULLIF(btrim(p_embarque->>'viaje'),'') ELSE viaje END,
    naviera = CASE WHEN p_embarque ? 'naviera' THEN p_embarque->>'naviera' ELSE naviera END,
    naviera_id = CASE WHEN p_embarque ? 'naviera_id' THEN NULLIF(p_embarque->>'naviera_id','')::uuid ELSE naviera_id END,
    puerto_origen = CASE WHEN p_embarque ? 'puerto_origen' THEN p_embarque->>'puerto_origen' ELSE puerto_origen END,
    puerto_destino = CASE WHEN p_embarque ? 'puerto_destino' THEN p_embarque->>'puerto_destino' ELSE puerto_destino END,
    aeropuerto_origen = CASE WHEN p_embarque ? 'aeropuerto_origen' THEN p_embarque->>'aeropuerto_origen' ELSE aeropuerto_origen END,
    aeropuerto_destino = CASE WHEN p_embarque ? 'aeropuerto_destino' THEN p_embarque->>'aeropuerto_destino' ELSE aeropuerto_destino END,
    ciudad_origen = CASE WHEN p_embarque ? 'ciudad_origen' THEN p_embarque->>'ciudad_origen' ELSE ciudad_origen END,
    ciudad_destino = CASE WHEN p_embarque ? 'ciudad_destino' THEN p_embarque->>'ciudad_destino' ELSE ciudad_destino END,
    aerolinea = CASE WHEN p_embarque ? 'aerolinea' THEN p_embarque->>'aerolinea' ELSE aerolinea END,
    transportista = CASE WHEN p_embarque ? 'transportista' THEN p_embarque->>'transportista' ELSE transportista END,
    agente = CASE WHEN p_embarque ? 'agente' THEN p_embarque->>'agente' ELSE agente END,
    agente_id = CASE WHEN p_embarque ? 'agente_id' THEN NULLIF(p_embarque->>'agente_id','')::uuid ELSE agente_id END,
    shipper = COALESCE(p_embarque->>'shipper', shipper),
    consignatario = COALESCE(p_embarque->>'consignatario', consignatario),
    descripcion_mercancia = COALESCE(p_embarque->>'descripcion_mercancia', descripcion_mercancia),
    tipo_carga = COALESCE(p_embarque->>'tipo_carga', tipo_carga),
    tipo_servicio = CASE WHEN p_embarque ? 'tipo_servicio' THEN (p_embarque->>'tipo_servicio')::tipo_servicio_maritimo ELSE tipo_servicio END,
    operador = COALESCE(p_embarque->>'operador', operador),
    contenedor = CASE WHEN p_embarque ? 'contenedor' THEN p_embarque->>'contenedor' ELSE contenedor END,
    tipo_contenedor = CASE WHEN p_embarque ? 'tipo_contenedor' THEN p_embarque->>'tipo_contenedor' ELSE tipo_contenedor END,
    peso_kg = COALESCE((p_embarque->>'peso_kg')::numeric, peso_kg),
    volumen_m3 = COALESCE((p_embarque->>'volumen_m3')::numeric, volumen_m3),
    piezas = COALESCE((p_embarque->>'piezas')::int, piezas),
    mawb = CASE WHEN p_embarque ? 'mawb' THEN p_embarque->>'mawb' ELSE mawb END,
    hawb = CASE WHEN p_embarque ? 'hawb' THEN p_embarque->>'hawb' ELSE hawb END,
    carta_porte = CASE WHEN p_embarque ? 'carta_porte' THEN p_embarque->>'carta_porte' ELSE carta_porte END,
    etd = CASE WHEN p_embarque ? 'etd' THEN (p_embarque->>'etd')::date ELSE etd END,
    eta = CASE WHEN p_embarque ? 'eta' THEN (p_embarque->>'eta')::date ELSE eta END,
    tipo_cambio_usd = COALESCE(NULLIF(NULLIF(p_embarque->>'tipo_cambio_usd','')::numeric, 0), tipo_cambio_usd),
    tipo_cambio_eur = COALESCE(NULLIF(NULLIF(p_embarque->>'tipo_cambio_eur','')::numeric, 0), tipo_cambio_eur),
    msds_archivo = CASE WHEN p_embarque ? 'msds_archivo' THEN p_embarque->>'msds_archivo' ELSE msds_archivo END,
    tarifa_id = CASE WHEN p_embarque ? 'tarifa_id' THEN NULLIF(p_embarque->>'tarifa_id', '')::uuid ELSE tarifa_id END,
    carta_garantia = CASE WHEN p_embarque ? 'carta_garantia' THEN COALESCE((p_embarque->>'carta_garantia')::boolean, false) ELSE carta_garantia END,
    dias_libres_destino = CASE WHEN p_embarque ? 'dias_libres_destino' THEN COALESCE((p_embarque->>'dias_libres_destino')::integer, 0) ELSE dias_libres_destino END,
    dias_almacenaje = CASE WHEN p_embarque ? 'dias_almacenaje' THEN COALESCE((p_embarque->>'dias_almacenaje')::integer, 0) ELSE dias_almacenaje END,
    seguro = CASE WHEN p_embarque ? 'seguro' THEN COALESCE((p_embarque->>'seguro')::boolean, false) ELSE seguro END,
    valor_seguro_usd = CASE WHEN p_embarque ? 'valor_seguro_usd' THEN NULLIF(p_embarque->>'valor_seguro_usd', '')::numeric ELSE valor_seguro_usd END,
    notas = CASE WHEN p_embarque ? 'notas' THEN NULLIF(p_embarque->>'notas', '') ELSE notas END,
    updated_at = now()
  WHERE id = p_embarque_id;
  v_incoming_venta_ids := ARRAY(
    SELECT (elem->>'id')::uuid
      FROM jsonb_array_elements(p_conceptos_venta) elem
     WHERE elem ? 'id' AND elem->>'id' IS NOT NULL AND elem->>'id' <> ''
  );
  FOR cv IN SELECT * FROM jsonb_array_elements(p_conceptos_venta) LOOP
    IF COALESCE((cv->>'tasa_ret_iva')::numeric, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_ISR_RETENCION_NO_SOPORTADA' USING ERRCODE = '22023';
    END IF;
    IF cv ? 'id' AND cv->>'id' IS NOT NULL AND cv->>'id' <> '' THEN
      IF cv ? 'cotizacion_concepto_origen_id' AND EXISTS (
        SELECT 1 FROM public.conceptos_venta c
         WHERE c.id = (cv->>'id')::uuid AND c.embarque_id = p_embarque_id
           AND c.cotizacion_concepto_origen_id IS DISTINCT FROM cv->>'cotizacion_concepto_origen_id'
      ) THEN
        RAISE EXCEPTION 'LC_ISR_LINAJE_INVALIDO' USING ERRCODE = '23514';
      END IF;
      -- El trigger conserva el vínculo y calcula el ISR con los datos vigentes.
      UPDATE conceptos_venta SET
        descripcion = COALESCE(cv->>'descripcion', descripcion),
        cantidad = COALESCE((cv->>'cantidad')::numeric, cantidad),
        precio_unitario = COALESCE((cv->>'precio_unitario')::numeric, precio_unitario),
        moneda = COALESCE((cv->>'moneda')::moneda, moneda),
        total = COALESCE((cv->>'total')::numeric, total),
        aplica_iva = COALESCE((cv->>'aplica_iva')::boolean, aplica_iva),
        -- C22 (v13.823.380): una línea exenta jamás conserva tasa > 0, ni
        -- cuando el payload omite la tasa ni cuando arrastra una legacy (0.16).
        -- La columna es NOT NULL, así que la convención es 0, no NULL.
        -- C28 (v13.823.381): reactivar el IVA de una línea antes exenta dejaba
        -- tasa 0 (línea gravada sin IVA). Orden: tasa positiva enviada →
        -- tasa positiva previa → fallback canónico 0.16.
        tasa_iva_aplicada = CASE
          WHEN COALESCE((cv->>'aplica_iva')::boolean, aplica_iva) = false THEN 0
          ELSE COALESCE(
            NULLIF((cv->>'tasa_iva_aplicada')::numeric, 0),
            NULLIF(tasa_iva_aplicada, 0),
            0.16)
        END,
        tipo_iva = CASE
          WHEN cv ? 'tipo_iva' THEN NULLIF(cv->>'tipo_iva', '')
          ELSE tipo_iva
        END
      WHERE id = (cv->>'id')::uuid
        AND embarque_id = p_embarque_id
        AND deleted_at IS NULL
        AND estado_facturacion IN ('pendiente', 'en_proforma');
    ELSE
      INSERT INTO conceptos_venta (
        embarque_id, descripcion, cantidad, precio_unitario, moneda, total, contenedor_id,
        aplica_iva, tasa_iva_aplicada, tipo_iva, organization_id
      ) VALUES (
        p_embarque_id,
        cv->>'descripcion',
        COALESCE((cv->>'cantidad')::numeric, 1),
        COALESCE((cv->>'precio_unitario')::numeric, 0),
        COALESCE((cv->>'moneda')::moneda, 'MXN'::moneda),
        COALESCE((cv->>'total')::numeric, 0),
        NULLIF(cv->>'contenedor_id','')::uuid,
        COALESCE((cv->>'aplica_iva')::boolean, false),
        -- C22: alta coherente — exento => 0; gravado => tasa explícita o el
        -- fallback canónico vigente (0.16).
        CASE
          WHEN COALESCE((cv->>'aplica_iva')::boolean, false) = false THEN 0
          ELSE COALESCE(NULLIF((cv->>'tasa_iva_aplicada')::numeric, 0), 0.16)
        END,
        NULLIF(cv->>'tipo_iva', ''),
        v_org_id
      )
      RETURNING id INTO v_new_id;
      v_incoming_venta_ids := array_append(v_incoming_venta_ids, v_new_id);
    END IF;
  END LOOP;
  UPDATE conceptos_venta
     SET deleted_at = now()
   WHERE embarque_id = p_embarque_id
     AND deleted_at IS NULL
     AND estado_facturacion = 'pendiente'
     AND NOT (id = ANY(v_incoming_venta_ids));
  IF v_revision_id IS NOT NULL THEN
    -- Reconcile the approved fiscal inputs with the exact data saved by the normal writer.
    SELECT COALESCE(jsonb_agg(datos ORDER BY datos), '[]') INTO v_lineas_guardadas
    FROM (SELECT public._isr_base_revision_venta(to_jsonb(c)) ||
        jsonb_build_object('evaluacion_fiscal', c.evaluacion_fiscal) datos
      FROM public.conceptos_venta c WHERE c.embarque_id = p_embarque_id AND c.deleted_at IS NULL) guardadas;
    SELECT COALESCE(jsonb_agg(datos ORDER BY datos), '[]') INTO v_lineas_confirmadas
    FROM (SELECT public._isr_base_revision_venta(l) || jsonb_build_object('evaluacion_fiscal', l->'evaluacion_fiscal') datos
      FROM jsonb_array_elements(v_plan_fiscal->'conceptos_nuevos') l) confirmadas;
    IF v_lineas_guardadas IS DISTINCT FROM v_lineas_confirmadas THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    UPDATE public.embarque_revisiones_fiscales SET aplicada_at = clock_timestamp() WHERE id = v_revision_id;
  END IF;
  v_incoming_costo_ids := ARRAY(
    SELECT (elem->>'id')::uuid
      FROM jsonb_array_elements(p_conceptos_costo) elem
     WHERE elem ? 'id' AND elem->>'id' IS NOT NULL AND elem->>'id' <> ''
  );
  FOR cc IN SELECT * FROM jsonb_array_elements(p_conceptos_costo) LOOP
    IF cc ? 'id' AND cc->>'id' IS NOT NULL AND cc->>'id' <> '' THEN
      UPDATE conceptos_costo SET
        concepto = COALESCE(cc->>'concepto', concepto),
        proveedor_nombre = CASE
          WHEN cc ? 'proveedor_nombre' AND COALESCE(btrim(cc->>'proveedor_nombre'), '') <> ''
            THEN cc->>'proveedor_nombre'
          ELSE proveedor_nombre
        END,
        proveedor_id = CASE
          WHEN cc ? 'proveedor_id' AND cc->>'proveedor_id' IS NOT NULL AND cc->>'proveedor_id' <> ''
            THEN (cc->>'proveedor_id')::uuid
          ELSE proveedor_id
        END,
        moneda = COALESCE((cc->>'moneda')::moneda, moneda),
        monto = COALESCE((cc->>'monto')::numeric, monto)
      WHERE id = (cc->>'id')::uuid
        AND embarque_id = p_embarque_id
        AND COALESCE(estado_liquidacion, 'Pendiente') <> 'Pagado';
    ELSE
      INSERT INTO conceptos_costo (
        embarque_id, concepto, proveedor_id, proveedor_nombre, moneda, monto, contenedor_id, organization_id
      ) VALUES (
        p_embarque_id,
        cc->>'concepto',
        NULLIF(cc->>'proveedor_id','')::uuid,
        COALESCE(cc->>'proveedor_nombre',''),
        COALESCE((cc->>'moneda')::moneda, 'MXN'::moneda),
        COALESCE((cc->>'monto')::numeric, 0),
        NULLIF(cc->>'contenedor_id','')::uuid,
        v_org_id
      )
      RETURNING id INTO v_new_id;
      v_incoming_costo_ids := array_append(v_incoming_costo_ids, v_new_id);
    END IF;
  END LOOP;
  UPDATE conceptos_costo
     SET deleted_at = now()
   WHERE embarque_id = p_embarque_id
     AND deleted_at IS NULL
     AND COALESCE(estado_liquidacion, 'Pendiente') <> 'Pagado'
     AND NOT EXISTS (
       SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        WHERE pfc.concepto_costo_id = conceptos_costo.id
     )
     AND NOT (id = ANY(v_incoming_costo_ids));
  IF v_importes_antes IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(lado, moneda, monto) ORDER BY lado, moneda, monto), '[]'::jsonb)
      INTO v_importes_despues
      FROM (
        SELECT 'venta' AS lado, moneda, total AS monto FROM public.conceptos_venta
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
        UNION ALL
        SELECT 'costo', moneda, monto FROM public.conceptos_costo
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
      ) importes;
    SELECT tipo_cambio_usd, tipo_cambio_eur INTO v_tc_usd, v_tc_eur FROM public.embarques WHERE id = p_embarque_id;
    IF (v_importes_antes IS DISTINCT FROM v_importes_despues
        OR v_tc_usd IS DISTINCT FROM v_embarque_actual.tipo_cambio_usd
        OR v_tc_eur IS DISTINCT FROM v_embarque_actual.tipo_cambio_eur)
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_importes_despues) fila
         WHERE (fila->>1 <> 'USD' AND NOT (COALESCE(v_tc_usd, 0) > 0 AND v_tc_usd < 'Infinity'::numeric))
            OR (fila->>1 = 'EUR' AND NOT (COALESCE(v_tc_eur, 0) > 0 AND v_tc_eur < 'Infinity'::numeric))
       ) THEN
      RAISE EXCEPTION 'LC_MARGEN_TC_REQUERIDO: captura los tipos de cambio para calcular el margen.'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  v_resp := jsonb_build_object('ok', true, 'embarque_id', p_embarque_id);
  PERFORM public.idempotency_store(p_request_id, v_resp);
  RETURN v_resp;
END;
$$;
REVOKE ALL ON FUNCTION public.actualizar_embarque_completo(uuid, jsonb, jsonb, jsonb, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_embarque_completo(uuid, jsonb, jsonb, jsonb, uuid, timestamptz) TO authenticated, service_role;
