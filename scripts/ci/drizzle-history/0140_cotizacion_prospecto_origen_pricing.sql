CREATE OR REPLACE FUNCTION public.guard_cotizacion_origen_pricing() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- The canonical conversion links the new customer before updating the CRM
  -- opportunity. All components of the confirmed commercial origin stay fixed.
  IF TG_OP = 'UPDATE' AND current_user = 'postgres' AND OLD.pricing_solicitud_id IS NOT NULL
    AND OLD.es_prospecto IS TRUE AND NEW.es_prospecto IS FALSE
    AND OLD.cliente_id IS NULL AND NEW.cliente_id IS NOT NULL
    AND ROW(NEW.pricing_solicitud_id, NEW.oportunidad_id, NEW.tarifa_id, NEW.organization_id, NEW.moneda)
      IS NOT DISTINCT FROM ROW(OLD.pricing_solicitud_id, OLD.oportunidad_id, OLD.tarifa_id, OLD.organization_id, OLD.moneda)
    AND EXISTS (SELECT 1 FROM public.clientes c WHERE c.id = NEW.cliente_id
      AND c.organization_id = NEW.organization_id AND c.deleted_at IS NULL)
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.pricing_solicitud_id IS NOT NULL AND
    ROW(NEW.pricing_solicitud_id,NEW.oportunidad_id,NEW.cliente_id,NEW.tarifa_id,NEW.organization_id,NEW.es_prospecto,NEW.moneda)
      IS DISTINCT FROM
    ROW(OLD.pricing_solicitud_id,OLD.oportunidad_id,OLD.cliente_id,OLD.tarifa_id,OLD.organization_id,OLD.es_prospecto,OLD.moneda) THEN
    RAISE EXCEPTION 'LC_COT_PRICING_ORIGEN_CONFIRMADO' USING ERRCODE='22023';
  END IF;
  IF NEW.pricing_solicitud_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' OR OLD.pricing_solicitud_id IS NULL THEN
    -- No client-controlled GUC can bypass this guard. The reviewed RPC is owned
    -- by postgres, as other canonical RPCs; application roles cannot set lineage.
    IF current_user <> 'postgres' THEN
      RAISE EXCEPTION 'LC_COT_PRICING_SOLO_RPC' USING ERRCODE='42501';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.es_prospecto IS TRUE AND NEW.cliente_id IS NULL THEN
      PERFORM 1 FROM public.crm_solicitudes_pricing s
        JOIN public.crm_oportunidades o ON o.id = s.oportunidad_id AND o.organization_id = s.organization_id
        JOIN public.crm_etapas_pipeline e ON e.id = o.etapa_id AND e.organization_id = s.organization_id
          AND e.deleted_at IS NULL AND e.activa IS TRUE AND e.tipo = 'abierta'
        JOIN public.costeo_tarifas t ON t.id = NEW.tarifa_id AND t.organization_id = s.organization_id
        JOIN public.costeo_agentes a ON a.id = t.agente_id AND a.organization_id = s.organization_id AND a.activo IS TRUE
        WHERE s.id = NEW.pricing_solicitud_id AND s.oportunidad_id = NEW.oportunidad_id
          AND s.organization_id = NEW.organization_id AND NEW.organization_id = public.org_scope()
          AND s.estado = 'respondida' AND s.deleted_at IS NULL
          AND (s.recotizada_at IS NULL OR NEW.created_at >= s.recotizada_at)
          AND (s.solicitante_id = auth.uid() OR s.created_by = auth.uid() OR public._crm_es_pricing(NEW.organization_id))
          AND o.deleted_at IS NULL AND o.cliente_id IS NULL
          AND (s.tarifa_tarifario_id = t.id OR t.solicitud_pricing_id = s.id)
          AND t.estado = 'vigente' AND t.estado_aprobacion = 'vigente'
          AND (t.vigente_desde IS NULL OR t.vigente_desde <= greatest(public.fecha_negocio_mx(), s.fecha_tentativa_carga))
          AND (t.vigente_hasta IS NULL OR t.vigente_hasta >= greatest(public.fecha_negocio_mx(), s.fecha_tentativa_carga))
        FOR SHARE OF s, t, a, e;
      IF NOT FOUND THEN RAISE EXCEPTION 'LC_COT_PRICING_ORIGEN_INVALIDO' USING ERRCODE='22023'; END IF;
      RETURN NEW;
    END IF;
    IF NEW.es_prospecto IS DISTINCT FROM false OR NEW.cliente_id IS NULL
      OR NEW.oportunidad_id IS NULL OR NEW.tarifa_id IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.crm_solicitudes_pricing s
        JOIN public.crm_oportunidades o ON o.id=s.oportunidad_id
        JOIN public.clientes c ON c.id=o.cliente_id
        JOIN public.costeo_tarifas t ON t.id=NEW.tarifa_id
        WHERE s.id=NEW.pricing_solicitud_id AND s.oportunidad_id=NEW.oportunidad_id
          AND s.organization_id=NEW.organization_id AND s.deleted_at IS NULL
          AND o.organization_id=NEW.organization_id AND o.deleted_at IS NULL
          AND c.organization_id=NEW.organization_id AND c.deleted_at IS NULL AND c.id=NEW.cliente_id
          AND t.organization_id=NEW.organization_id
          AND (s.tarifa_tarifario_id=t.id OR t.solicitud_pricing_id=s.id)
      ) THEN
      RAISE EXCEPTION 'LC_COT_PRICING_ORIGEN_INVALIDO' USING ERRCODE='22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_vincular_cotizacion(p_cotizacion_id uuid, p_prospecto jsonb DEFAULT '{}'::jsonb, p_lead_id uuid DEFAULT NULL::uuid, p_oportunidad_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_folio text;
  v_modo text;
  v_cliente_id uuid;
  v_es_prospecto boolean;
  v_op_existente uuid;
  v_op_id uuid;
  v_lead_id uuid;
  v_lead_existente uuid;
  v_lead_empresa text;
  v_lead_vendedor_id uuid;
  v_lead_vendedor_email text;
  v_etapa_id uuid;
  v_etapa_prob integer;
  v_creada boolean := false;
  v_updated_at timestamptz;
  v_actor_email text;
  v_cot_moneda public.moneda;
  v_op_moneda text;
  v_solicitud uuid := (p_prospecto->>'pricing_solicitud_id')::uuid;
  v_origen uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_SIN_SESION: se requiere sesión activa' USING ERRCODE = '42501';
  END IF;
  IF p_lead_id IS NULL AND p_oportunidad_id IS NULL THEN
    RAISE EXCEPTION 'LC_COT_VINCULO_SIN_ORIGEN' USING ERRCODE = '22023';
  END IF;
  SELECT organization_id, folio, modo, cliente_id, COALESCE(es_prospecto, false), oportunidad_id, moneda
    INTO v_org, v_folio, v_modo, v_cliente_id, v_es_prospecto, v_op_existente, v_cot_moneda
  FROM public.cotizaciones
  WHERE id = p_cotizacion_id AND deleted_at IS NULL
  FOR UPDATE;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_COTIZACION_NO_ENCONTRADA: la cotización no existe';
  END IF;
  IF NOT public.is_org_member(v_org)
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.puede_escribir_cotizaciones()
     OR NOT public.has_any_role_in_org(auth.uid(),
       ARRAY['admin','admin_org','gerente_comercial','vendedor','ejecutivo_pricing',
             'coordinador_logistico','gerente_operaciones','operador','customer_service']::public.app_role[],
       v_org) THEN
    RAISE EXCEPTION 'LC_COTIZACION_SIN_PERMISO_ESCRITURA' USING ERRCODE = '42501';
  END IF;
  IF v_cliente_id IS NOT NULL OR v_es_prospecto = false THEN
    RAISE EXCEPTION 'LC_COT_PROSPECTO_CON_CLIENTE' USING ERRCODE = '22023';
  END IF;
  -- ── Idempotencia histórica ANTES de la elegibilidad nueva ────────────────
  IF v_op_existente IS NOT NULL THEN
    SELECT o.id, o.lead_id
      INTO v_op_id, v_lead_existente
    FROM public.crm_oportunidades o
    WHERE o.id = v_op_existente
      AND o.organization_id = v_org
      AND o.deleted_at IS NULL
    FOR UPDATE OF o;
    IF v_op_id IS NULL THEN
      RAISE EXCEPTION 'LC_COT_VINCULO_ROTO' USING ERRCODE = '22023';
    END IF;
    IF NOT (
      (p_oportunidad_id = v_op_existente
        AND (p_lead_id IS NULL OR p_lead_id = v_lead_existente))
      OR (p_oportunidad_id IS NULL
        AND p_lead_id IS NOT NULL AND p_lead_id = v_lead_existente)
    ) THEN
      RAISE EXCEPTION 'LC_COT_VINCULO_CONFIRMADO' USING ERRCODE = '22023';
    END IF;
    SELECT pricing_solicitud_id INTO v_origen FROM public.cotizaciones WHERE id = p_cotizacion_id;
    IF v_solicitud IS NOT NULL AND v_origen IS NULL THEN
      UPDATE public.cotizaciones SET pricing_solicitud_id = v_solicitud, updated_at = now()
        WHERE id = p_cotizacion_id AND estado = 'Borrador' RETURNING pricing_solicitud_id INTO v_origen;
    END IF;
    IF v_solicitud IS NOT NULL AND v_origen IS DISTINCT FROM v_solicitud THEN
      RAISE EXCEPTION 'LC_COT_PRICING_ORIGEN_INVALIDO' USING ERRCODE = '22023';
    END IF;
    SELECT updated_at INTO v_updated_at FROM public.cotizaciones WHERE id = p_cotizacion_id;
    RETURN jsonb_build_object(
      'oportunidad_id', v_op_id, 'lead_id', v_lead_existente,
      'creado_lead', false, 'creado_oportunidad', false, 'ya_ligada', true,
      'pricing_solicitud_id', v_origen, 'updated_at', v_updated_at
    );
  END IF;
  -- ── Vínculo NUEVO: elegibilidad estricta ────────────────────────────────
  IF p_oportunidad_id IS NOT NULL THEN
    SELECT o.id, o.lead_id, o.moneda
      INTO v_op_id, v_lead_id, v_op_moneda
    FROM public.crm_oportunidades o
    JOIN public.crm_etapas_pipeline e ON e.id = o.etapa_id
    WHERE o.id = p_oportunidad_id
      AND o.organization_id = v_org
      AND o.deleted_at IS NULL
      AND o.cliente_id IS NULL
      AND e.organization_id = v_org
      AND e.deleted_at IS NULL
      AND e.activa = true
      AND e.tipo = 'abierta'::crm_etapa_tipo
    FOR UPDATE OF o;
    IF v_op_id IS NULL THEN
      RAISE EXCEPTION 'LC_CRM_OPORTUNIDAD_NO_ELEGIBLE' USING ERRCODE = '22023';
    END IF;
    IF p_lead_id IS NOT NULL AND v_lead_id IS DISTINCT FROM p_lead_id THEN
      RAISE EXCEPTION 'LC_CRM_OPORTUNIDAD_NO_ELEGIBLE' USING ERRCODE = '22023';
    END IF;
    -- Candado de moneda: la oportunidad objetivo ya existe con moneda propia,
    -- si difiere de la cotización el vínculo dejaría valores cruzados.
    IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text
       AND EXISTS (SELECT 1 FROM public.crm_oportunidades oa
                   WHERE oa.id = v_op_id AND COALESCE(oa.monto_estimado, 0) = 0
                     AND oa.valor_real IS NULL AND oa.monto_meta IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.cotizaciones ca
                       WHERE ca.oportunidad_id = v_op_id AND ca.deleted_at IS NULL
                         AND ca.id <> p_cotizacion_id) THEN
      -- Oportunidad sin valor: adopta la moneda de la primera cotización.
      UPDATE public.crm_oportunidades SET moneda = v_cot_moneda::text WHERE id = v_op_id;
      v_op_moneda := v_cot_moneda::text;
    END IF;
    IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text THEN
      RAISE EXCEPTION 'LC_CRM_MONEDA_INCOMPATIBLE: la cotización está en % y la oportunidad ya tiene registrada la moneda %. Corrige la moneda de la cotización o vincúlala a una oportunidad en %, o crea una oportunidad nueva.',
        v_cot_moneda, v_op_moneda, v_cot_moneda
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_lead_id := p_lead_id;
  END IF;
  SELECT l.empresa, l.vendedor_id, l.vendedor_email
    INTO v_lead_empresa, v_lead_vendedor_id, v_lead_vendedor_email
  FROM public.crm_leads l
  WHERE l.id = v_lead_id
    AND l.organization_id = v_org
    AND l.deleted_at IS NULL
    AND l.estado IN ('Calificado'::crm_lead_estado, 'Prospecto'::crm_lead_estado)
  FOR UPDATE;
  IF v_lead_empresa IS NULL THEN
    RAISE EXCEPTION 'LC_CRM_LEAD_NO_ELEGIBLE' USING ERRCODE = '22023';
  END IF;
  IF v_op_id IS NULL THEN
    SELECT o.id, o.moneda INTO v_op_id, v_op_moneda
    FROM public.crm_oportunidades o
    JOIN public.crm_etapas_pipeline e ON e.id = o.etapa_id
    WHERE o.organization_id = v_org
      AND o.lead_id = v_lead_id
      AND o.deleted_at IS NULL
      AND o.cliente_id IS NULL
      AND e.organization_id = v_org
      AND e.deleted_at IS NULL
      AND e.activa = true
      AND e.tipo = 'abierta'::crm_etapa_tipo
    ORDER BY o.created_at ASC
    LIMIT 1
    FOR UPDATE OF o;
    IF v_op_id IS NOT NULL THEN
      IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text
       AND EXISTS (SELECT 1 FROM public.crm_oportunidades oa
                   WHERE oa.id = v_op_id AND COALESCE(oa.monto_estimado, 0) = 0
                     AND oa.valor_real IS NULL AND oa.monto_meta IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.cotizaciones ca
                       WHERE ca.oportunidad_id = v_op_id AND ca.deleted_at IS NULL
                         AND ca.id <> p_cotizacion_id) THEN
      -- Oportunidad sin valor: adopta la moneda de la primera cotización.
      UPDATE public.crm_oportunidades SET moneda = v_cot_moneda::text WHERE id = v_op_id;
      v_op_moneda := v_cot_moneda::text;
    END IF;
    IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text THEN
        RAISE EXCEPTION 'LC_CRM_MONEDA_INCOMPATIBLE: la cotización está en % y la oportunidad abierta del prospecto ya tiene registrada la moneda %. Corrige la moneda de la cotización o vincúlala a una oportunidad en %, o crea una oportunidad nueva.',
          v_cot_moneda, v_op_moneda, v_cot_moneda
          USING ERRCODE = '22023';
      END IF;
    END IF;
    IF v_op_id IS NULL THEN
      SELECT id, probabilidad_default INTO v_etapa_id, v_etapa_prob
      FROM public.crm_etapas_pipeline
      WHERE organization_id = v_org
        AND deleted_at IS NULL
        AND activa = true
        AND tipo = 'abierta'::crm_etapa_tipo
      ORDER BY (nombre ILIKE '%cotiz%') DESC, orden ASC
      LIMIT 1;
      IF v_etapa_id IS NULL THEN
        RAISE EXCEPTION 'LC_CRM_SIN_ETAPA_ABIERTA: configura al menos una etapa abierta en el pipeline';
      END IF;
      -- Vendedor: hereda del lead; si el lead no tiene vendedor asignado,
      -- el usuario actual queda como responsable por fallback.
      IF v_lead_vendedor_id IS NOT NULL THEN
        v_actor_email := v_lead_vendedor_email;
      ELSE
        v_lead_vendedor_id := auth.uid();
        SELECT email INTO v_actor_email FROM auth.users WHERE id = auth.uid();
      END IF;
      INSERT INTO public.crm_oportunidades (
        organization_id, nombre, cliente_nombre, lead_id, etapa_id, probabilidad, modo,
        vendedor_id, vendedor_email, moneda
      ) VALUES (
        v_org,
        CASE WHEN v_folio IS NOT NULL AND btrim(v_folio) <> ''
             THEN v_lead_empresa || ' — ' || v_folio
             ELSE 'Cotización · ' || v_lead_empresa END,
        v_lead_empresa,
        v_lead_id,
        v_etapa_id,
        COALESCE(v_etapa_prob, 30),
        COALESCE(v_modo, ''),
        v_lead_vendedor_id,
        COALESCE(v_actor_email, ''),
        v_cot_moneda::text
      )
      RETURNING id INTO v_op_id;
      v_creada := true;
    END IF;
  END IF;
  UPDATE public.cotizaciones
     SET oportunidad_id = v_op_id, pricing_solicitud_id = v_solicitud, updated_at = now()
   WHERE id = p_cotizacion_id
  RETURNING updated_at INTO v_updated_at;
  RETURN jsonb_build_object(
    'oportunidad_id', v_op_id, 'lead_id', v_lead_id,
    'creado_lead', false, 'creado_oportunidad', v_creada, 'ya_ligada', false,
    'pricing_solicitud_id', v_solicitud,
    'updated_at', v_updated_at
  );
END;
$$;

COMMENT ON FUNCTION public.crm_vincular_cotizacion(uuid,jsonb,uuid,uuid) IS 'Vincula prospecto y oportunidad existentes. Si la captura aporta pricing_solicitud_id, confirma la respuesta exacta de Pricing y devuelve el vínculo persistido.';
