-- 0135: Consistencia de P&L financiero y singular/plural en demoras automáticas.
-- 1. calcular_demoras_embarque: usa '1 día' en singular y 'N días' en plural.
-- 2. pnl_financiero_embarque: excluye facturas de proveedor rechazadas (estado_aprobacion = rechazada)
--    para evitar doble conteo de costo provisional y conserva el casing original de conceptos.

CREATE OR REPLACE FUNCTION public.calcular_demoras_embarque(p_embarque_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_embarque record;
  v_org uuid;
  v_naviera_id uuid;
  v_cond record;
  v_cond_found boolean := false;
  v_cond_id uuid;
  v_moneda_costo text := 'USD';
  v_fecha_descarga_emb date;
  v_fecha_devolucion_emb date;
  v_dias_libres_default integer := 0;
  v_contenedor record;
  v_tipo_cont_id uuid;
  v_monto_costo numeric := 0;
  v_monto_venta numeric := 0;
  v_total_costo numeric := 0;
  v_totales_costo jsonb := '{}'::jsonb;
  v_monedas_costo integer;
  v_total_venta numeric := 0;
  v_resultado jsonb := '[]'::jsonb;
  v_fecha_desc_c date;
  v_fecha_dev_c date;
  v_dias_libres_c integer;
  v_dias_puerto_c integer;
  v_dias_excedidos_c integer;
  v_bloqueados_venta jsonb;
  v_bloqueados_costo jsonb;
  v_moneda_tier text;
BEGIN
  -- Same SELECT audience and restrictive tenant rule as public.embarques RLS.
  -- Filter before reading the shipment or touching generated financial concepts.
  SELECT * INTO v_embarque FROM public.embarques e
  WHERE e.id = p_embarque_id AND auth.uid() IS NOT NULL
    AND (NOT public.has_role(auth.uid(), 'super_admin'::public.app_role)
         OR public.rls_tenant_scope_ok(e.organization_id))
    AND (
      ((e.organization_id = public.current_user_org_id()
        OR public.has_role(auth.uid(), 'super_admin'::public.app_role))
       AND public.has_any_role(auth.uid(), ARRAY['viewer']::public.app_role[]))
      OR (e.deleted_at IS NULL AND public.has_role(auth.uid(), 'cliente'::public.app_role)
          AND e.cliente_id IN (SELECT public.current_user_client_ids()))
      OR (public.has_role(auth.uid(), 'agente_carga'::public.app_role)
          AND e.organization_id = public.current_agente_org()
          AND e.agente_id IS NOT NULL AND e.agente_id = public.current_agente_id())
    );
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error','embarque no encontrado');
  END IF;
  v_org := v_embarque.organization_id;
  IF NOT (
    EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = v_org AND user_id = auth.uid())
    OR has_role(auth.uid(),'super_admin'::app_role)
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_embarque_id::text));
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cv.id, 'descripcion', cv.descripcion,
    'estado_facturacion', cv.estado_facturacion,
    'proforma_id', cv.proforma_id
  )), '[]'::jsonb)
  INTO v_bloqueados_venta
  FROM public.conceptos_venta cv
  WHERE cv.embarque_id = p_embarque_id
    AND cv.origen = 'demoras_auto'
    AND cv.deleted_at IS NULL
    AND COALESCE(cv.estado_facturacion, 'pendiente') IN ('en_proforma','facturado');
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cc.id, 'concepto', cc.concepto,
    'estado_liquidacion', cc.estado_liquidacion
  )), '[]'::jsonb)
  INTO v_bloqueados_costo
  FROM public.conceptos_costo cc
  WHERE cc.embarque_id = p_embarque_id
    AND cc.origen = 'demoras_auto'
    AND cc.deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      WHERE pfc.concepto_costo_id = cc.id
    );
  IF jsonb_array_length(v_bloqueados_venta) > 0 OR jsonb_array_length(v_bloqueados_costo) > 0 THEN
    RAISE EXCEPTION 'LC_DEMORAS_BLOQUEADAS: hay conceptos de demoras ya en proforma/factura/CxP'
      USING HINT = jsonb_build_object(
        'embarque_id', p_embarque_id,
        'expediente', v_embarque.expediente,
        'conceptos_venta_bloqueados', v_bloqueados_venta,
        'conceptos_costo_bloqueados', v_bloqueados_costo
      )::text;
  END IF;
  SELECT n.id INTO v_naviera_id FROM public.navieras n
  WHERE lower(n.name) = lower(v_embarque.naviera) LIMIT 1;
  SELECT min(fecha)::date INTO v_fecha_descarga_emb FROM public.eventos_embarque
  WHERE embarque_id = p_embarque_id AND tipo = 'Descarga' AND deleted_at IS NULL;
  SELECT max(fecha)::date INTO v_fecha_devolucion_emb FROM public.eventos_embarque
  WHERE embarque_id = p_embarque_id AND tipo = 'Entrega' AND deleted_at IS NULL;
  IF v_naviera_id IS NOT NULL THEN
    SELECT * INTO v_cond FROM public.costeo_navieras_condiciones
    WHERE organization_id = v_org AND naviera_id = v_naviera_id LIMIT 1;
    IF FOUND THEN
      v_cond_found := true;
      v_cond_id := v_cond.id;
      v_dias_libres_default := COALESCE(v_cond.dias_libres_demoras_default, 0);
      v_moneda_costo := COALESCE(v_cond.moneda_demoras, 'USD');
    END IF;
  END IF;
  UPDATE public.conceptos_costo
     SET deleted_at = now(), deleted_by = auth.uid()
   WHERE embarque_id = p_embarque_id AND origen = 'demoras_auto' AND deleted_at IS NULL;
  UPDATE public.conceptos_venta
     SET deleted_at = now(), deleted_by = auth.uid()
   WHERE embarque_id = p_embarque_id AND origen = 'demoras_auto' AND deleted_at IS NULL;
  FOR v_contenedor IN
    SELECT * FROM public.embarque_contenedores
    WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
    ORDER BY orden
  LOOP
    SELECT id INTO v_tipo_cont_id FROM public.tipos_contenedor
    WHERE lower(code) = lower(v_contenedor.tipo_contenedor) OR lower(name) = lower(v_contenedor.tipo_contenedor)
    LIMIT 1;
    v_fecha_desc_c := COALESCE(v_contenedor.fecha_descarga, v_fecha_descarga_emb);
    v_fecha_dev_c := COALESCE(v_contenedor.fecha_devolucion, v_fecha_devolucion_emb);
    v_dias_libres_c := COALESCE(v_contenedor.dias_libres_override, v_dias_libres_default);
    v_dias_puerto_c := 0;
    v_dias_excedidos_c := 0;
    IF v_fecha_desc_c IS NOT NULL AND v_fecha_dev_c IS NOT NULL THEN
      v_dias_puerto_c := GREATEST(0, v_fecha_dev_c - v_fecha_desc_c);
      v_dias_excedidos_c := GREATEST(0, v_dias_puerto_c - v_dias_libres_c);
    END IF;
    -- Delegar cálculo de montos al helper privado.
    SELECT m.monto_costo, m.moneda_costo, m.monto_venta
      INTO v_monto_costo, v_moneda_tier, v_monto_venta
    FROM public._calcular_demoras_montos_contenedor(
      CASE WHEN v_cond_found THEN v_cond_id ELSE NULL END,
      v_org,
      v_tipo_cont_id,
      v_dias_excedidos_c,
      v_moneda_costo
    ) m;
    IF v_monto_costo > 0 THEN
      INSERT INTO public.conceptos_costo (
        embarque_id, organization_id, proveedor_nombre, concepto,
        monto, moneda, estado_liquidacion, contenedor_id, origen
      ) VALUES (
        p_embarque_id, v_org, COALESCE(v_embarque.naviera,'Naviera'),
        format('Demoras %s %s — contenedor %s', v_dias_excedidos_c, CASE WHEN v_dias_excedidos_c = 1 THEN 'día' ELSE 'días' END, COALESCE(NULLIF(v_contenedor.numero_contenedor,''), v_contenedor.orden::text)),
        v_monto_costo, COALESCE(v_moneda_tier,'USD')::moneda, 'Pendiente'::estado_liquidacion, v_contenedor.id, 'demoras_auto'
      );
      v_totales_costo := jsonb_set(v_totales_costo, ARRAY[v_moneda_tier],
        to_jsonb(COALESCE((v_totales_costo->>v_moneda_tier)::numeric, 0) + v_monto_costo));
    END IF;
    IF v_monto_venta > 0 THEN
      INSERT INTO public.conceptos_venta (
        embarque_id, organization_id, descripcion, cantidad,
        precio_unitario, moneda, total, aplica_iva, contenedor_id, origen
      ) VALUES (
        p_embarque_id, v_org,
        format('Demoras %s %s — contenedor %s', v_dias_excedidos_c, CASE WHEN v_dias_excedidos_c = 1 THEN 'día' ELSE 'días' END, COALESCE(NULLIF(v_contenedor.numero_contenedor,''), v_contenedor.orden::text)),
        1, v_monto_venta, 'USD'::moneda, v_monto_venta, true, v_contenedor.id, 'demoras_auto'
      );
      v_total_venta := v_total_venta + v_monto_venta;
    END IF;
    v_resultado := v_resultado || jsonb_build_object(
      'contenedor_id', v_contenedor.id,
      'numero_contenedor', v_contenedor.numero_contenedor,
      'tipo_contenedor', v_contenedor.tipo_contenedor,
      'fecha_descarga', v_fecha_desc_c,
      'fecha_devolucion', v_fecha_dev_c,
      'dias_libres', v_dias_libres_c,
      'dias_en_puerto', v_dias_puerto_c,
      'dias_excedidos', v_dias_excedidos_c,
      'monto_costo', v_monto_costo,
      'moneda_costo', COALESCE(v_moneda_tier,'USD'),
      'monto_venta_usd', v_monto_venta
    );
  END LOOP;
  -- El total escalar sólo existe si todos los cargos tienen la misma moneda.
  -- Tabuladores independientes siguen siendo válidos, sin sumar sus nominales.
  SELECT COUNT(*) INTO v_monedas_costo FROM jsonb_each(v_totales_costo);
  IF v_monedas_costo = 1 THEN
    SELECT key, value::numeric INTO v_moneda_costo, v_total_costo
    FROM jsonb_each_text(v_totales_costo);
  ELSIF v_monedas_costo > 1 THEN
    v_moneda_costo := NULL;
    v_total_costo := NULL;
  END IF;
  RETURN jsonb_build_object(
    'embarque_id', p_embarque_id,
    'fecha_descarga_embarque', v_fecha_descarga_emb,
    'fecha_devolucion_embarque', v_fecha_devolucion_emb,
    'dias_libres_default', v_dias_libres_default,
    'total_costo', v_total_costo,
    'totales_costo_por_moneda', v_totales_costo,
    'moneda_costo', v_moneda_costo,
    'total_venta_usd', v_total_venta,
    'contenedores', v_resultado
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.pnl_financiero_embarque(_embarque_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  _tc_usd numeric; _tc_eur numeric; _org uuid;
  _base jsonb;
  -- Audit132: local reader state only; no helper/RPC or persisted valuation.
  _invoice record; _note record; _line_income record;
  _nc_conceptos jsonb; _nc_base numeric; _nc_base_factura numeric;
  _nc_moneda text; _nc_tc numeric; _factura_moneda text; _factura_tc numeric;
  _fnc_data jsonb := '[]'; _net_data jsonb := '[]';
  _detail_data jsonb := '{}'; _detail_rows jsonb := '[]';
  _factor numeric; _tagged numeric; _shipment numeric; _tc_doc numeric;
  -- Audit144: read-only attribution; never manufacture historical lineage.
  _nc_line record; _note_credit numeric; _line_credit numeric;
  _running_base numeric; _running_doc numeric; _previous_doc numeric;
  _note_total_doc numeric; _all_credit_doc numeric; _note_credit_mxn numeric; _invoice_credit_mxn numeric;
  _note_detail jsonb; _invoice_proportional boolean;
  _subtotal numeric; _credit numeric; _net numeric; _net_mxn numeric;
  _credit_mxn numeric; _line_mxn numeric; _detail_sum numeric;
  _income_total numeric := 0; _pending_total numeric := 0;
  _invoice_bad boolean; _invoice_valued boolean; _income_overflow boolean := false;
  _line_name text; _nc_count bigint; _tagged_shipments bigint;
  _invoice_count bigint := 0; _active_nc bigint := 0; _nc_no_base bigint := 0;
  _nc_no_value bigint := 0; _invoice_no_value bigint := 0;
  _proportional bigint := 0; _overflows bigint := 0;
  _income_incomplete boolean;
  -- Audit 148 exact documentary coverage; private state, no new callable API.
  _cov_policy record; _cov_invoice record; _cov_org uuid;
  _cov_a numeric; _cov_s numeric; _cov_n numeric; _cov_c numeric;
  _cov_p numeric; _cov_r numeric; _cov_tc numeric; _cov_fx numeric;
  _cov_usd numeric; _cov_eur numeric; _cov_base_mxn numeric;
  _cov_bad boolean; _cov_negative boolean; _cov_full boolean;
  _cov_state text;
  _cov_data jsonb := '[]';
BEGIN
  SELECT COALESCE(tipo_cambio_usd,0), COALESCE(tipo_cambio_eur,0), organization_id
    INTO _tc_usd, _tc_eur, _org
  FROM public.embarques WHERE id = _embarque_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embarque % no encontrado', _embarque_id;
  END IF;
  IF auth.uid() IS NOT NULL AND (
    NOT public.rls_tenant_scope_ok(_org)
    OR _org IS DISTINCT FROM public.org_scope()
    OR NOT public.puede_ver_costos_cotizacion(auth.uid())
  ) THEN
    RAISE EXCEPTION 'Sin acceso al embarque %', _embarque_id USING ERRCODE='42501';
  END IF;
  -- Keep invoice membership and gross attribution; NC lines use exact lineage. Every
  -- numeric operation introduced by the income path is guarded per document;
  -- an unknown NC never silently becomes a valid zero discount.
  FOR _invoice IN
    SELECT fa.* FROM public.facturas fa
    WHERE fa.deleted_at IS NULL
      AND fa.organization_id = _org
      AND fa.estado::text NOT IN ('Borrador','Cancelada','Sustituida')
      AND (fa.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.conceptos_factura cf
        WHERE cf.factura_id = fa.id AND cf.deleted_at IS NULL
          AND cf.embarque_id = _embarque_id))
    ORDER BY fa.id
  LOOP
    _invoice_bad := false; _invoice_proportional := false;
    _factor := NULL; _subtotal := NULL; _net := NULL; _net_mxn := NULL;
    _credit := 0; _all_credit_doc := 0; _invoice_credit_mxn := 0; _nc_count := 0; _tc_doc := NULL; _tagged_shipments := 0;
    _factura_moneda := _invoice.moneda::text;
    _factura_tc := _invoice.tipo_cambio;
    BEGIN
      SELECT coalesce(sum(coalesce(cf.total,0)) FILTER (WHERE cf.embarque_id IS NOT NULL),0),
             coalesce(sum(coalesce(cf.total,0)) FILTER (WHERE cf.embarque_id = _embarque_id),0),
             count(DISTINCT cf.embarque_id)
        INTO _tagged, _shipment, _tagged_shipments
      FROM public.conceptos_factura cf
      WHERE cf.factura_id = _invoice.id AND cf.deleted_at IS NULL;
      _factor := CASE WHEN _tagged > 0 THEN _shipment / _tagged
        WHEN _invoice.embarque_id = _embarque_id THEN 1::numeric ELSE 0::numeric END;
      IF _factor::text IN ('NaN','Infinity','-Infinity')
        OR _tagged::text IN ('NaN','Infinity','-Infinity')
        OR _shipment::text IN ('NaN','Infinity','-Infinity') THEN _factor := NULL; END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _overflows := _overflows + 1;
    END;
    IF _factor <= 0 THEN CONTINUE; END IF;
    _invoice_count := _invoice_count + 1;
    BEGIN
      SELECT t.tc INTO _tc_doc FROM public.tc_para_documento(
        _invoice.fecha_emision, _factura_moneda, _factura_tc,
        CASE WHEN _factura_moneda = 'EUR' THEN _tc_eur ELSE _tc_usd END) t;
      IF _factor IS NOT NULL AND _invoice.subtotal IS NOT NULL
        AND _invoice.subtotal::text NOT IN ('NaN','Infinity','-Infinity')
        AND _factura_moneda IN ('MXN','USD','EUR')
        AND (_factura_moneda = 'MXN' OR (_tc_doc > 1
          AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity'))) THEN
        _subtotal := round(_invoice.subtotal * _factor,2);
        -- Validate invoice -> MXN even when no NC exists or its net is zero.
        _net_mxn := public.a_mxn(_subtotal,_factura_moneda,_tc_doc,_tc_doc);
      END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _subtotal := NULL; _net_mxn := NULL; _overflows := _overflows + 1;
    END;
    _invoice_bad := _net_mxn IS NULL;
    FOR _note IN SELECT n.* FROM public.factura_notas_credito n
      WHERE n.factura_id = _invoice.id AND n.deleted_at IS NULL
        AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
    LOOP
      _active_nc := _active_nc + 1; _nc_count := _nc_count + 1;
      _nc_conceptos := _note.conceptos;
      _nc_moneda := _note.moneda::text; _nc_tc := _note.tipo_cambio;
<<credit132_parse_base>>
DECLARE
  _line jsonb;
  _q_text text;
  _p_text text;
  _q numeric;
  _p numeric;
  _sum numeric := 0;
  _decimal constant text := '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$';
BEGIN
  _nc_base := NULL;
  IF jsonb_typeof(_nc_conceptos) IS DISTINCT FROM 'array' THEN
    EXIT credit132_parse_base;
  END IF;
  IF jsonb_array_length(_nc_conceptos) = 0 THEN
    EXIT credit132_parse_base;
  END IF;
  FOR _line IN SELECT value FROM jsonb_array_elements(_nc_conceptos) LOOP
    IF jsonb_typeof(_line) IS DISTINCT FROM 'object'
      OR coalesce(jsonb_typeof(_line->'cantidad'),'null') NOT IN ('number','string')
      OR coalesce(jsonb_typeof(_line->'precio_unitario'),'null') NOT IN ('number','string') THEN
      EXIT credit132_parse_base;
    END IF;
    _q_text := btrim(_line->>'cantidad');
    _p_text := btrim(_line->>'precio_unitario');
    IF _q_text !~ _decimal OR _p_text !~ _decimal THEN
      EXIT credit132_parse_base;
    END IF;
    _q := _q_text::numeric;
    _p := _p_text::numeric;
    IF _q <= 0 OR _p < 0 THEN
      EXIT credit132_parse_base;
    END IF;
    -- Match subtotalLinea: round AFTER multiplication, separately per line.
    -- Cast, multiplication, rounding and total overflow all fail closed below.
    _sum := _sum + round(_q * _p, 2);
  END LOOP;
  _nc_base := _sum;
EXCEPTION
  WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    _nc_base := NULL;
END credit132_parse_base;
<<credit132_convert_base>>
BEGIN
  _nc_base_factura := NULL;
  IF _nc_base IS NULL OR _nc_base < 0
    OR _nc_base::text IN ('NaN','Infinity','-Infinity')
    OR coalesce(_nc_moneda,'') NOT IN ('MXN','USD','EUR')
    OR coalesce(_factura_moneda,'') NOT IN ('MXN','USD','EUR') THEN
    EXIT credit132_convert_base;
  END IF;
  IF _nc_moneda <> _factura_moneda THEN
    IF _nc_moneda <> 'MXN' AND (
      _nc_tc IS NULL OR _nc_tc <= 1
      OR _nc_tc::text IN ('NaN','Infinity','-Infinity')) THEN
      EXIT credit132_convert_base;
    END IF;
    IF _factura_moneda <> 'MXN' AND (
      _factura_tc IS NULL OR _factura_tc <= 1
      OR _factura_tc::text IN ('NaN','Infinity','-Infinity')) THEN
      EXIT credit132_convert_base;
    END IF;
  END IF;
  _nc_base_factura := public.nc_convertida_a_moneda_factura(
    _nc_base, _nc_moneda, _nc_tc, _factura_moneda, _factura_tc);
EXCEPTION
  WHEN numeric_value_out_of_range THEN
    _nc_base_factura := NULL;
END credit132_convert_base;
      _credit_mxn := NULL;
      _note_credit := 0; _note_credit_mxn := 0; _note_detail := '[]';
      _note_total_doc := _nc_base_factura;
      _running_base := 0; _previous_doc := 0;
      IF _nc_base IS NULL THEN _nc_no_base := _nc_no_base + 1; END IF;
      BEGIN
        -- The reviewed132 parser/conversion above validate the WHOLE note first.
        -- An invalid line never leaves a partially credited, apparently known NC.
        IF _nc_base_factura IS NOT NULL THEN
          FOR _nc_line IN
            SELECT cf.id AS source_id, cf.embarque_id,
                   lower(trim(coalesce(nullif(cf.descripcion,''),'(sin concepto)'))) AS concepto,
                   round((l->>'cantidad')::numeric * (l->>'precio_unitario')::numeric,2) AS base
            FROM jsonb_array_elements(_nc_conceptos) WITH ORDINALITY AS lines(l,position)
            LEFT JOIN public.conceptos_factura cf
              ON cf.id = CASE WHEN lower(btrim(l->>'concepto_factura_id'))
                   ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 THEN lower(btrim(l->>'concepto_factura_id'))::uuid END
              AND cf.factura_id = _invoice.id AND cf.organization_id = _org
              AND _invoice.organization_id = _org AND _note.organization_id = _org
              AND cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.embarques e
                WHERE e.id = cf.embarque_id AND e.organization_id = _org AND e.deleted_at IS NULL)
            ORDER BY lines.position
          LOOP
            -- Cumulative conversion preserves132's full converted note exactly.
            -- Never round/convert each tiny line independently then add it up.
            _running_base := _running_base + _nc_line.base;
            _running_doc := CASE WHEN _running_base = _nc_base THEN _nc_base_factura
              ELSE public.nc_convertida_a_moneda_factura(
                _running_base,_nc_moneda,_nc_tc,_factura_moneda,_factura_tc) END;
            _line_credit := CASE WHEN _nc_line.source_id IS NULL
              THEN _running_doc * _factor - _previous_doc * _factor
              ELSE _running_doc - _previous_doc END;
            _line_mxn := NULL;
            IF _factura_moneda = 'MXN' OR (_tc_doc > 1
              AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity')) THEN
              -- Allocate the rounded GLOBAL invoice debit before shipment filtering.
              -- All line debits telescope to132's full converted invoice net; tiny
              -- FX residues follow persisted JSON order instead of being duplicated.
              _line_mxn := (public.a_mxn(_invoice.subtotal-_all_credit_doc-_previous_doc,_factura_moneda,_tc_doc,_tc_doc)
                - public.a_mxn(_invoice.subtotal-_all_credit_doc-_running_doc,_factura_moneda,_tc_doc,_tc_doc))
                * CASE WHEN _nc_line.source_id IS NULL THEN _factor ELSE 1::numeric END;
            END IF;
            _previous_doc := _running_doc;
            IF _nc_line.source_id IS NULL THEN
              -- Missing, malformed, orphaned or inconsistent lineage stays provisional.
              -- This also warns for a legacy single-shipment invoice: its concept is unknown.
              _invoice_proportional := true;
            ELSIF _nc_line.embarque_id <> _embarque_id THEN
              CONTINUE; -- The selected credit must never reduce a different shipment.
            END IF;
            _note_credit := _note_credit + _line_credit;
            _note_credit_mxn := _note_credit_mxn + _line_mxn;
            _note_detail := _note_detail || jsonb_build_array(jsonb_build_object(
              'concepto',CASE WHEN _nc_line.source_id IS NULL THEN '(nota de crédito)' ELSE _nc_line.concepto END,
              'monto_mxn',_line_mxn));
          END LOOP;
          _nc_base_factura := _note_credit;
          IF _note_credit IS NOT NULL AND (_factura_moneda = 'MXN' OR (_tc_doc > 1
            AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity'))) THEN
            _credit_mxn := _note_credit_mxn;
          END IF;
          IF _credit_mxn IS NOT NULL AND _credit IS NOT NULL THEN
            DECLARE
              next_credit numeric; next_mxn numeric; next_all numeric;
            BEGIN
              -- Publish all accumulators together only after every sum succeeds.
              next_credit := _credit + _note_credit;
              next_mxn := _invoice_credit_mxn + _note_credit_mxn;
              next_all := _all_credit_doc + _note_total_doc;
              _credit := next_credit; _invoice_credit_mxn := next_mxn; _all_credit_doc := next_all;
            END;
          END IF;
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range THEN
        _nc_base_factura := NULL; _credit_mxn := NULL;
        _overflows := _overflows + 1;
      END;
      IF _nc_base IS NOT NULL AND _credit_mxn IS NULL THEN
        _nc_no_value := _nc_no_value + 1;
      END IF;
      IF _credit_mxn IS NULL THEN
        -- Discard partial details if any conversion/operation was indeterminate.
        _note_detail := jsonb_build_array(jsonb_build_object(
          'concepto','(nota de crédito)','monto_mxn',NULL));
      END IF;
      _fnc_data := _fnc_data || _note_detail;
    END LOOP;
    IF _invoice_proportional THEN _proportional := _proportional + 1; END IF;
    BEGIN
      IF NOT _invoice_bad THEN
        _net := _subtotal - _credit;
        _net_mxn := public.a_mxn(_subtotal,_factura_moneda,_tc_doc,_tc_doc) - _invoice_credit_mxn;
        _income_total := _income_total + _net_mxn;
      END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _net := NULL; _net_mxn := NULL; _invoice_bad := true;
      _income_overflow := true; _overflows := _overflows + 1;
    END;
    _net_data := _net_data || jsonb_build_array(jsonb_build_object(
      'id',_invoice.id,'moneda',_factura_moneda,'estado',_invoice.estado,
      'tc_doc',_tc_doc,'monto',_net,'monto_mxn',_net_mxn));
    -- Fiscal receivable is separate from untaxed P&L. Collection has no line lineage.
    <<receivable_lineage>>
    DECLARE
      r_line record; r_note record; r_item jsonb; r_key text; r_cf uuid;
      r_debts jsonb := '{}'; r_note_lines jsonb; r_entry jsonb;
      r_balance numeric; r_pending numeric; r_amount numeric; r_base numeric;
      r_iva numeric; r_isr numeric; r_retiva numeric; r_gross numeric;
      r_bases numeric := 0; r_gross_total numeric := 0; r_net_total numeric := 0;
      r_note_total numeric; r_running numeric; r_previous numeric; r_converted numeric;
      r_positive bigint; r_shipments bigint; r_single uuid; r_rows bigint;
      r_type text; r_value text; r_field text;
      r_decimal constant text := '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$';
    BEGIN
      IF _invoice.estado::text NOT IN ('Emitida','Vencida','Parcialmente pagada','Por timbrar') THEN
        EXIT receivable_lineage;
      END IF;
      r_pending := NULL;
      <<attribute_receivable>>
      BEGIN
        IF _invoice_bad OR _invoice.organization_id IS DISTINCT FROM _org THEN EXIT attribute_receivable; END IF;
        r_balance := public.saldo_factura(_invoice.id);
        IF r_balance IS NULL OR r_balance::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
        IF r_balance <= 0 THEN r_pending := 0; EXIT attribute_receivable; END IF;
        -- A wholly single-shipment invoice needs no inferred concept/payment split.
        SELECT count(*),count(DISTINCT cf.embarque_id),min(cf.embarque_id::text)::uuid
          INTO r_rows,r_shipments,r_single
        FROM public.conceptos_factura cf
        WHERE cf.factura_id=_invoice.id AND cf.deleted_at IS NULL;
        IF (r_shipments=0 AND _invoice.embarque_id=_embarque_id)
          OR (r_shipments=1 AND r_single=_embarque_id AND NOT EXISTS (
            SELECT 1 FROM public.conceptos_factura cf WHERE cf.factura_id=_invoice.id
              AND cf.deleted_at IS NULL AND (cf.embarque_id IS NULL OR cf.organization_id IS DISTINCT FROM _org))) THEN
          r_pending := r_balance; EXIT attribute_receivable;
        END IF;
        IF r_rows=0 OR _invoice.subtotal IS NULL OR _invoice.total IS NULL
          OR _invoice.subtotal::text IN ('NaN','Infinity','-Infinity')
          OR _invoice.total::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
        FOR r_line IN SELECT cf.* FROM public.conceptos_factura cf
          WHERE cf.factura_id=_invoice.id AND cf.deleted_at IS NULL ORDER BY cf.id
        LOOP
          IF r_line.organization_id IS DISTINCT FROM _org OR r_line.embarque_id IS NULL
            OR NOT EXISTS (SELECT 1 FROM public.embarques e WHERE e.id=r_line.embarque_id
              AND e.organization_id=_org AND e.deleted_at IS NULL) THEN EXIT attribute_receivable; END IF;
          r_type := r_line.tipo_iva;
          r_iva := CASE r_type WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
            WHEN 'tasa_0' THEN 0 WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 END;
          r_base := r_line.total; r_isr := coalesce(r_line.monto_ret_isr,0); r_retiva := coalesce(r_line.monto_ret_iva,0);
          IF r_iva IS NULL OR (r_line.tasa_iva_aplicada IS NOT NULL AND r_line.tasa_iva_aplicada<>r_iva)
            OR r_base IS NULL OR r_base<0 OR r_isr<0 OR r_retiva<0
            OR r_base::text IN ('NaN','Infinity','-Infinity') OR r_isr::text IN ('NaN','Infinity','-Infinity')
            OR r_retiva::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
          r_gross := r_base+round(r_base*r_iva,2)-r_isr-r_retiva;
          IF r_gross<0 THEN EXIT attribute_receivable; END IF;
          r_bases := r_bases+r_base; r_gross_total := r_gross_total+r_gross;
          r_key := r_line.embarque_id::text;
          r_debts := jsonb_set(r_debts,ARRAY[r_key],to_jsonb(coalesce((r_debts->>r_key)::numeric,0)+r_gross));
        END LOOP;
        -- Never distribute an undocumented tax/rounding residue across shipments.
        IF r_bases<>_invoice.subtotal OR r_gross_total<>_invoice.total THEN EXIT attribute_receivable; END IF;
        FOR r_note IN SELECT n.* FROM public.factura_notas_credito n
          WHERE n.factura_id=_invoice.id AND n.deleted_at IS NULL
            AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
        LOOP
          IF r_note.organization_id IS DISTINCT FROM _org OR jsonb_typeof(r_note.conceptos) IS DISTINCT FROM 'array'
            OR jsonb_array_length(r_note.conceptos)=0 OR r_note.monto IS NULL OR r_note.monto<0
            OR r_note.monto::text IN ('NaN','Infinity','-Infinity')
            OR coalesce(r_note.moneda::text,'') NOT IN ('MXN','USD','EUR') THEN EXIT attribute_receivable; END IF;
          IF r_note.moneda::text<>_factura_moneda AND (
            (r_note.moneda::text<>'MXN' AND (r_note.tipo_cambio IS NULL OR r_note.tipo_cambio<=1
              OR r_note.tipo_cambio::text IN ('NaN','Infinity','-Infinity')))
            OR (_factura_moneda<>'MXN' AND (_factura_tc IS NULL OR _factura_tc<=1
              OR _factura_tc::text IN ('NaN','Infinity','-Infinity')))) THEN EXIT attribute_receivable; END IF;
          r_note_lines := '[]'; r_note_total := 0;
          FOR r_item IN SELECT value FROM jsonb_array_elements(r_note.conceptos)
          LOOP
            IF jsonb_typeof(r_item) IS DISTINCT FROM 'object' THEN EXIT attribute_receivable; END IF;
            FOREACH r_field IN ARRAY ARRAY['cantidad','precio_unitario'] LOOP
              r_value := btrim(r_item->>r_field);
              IF coalesce(jsonb_typeof(r_item->r_field),'null') NOT IN ('number','string')
                OR r_value !~ r_decimal THEN EXIT attribute_receivable; END IF;
            END LOOP;
            IF (r_item->>'cantidad')::numeric<=0 OR (r_item->>'precio_unitario')::numeric<0 THEN EXIT attribute_receivable; END IF;
            r_base := round((r_item->>'cantidad')::numeric*(r_item->>'precio_unitario')::numeric,2);
            r_type := r_item->>'tipo_iva';
            r_iva := CASE r_type WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
              WHEN 'tasa_0' THEN 0 WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 END;
            IF r_iva IS NULL THEN EXIT attribute_receivable; END IF;
            r_isr := 0; r_retiva := 0;
            FOREACH r_field IN ARRAY ARRAY['tasa_iva','tasa_ret_isr','tasa_ret_iva'] LOOP
              IF coalesce(jsonb_typeof(r_item->r_field),'null')='null' THEN CONTINUE; END IF;
              r_value := btrim(r_item->>r_field);
              IF jsonb_typeof(r_item->r_field) NOT IN ('number','string') OR r_value !~ r_decimal THEN EXIT attribute_receivable; END IF;
              r_amount := r_value::numeric;
              IF r_amount<0 THEN EXIT attribute_receivable; END IF;
              IF r_field='tasa_iva' AND r_amount<>r_iva THEN EXIT attribute_receivable; END IF;
              IF r_field='tasa_ret_isr' THEN r_isr:=r_amount; END IF;
              IF r_field='tasa_ret_iva' THEN r_retiva:=r_amount; END IF;
            END LOOP;
            r_gross := r_base+round(r_base*r_iva,2)-round(r_base*r_isr,2)-round(r_base*r_retiva,2);
            IF r_gross<0 THEN EXIT attribute_receivable; END IF;
            r_cf := NULL; r_key := NULL;
            IF lower(btrim(r_item->>'concepto_factura_id')) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
              r_cf := lower(btrim(r_item->>'concepto_factura_id'))::uuid;
            END IF;
            SELECT cf.embarque_id::text INTO r_key FROM public.conceptos_factura cf
              WHERE cf.id=r_cf AND cf.factura_id=_invoice.id AND cf.organization_id=_org
                AND cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
                AND EXISTS (SELECT 1 FROM public.embarques e WHERE e.id=cf.embarque_id
                  AND e.organization_id=_org AND e.deleted_at IS NULL);
            IF r_key IS NULL OR NOT (r_debts ? r_key) THEN EXIT attribute_receivable; END IF;
            r_note_total := r_note_total+r_gross;
            r_note_lines := r_note_lines||jsonb_build_array(jsonb_build_object('shipment',r_key,'gross',r_gross));
          END LOOP;
          -- NC.monto is fiscal gross. Do not rescale base or guess a tax rate.
          IF r_note_total<>r_note.monto THEN EXIT attribute_receivable; END IF;
          r_running := 0; r_previous := 0;
          FOR r_entry IN SELECT value FROM jsonb_array_elements(r_note_lines) LOOP
            r_running := r_running+(r_entry->>'gross')::numeric;
            r_converted := public.nc_convertida_a_moneda_factura(r_running,r_note.moneda::text,
              r_note.tipo_cambio,_factura_moneda,_factura_tc);
            r_key := r_entry->>'shipment';
            r_debts := jsonb_set(r_debts,ARRAY[r_key],to_jsonb((r_debts->>r_key)::numeric-(r_converted-r_previous)));
            r_previous := r_converted;
          END LOOP;
        END LOOP;
        IF EXISTS (SELECT 1 FROM jsonb_each_text(r_debts) d WHERE d.value::numeric<0
          OR d.value IN ('NaN','Infinity','-Infinity')) THEN EXIT attribute_receivable; END IF;
        SELECT sum(d.value::numeric),count(*) FILTER (WHERE d.value::numeric>0)
          INTO r_net_total,r_positive FROM jsonb_each_text(r_debts) d;
        r_amount := coalesce((r_debts->>_embarque_id::text)::numeric,0);
        IF r_net_total IS NULL OR r_balance>r_net_total THEN EXIT attribute_receivable; END IF;
        IF r_amount=0 THEN r_pending:=0;
        ELSIF r_balance=r_net_total THEN r_pending:=r_amount; -- no active collection
        ELSIF r_positive=1 THEN r_pending:=r_balance; -- sole remaining debtor
        END IF; -- otherwise collection has no shipment lineage: unknown, not proration
      END attribute_receivable;
      _pending_total := _pending_total+public.a_mxn(r_pending,_factura_moneda,_tc_doc,_tc_doc);
      IF _pending_total::text IN ('NaN','Infinity','-Infinity') THEN _pending_total:=NULL; END IF;
    EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN
      -- Unknown debt must not invalidate independently verified sale income.
      _pending_total := NULL;
    END receivable_lineage;
    -- Preserve positive line attribution; attributed NC details below reconcile
    -- to the same exact/provisional debit as the headline, including NULLs.
    _invoice_valued := NOT _invoice_bad;
    FOR _line_income IN
      SELECT lower(trim(coalesce(nullif(cf.descripcion,''),'(sin concepto)'))) AS concepto,
             cf.total, cf.embarque_id
      FROM public.conceptos_factura cf
      WHERE cf.factura_id = _invoice.id AND cf.deleted_at IS NULL
        AND (cf.embarque_id = _embarque_id OR cf.embarque_id IS NULL)
    LOOP
      _line_mxn := NULL;
      BEGIN
        IF coalesce(_line_income.total,0)::text IN ('NaN','Infinity','-Infinity') THEN
          _invoice_bad := true;
        END IF;
        IF _invoice_valued AND coalesce(_line_income.total,0)::text
          NOT IN ('NaN','Infinity','-Infinity') THEN
          _line_mxn := public.a_mxn(coalesce(_line_income.total,0)
            * CASE WHEN _line_income.embarque_id = _embarque_id THEN 1::numeric ELSE _factor END,
            _factura_moneda,_tc_doc,_tc_doc);
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range THEN
        _invoice_bad := true; _overflows := _overflows + 1;
      END;
      _detail_rows := _detail_rows || jsonb_build_array(jsonb_build_object(
        'concepto',_line_income.concepto,'real_mxn',_line_mxn));
    END LOOP;
    IF _invoice_bad THEN _invoice_no_value := _invoice_no_value + 1; END IF;
  END LOOP;
  _detail_rows := _detail_rows || coalesce((SELECT jsonb_agg(jsonb_build_object(
    'concepto',n.concepto,'real_mxn',-n.monto_mxn))
    FROM jsonb_to_recordset(_fnc_data) n(concepto text,monto_mxn numeric)),'[]'::jsonb);
  FOR _line_income IN SELECT * FROM jsonb_to_recordset(_detail_rows)
    AS x(concepto text,real_mxn numeric)
  LOOP
    _line_name := _line_income.concepto;
    BEGIN
      _detail_sum := CASE WHEN _detail_data ? _line_name
        THEN (_detail_data->>_line_name)::numeric ELSE 0::numeric END;
      _detail_sum := _detail_sum + _line_income.real_mxn;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _detail_sum := NULL; _income_overflow := true; _overflows := _overflows + 1;
    END;
    _detail_data := jsonb_set(_detail_data,ARRAY[_line_name],coalesce(to_jsonb(_detail_sum),'null'::jsonb));
  END LOOP;
  IF _income_overflow THEN _income_total := NULL; END IF;
  _income_incomplete := _nc_no_base > 0 OR _nc_no_value > 0
    OR _invoice_no_value > 0 OR _proportional > 0 OR _overflows > 0;
  -- Insurance coverage is isolated per policy. Existing supplier cost,
  -- credit-note, debt and detail CTEs below keep their original arithmetic.
  _cov_usd := _tc_usd; _cov_eur := _tc_eur; _cov_org := _org;
  FOR _cov_policy IN SELECT s.* FROM public.seguros_embarque s
    WHERE s.embarque_id = _embarque_id AND s.deleted_at IS NULL
      AND s.proveedor_factura_id IS NOT NULL
    ORDER BY s.id
  LOOP
  -- The reader and existing write trigger use this identical decision block.
  -- B*S/A remains a rational until comparison. No quotient establishes
  -- membership or complete coverage; accounting factors remain unchanged.
  _cov_state := 'sin_atribucion'; _cov_base_mxn := NULL;
  _cov_c := NULL; _cov_n := NULL; _cov_tc := NULL; _cov_full := false;
  <<exact_coverage>>
  BEGIN
    SELECT pf.* INTO _cov_invoice FROM public.proveedor_facturas pf
      WHERE pf.id = _cov_policy.proveedor_factura_id
        AND pf.organization_id = _cov_org
        AND pf.deleted_at IS NULL AND pf.estado::text NOT IN ('Borrador','Cancelada')
        AND COALESCE(pf.estado_aprobacion::text, 'pendiente') <> 'rechazada';
    IF NOT FOUND THEN EXIT exact_coverage; END IF;
    IF _cov_invoice.subtotal IS NULL
      OR _cov_invoice.subtotal::text IN ('NaN','Infinity','-Infinity') THEN
      EXIT exact_coverage;
    END IF;
    IF _cov_invoice.subtotal < 0 THEN EXIT exact_coverage; END IF;
    _cov_p := _cov_policy.prima;
    IF _cov_p IS NULL OR _cov_p::text IN ('NaN','Infinity','-Infinity') THEN
      _cov_state := 'sin_valoracion'; EXIT exact_coverage;
    END IF;
    IF _cov_p < 0 THEN _cov_state := 'sin_valoracion'; EXIT exact_coverage; END IF;
    -- Validate BEFORE arithmetic. PostgreSQL numeric multiplication can silently
    -- round at scale 16383; unsupported intermediate scale is unknown/rejected,
    -- never epsilon or a rounded product. Integer-digit overflow is caught below.
    SELECT coalesce(bool_or(pfc.monto::text IN ('NaN','Infinity','-Infinity')
             OR coalesce(nullif(pfc.cantidad,0),1)::text IN ('NaN','Infinity','-Infinity')
             OR scale(pfc.monto)+scale(coalesce(nullif(pfc.cantidad,0),1)) > 16383),false),
           coalesce(bool_or(coalesce(nullif(pfc.cantidad,0),1) < 0),false)
      INTO _cov_bad, _cov_negative
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
      WHERE pfc.proveedor_factura_id = _cov_invoice.id
        AND cc.deleted_at IS NULL AND cc.organization_id = _cov_org
        AND cc.origen <> 'ajuste_factura_proveedor'
        AND (pfc.monto > 0 OR pfc.monto::text IN ('NaN','Infinity','-Infinity'));
    IF _cov_bad THEN _cov_state := 'sin_valoracion'; EXIT exact_coverage; END IF;
    IF _cov_negative THEN _cov_state := 'asignacion_indeterminada'; EXIT exact_coverage; END IF;
    SELECT coalesce(sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1)),0),
           coalesce(sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1))
             FILTER (WHERE cc.embarque_id = _cov_policy.embarque_id),0)
      INTO _cov_a, _cov_s
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
      WHERE pfc.proveedor_factura_id = _cov_invoice.id
        AND cc.deleted_at IS NULL AND cc.organization_id = _cov_org
        AND cc.origen <> 'ajuste_factura_proveedor' AND pfc.monto > 0;
    IF _cov_a > 0 AND _cov_s > 0 THEN
      -- Cancel identities symbolically before any potentially large product.
      IF _cov_invoice.subtotal >= _cov_a THEN _cov_c := _cov_s;
      ELSIF _cov_s = _cov_a THEN _cov_c := _cov_invoice.subtotal;
      ELSE
        IF scale(_cov_invoice.subtotal)+scale(_cov_s) > 16383 THEN
          _cov_state := 'sin_valoracion'; EXIT exact_coverage;
        END IF;
        _cov_n := _cov_invoice.subtotal * _cov_s;
      END IF;
    ELSIF _cov_a = 0 AND _cov_invoice.embarque_id = _cov_policy.embarque_id THEN
      _cov_c := _cov_invoice.subtotal;
    ELSE EXIT exact_coverage;
    END IF;
    IF _cov_invoice.moneda::text = _cov_policy.moneda::text THEN
      IF _cov_c IS NOT NULL THEN _cov_full := _cov_c >= _cov_p;
      ELSE
        IF scale(_cov_p)+scale(_cov_a) > 16383 THEN
          _cov_state := 'sin_valoracion'; EXIT exact_coverage;
        END IF;
        _cov_full := _cov_n >= _cov_p * _cov_a;
      END IF;
      _cov_state := CASE WHEN _cov_full THEN 'completa' ELSE 'insuficiente' END;
      -- Nominal eligibility needs no FX. Keep the existing separate diagnostic
      -- that a nominally complete link can still have unvalued accounting cost.
      BEGIN
        SELECT t.tc INTO _cov_tc FROM public.tc_para_documento(
          _cov_invoice.fecha_emision,_cov_invoice.moneda::text,_cov_invoice.tipo_cambio_usd,
          CASE WHEN _cov_invoice.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END) t;
        IF _cov_invoice.moneda::text = 'MXN' OR (_cov_tc > 1
          AND _cov_tc::text NOT IN ('NaN','Infinity','-Infinity')) THEN
          _cov_base_mxn := public.a_mxn(coalesce(_cov_c,
            _cov_invoice.subtotal * (_cov_s / nullif(_cov_a,0))),
            _cov_invoice.moneda::text,_cov_tc,_cov_tc);
          IF _cov_base_mxn::text IN ('NaN','Infinity','-Infinity') THEN _cov_base_mxn := NULL; END IF;
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN _cov_base_mxn := NULL;
      END;
      EXIT exact_coverage;
    END IF;
    _cov_state := 'sin_valoracion';
    _cov_fx := CASE WHEN _cov_policy.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END;
    IF _cov_policy.moneda::text <> 'MXN' AND (_cov_fx IS NULL
      OR _cov_fx::text IN ('NaN','Infinity','-Infinity') OR _cov_fx <= 1) THEN EXIT exact_coverage; END IF;
    IF _cov_policy.moneda::text <> 'MXN' AND scale(_cov_p)+scale(_cov_fx) > 16383 THEN EXIT exact_coverage; END IF;
    _cov_r := public.a_mxn(_cov_p,_cov_policy.moneda::text,nullif(_cov_usd,0),nullif(_cov_eur,0));
    IF _cov_r IS NULL OR _cov_r::text IN ('NaN','Infinity','-Infinity') THEN EXIT exact_coverage; END IF;
    -- Premium is stored numeric(14,2); a_mxn foreign output is on the 4-place
    -- grid. Check the precondition rather than silently rely on future schema.
    IF _cov_r <> round(_cov_r,4) THEN EXIT exact_coverage; END IF;
    SELECT t.tc INTO _cov_tc FROM public.tc_para_documento(
      _cov_invoice.fecha_emision,_cov_invoice.moneda::text,_cov_invoice.tipo_cambio_usd,
      CASE WHEN _cov_invoice.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END) t;
    IF _cov_invoice.moneda::text <> 'MXN' AND (_cov_tc IS NULL
      OR _cov_tc::text IN ('NaN','Infinity','-Infinity') OR _cov_tc <= 1) THEN EXIT exact_coverage; END IF;
    IF _cov_c IS NOT NULL THEN
      IF _cov_invoice.moneda::text <> 'MXN' AND scale(_cov_c)+scale(_cov_tc) > 16383 THEN EXIT exact_coverage; END IF;
      _cov_base_mxn := public.a_mxn(_cov_c,_cov_invoice.moneda::text,_cov_tc,_cov_tc);
      IF _cov_base_mxn IS NULL OR _cov_base_mxn::text IN ('NaN','Infinity','-Infinity') THEN EXIT exact_coverage; END IF;
      _cov_full := _cov_base_mxn >= _cov_r;
    ELSIF _cov_invoice.moneda::text = 'MXN' THEN
      IF scale(_cov_r)+scale(_cov_a) > 16383 THEN EXIT exact_coverage; END IF;
      _cov_full := _cov_n >= _cov_r * _cov_a;
      -- This private value is only checked for NULL; no amount is exposed.
      _cov_base_mxn := _cov_invoice.subtotal * (_cov_s / _cov_a);
    ELSIF _cov_invoice.moneda::text IN ('USD','EUR') THEN
      IF scale(_cov_n)+scale(_cov_tc) > 16383
        OR scale(_cov_r)+scale(_cov_a) > 16383 THEN EXIT exact_coverage; END IF;
      -- EXACT inverse of existing round(nonnegative MXN,4), half away from 0.
      -- 20000 is twice the currency grid; it is not a new monetary tolerance.
      _cov_full := _cov_r <= 0 OR 20000 * _cov_n * _cov_tc >= (20000 * _cov_r - 1) * _cov_a;
      _cov_base_mxn := public.a_mxn(_cov_invoice.subtotal * (_cov_s / _cov_a),
        _cov_invoice.moneda::text,_cov_tc,_cov_tc);
    ELSE EXIT exact_coverage;
    END IF;
    _cov_state := CASE WHEN _cov_full THEN 'completa' ELSE 'insuficiente' END;
  EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN
    -- One unrepresentable coverage may not abort all other P&L documents.
    -- The existing writer turns this same unknown state into its coverage error.
    _cov_state := 'sin_valoracion'; _cov_base_mxn := NULL;
  END exact_coverage;
    _cov_data := _cov_data || jsonb_build_array(jsonb_build_object(
      'estado',_cov_state,'base_mxn',_cov_base_mxn));
  END LOOP;
  WITH
  -- P1 (v13.823.274): el presupuesto usa EXCLUSIVAMENTE el T/C congelado del
  -- embarque (misma base que la pestaña Costos). Antes se derivaba del DOF de
  -- ETA/ETD, por lo que el presupuesto cambiaba al mover la ETA.
  cv AS (
    SELECT lower(trim(coalesce(descripcion,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(descripcion,''),'(sin concepto)')) AS etiqueta,
           moneda::text AS moneda, coalesce(total,0)::numeric AS monto,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.conceptos_venta
    WHERE embarque_id = _embarque_id AND deleted_at IS NULL
  ),
  cc AS (
    SELECT lower(trim(coalesce(concepto,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(concepto,''),'(sin concepto)')) AS etiqueta,
           moneda::text AS moneda, coalesce(monto,0)::numeric AS monto,
           proveedor_id, coalesce(proveedor_nombre,'(sin proveedor)') AS proveedor_nombre,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.conceptos_costo
    WHERE embarque_id = _embarque_id AND deleted_at IS NULL
  ),
  seg AS (
    SELECT 'seguro de carga'::text AS concepto, 'Seguro de carga'::text AS etiqueta, moneda::text AS moneda,
           coalesce(prima,0)::numeric AS monto,
           NULL::uuid AS proveedor_id, aseguradora AS proveedor_nombre,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.seguros_embarque s
    WHERE s.embarque_id = _embarque_id AND s.deleted_at IS NULL
      -- An existing link is never replaced with a guessed premium/residual.
      -- Its current coverage is diagnosed below from the same canonical pf.
      AND s.proveedor_factura_id IS NULL
  ),
  -- C29 (v13.823.381): una factura fusionada puede cubrir VARIOS embarques
  -- (`factura_embarques` + `conceptos_factura.embarque_id`). Antes se filtraba
  -- por `facturas.embarque_id`, así que el total completo caía en el embarque
  -- del header y los demás quedaban en cero.
  --
  -- Regla de atribución (sólo lectura; no cambia importes guardados):
  --   * Si la factura tiene líneas etiquetadas con embarque, el factor de este
  --     embarque = (líneas de este embarque) / (líneas etiquetadas). La suma de
  --     los factores de todos los embarques es 1, así que el total no se
  --     duplica ni se infla entre P&L.
  --   * Si NO tiene líneas etiquetadas (facturas legacy), se usa el embarque
  --     del header con factor 1 (comportamiento anterior).
  -- Los importes de nivel factura (nota de crédito y saldo) se reparten con el
  -- MISMO factor: es una asignación proporcional explícita a los importes de
  -- las líneas, no un dato fiscal nuevo.
  f_neto AS (
    SELECT * FROM jsonb_to_recordset(_net_data) AS x(id uuid,moneda text,estado text,
      tc_doc numeric,monto numeric,monto_mxn numeric)
  ),
  -- Audit 124/130: allocations and fiscal lines are two representations of
  -- the same expense. Allocations define membership; the header is a fallback
  -- only when there are no active, non-budget-adjustment allocations.
  pf_cand AS (
    SELECT pf.id, pf.proveedor_id, coalesce(pf.proveedor_nombre,'(sin proveedor)') AS proveedor_nombre,
           pf.embarque_id, pf.total, pf.subtotal::numeric AS base_gravable,
           pf.moneda::text AS moneda, pf.estado::text AS estado,
           (SELECT t.tc FROM public.tc_para_documento(pf.fecha_emision, pf.moneda::text,
             pf.tipo_cambio_usd, CASE WHEN pf.moneda::text = 'EUR' THEN _tc_eur ELSE _tc_usd END) t) AS tc_doc
    FROM public.proveedor_facturas pf
    WHERE pf.deleted_at IS NULL AND pf.organization_id = _org
      AND pf.estado::text NOT IN ('Borrador','Cancelada')
      AND COALESCE(pf.estado_aprobacion::text, 'pendiente') <> 'rechazada'
      AND (pf.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id = pf.id AND cc.embarque_id = _embarque_id
          AND cc.deleted_at IS NULL AND cc.origen <> 'ajuste_factura_proveedor'))
  ),
  pf_asignaciones AS (
    SELECT pfc.proveedor_factura_id AS factura_id, cc.embarque_id,
           lower(trim(coalesce(nullif(pfc.descripcion,''),cc.concepto,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(pfc.descripcion,''),nullif(cc.concepto,''),'(sin concepto)')) AS etiqueta,
           pfc.monto * coalesce(nullif(pfc.cantidad,0),1) AS monto,
           coalesce(nullif(pfc.cantidad,0),1) AS cantidad_efectiva
    FROM public.proveedor_facturas_conceptos pfc
    JOIN pf_cand pf ON pf.id = pfc.proveedor_factura_id
    JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
    WHERE cc.deleted_at IS NULL AND cc.organization_id = _org
      AND cc.origen <> 'ajuste_factura_proveedor'
      AND pfc.monto > 0
  ),
  pf_reparto AS (
    SELECT pf.*,
           coalesce((SELECT sum(a.monto) FROM pf_asignaciones a WHERE a.factura_id = pf.id),0) AS asignado,
           coalesce((SELECT sum(a.monto) FROM pf_asignaciones a WHERE a.factura_id = pf.id
             AND a.embarque_id = _embarque_id),0) AS asignado_embarque
    FROM pf_cand pf
  ),
  -- Partial allocation is not permission to expand it. Unassigned residue
  -- remains unassigned, even with an inbox/header origin, and qualifies profit.
  -- A fiscal edit can reduce the invoice below its preserved allocations. Cap
  -- that provisional split proportionally so cost/credit/debt never exceed the
  -- document, without mutating links or treating the distribution as complete.
  pf AS (
    SELECT p.*, CASE WHEN asignado > 0 THEN asignado_embarque / greatest(base_gravable,asignado)
                    WHEN embarque_id = _embarque_id THEN 1::numeric ELSE 0::numeric END AS factor
    FROM pf_reparto p
    WHERE asignado_embarque > 0 OR (asignado = 0 AND embarque_id = _embarque_id)
  ),
  -- Coverage decisions are exact and guarded above, independent of rounded
  -- accounting factors. Aggregate diagnostics retain their existing contract.
  seg_cobertura AS (
    SELECT * FROM jsonb_to_recordset(_cov_data) AS x(estado text,base_mxn numeric)
  ),
  pnc AS (
    -- Expense base is explicit, not gross credit / a guessed tax rate.
    -- Legacy credits without base remain unvalued and qualify the result.
    SELECT n.proveedor_factura_id,
           public.monto_pago_en_moneda_factura(n.subtotal, n.moneda::text, n.tipo_cambio, pf.moneda)
             * pf.factor AS base,
           CASE WHEN n.moneda::text = 'MXN' THEN n.subtotal
                WHEN n.tipo_cambio_mxn > 0 THEN n.subtotal * n.tipo_cambio_mxn END * pf.factor AS base_mxn,
           pf.moneda
    FROM public.proveedor_notas_credito n JOIN pf ON pf.id = n.proveedor_factura_id
    WHERE n.deleted_at IS NULL AND n.estado::text = 'Aplicada'
  ),
  pf_neto AS (
    SELECT pf.id, pf.proveedor_id, pf.proveedor_nombre, pf.moneda, pf.estado, pf.tc_doc,
           pf.base_gravable * pf.factor
             - coalesce((SELECT sum(base) FROM pnc WHERE proveedor_factura_id = pf.id),0) AS monto,
           public.a_mxn(pf.base_gravable * pf.factor, pf.moneda, pf.tc_doc, pf.tc_doc)
             - coalesce((SELECT sum(base_mxn) FROM pnc WHERE proveedor_factura_id = pf.id),0) AS monto_mxn
    FROM pf
  ),
  pf_saldo AS (
    SELECT pf.id, pf.moneda, pf.estado, pf.tc_doc,
           GREATEST(pf.total
             - coalesce((SELECT sum(public.monto_pago_en_moneda_factura(n.monto, n.moneda::text, n.tipo_cambio, pf.moneda))
                 FROM public.proveedor_notas_credito n WHERE n.proveedor_factura_id = pf.id
                   AND n.deleted_at IS NULL AND n.estado::text = 'Aplicada'),0)
             - coalesce((SELECT sum(pp.monto_en_moneda_factura) FROM public.pagos_proveedor pp
                 WHERE pp.proveedor_factura_id = pf.id AND pp.deleted_at IS NULL),0), 0) * pf.factor AS saldo
    FROM pf
  ),
  pf_detalle AS (
    -- Allocated lines replace fiscal lines, and never include budget adjustments.
    -- Apply the same cap as the headline; partial allocations are not expanded.
    SELECT pf.id, a.concepto, a.etiqueta, pf.moneda, pf.tc_doc,
           a.monto * pf.base_gravable / greatest(pf.base_gravable,pf.asignado) AS monto
    FROM pf JOIN pf_asignaciones a ON a.factura_id = pf.id
    WHERE a.embarque_id = _embarque_id
    UNION ALL
    -- Fiscal monto is a unit amount: quantity is applied exactly once.
    SELECT pf.id, lower(trim(coalesce(nullif(pfc.descripcion,''),'(sin concepto)'))),
           trim(coalesce(nullif(pfc.descripcion,''),'(sin concepto)')),
           pf.moneda, pf.tc_doc, pfc.monto * coalesce(nullif(pfc.cantidad,0),1)
    FROM pf JOIN public.proveedor_facturas_conceptos pfc ON pfc.proveedor_factura_id = pf.id
    WHERE pf.asignado = 0 AND pfc.concepto_costo_id IS NULL
    UNION ALL
    -- Reconcile missing/partial fiscal detail explicitly to the document base.
    SELECT pf.id, '(factura completa / base sin detalle)'::text, '(factura completa / base sin detalle)'::text, pf.moneda, pf.tc_doc,
           pf.base_gravable - coalesce((SELECT sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1))
             FROM public.proveedor_facturas_conceptos pfc
             WHERE pfc.proveedor_factura_id = pf.id AND pfc.concepto_costo_id IS NULL),0)
    FROM pf WHERE pf.asignado = 0
  ),
  -- Audit 129: a premium or an unrelated invoice cannot document an active
  -- operational concept. Only its explicit positive effective allocation to a
  -- current canonical supplier invoice establishes documentary presence.
  -- This does not compare the invoiced amount with the budget or alter 124/130.
  cc_documentacion AS (
    SELECT EXISTS (
      SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      JOIN pf ON pf.id = pfc.proveedor_factura_id
      WHERE pfc.concepto_costo_id = c.id AND pfc.monto > 0
        AND pfc.monto * coalesce(nullif(pfc.cantidad,0),1) > 0
    ) AS documentado
    FROM public.conceptos_costo c
    WHERE c.embarque_id = _embarque_id AND c.organization_id = _org
      AND c.deleted_at IS NULL AND c.origen <> 'ajuste_factura_proveedor'
  ),
  estado_costos AS (
    SELECT CASE WHEN (NOT EXISTS (SELECT 1 FROM pf) AND NOT EXISTS (SELECT 1 FROM seg))
      OR EXISTS (SELECT 1 FROM cc_documentacion WHERE NOT documentado)
      OR EXISTS (SELECT 1 FROM pnc WHERE base IS NULL OR base_mxn IS NULL)
      OR EXISTS (SELECT 1 FROM pf WHERE asignado > 0 AND abs(base_gravable - asignado) > 0.01)
      OR EXISTS (SELECT 1 FROM pf WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      OR EXISTS (SELECT 1 FROM seg WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      OR EXISTS (SELECT 1 FROM seg_cobertura WHERE estado <> 'completa' OR base_mxn IS NULL)
      THEN 'incompleto' ELSE 'completo' END AS estado
  ),
  totales AS (
    SELECT
      _income_total AS venta_real_mxn,
      (SELECT coalesce(sum(monto_mxn),0) FROM pf_neto)
        + (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM seg) AS costo_real_mxn
  )
  SELECT jsonb_build_object(
    'embarque_id', _embarque_id,
    'tipo_cambio_usd', _tc_usd,
    'tipo_cambio_eur', _tc_eur,
    'estado_costos', (SELECT estado FROM estado_costos),
    'estado_ingresos', CASE WHEN _income_incomplete THEN 'incompleto' ELSE 'completo' END,
    'ingresos_documentacion', jsonb_build_object(
      'evaluada',true,'facturas',_invoice_count,'notas_credito_activas',_active_nc,
      'notas_credito_sin_base',_nc_no_base,'notas_credito_sin_valoracion',_nc_no_value,
      'facturas_sin_valoracion',_invoice_no_value,'repartos_provisionales',_proportional,
      'desbordamientos',_overflows
    ),
    -- Aggregate presence only; no guessed links, budget equality or identities.
    'costos_documentacion', jsonb_build_object(
      'evaluada', true,
      'conceptos', (SELECT count(*) FROM cc_documentacion),
      'documentados', (SELECT count(*) FROM cc_documentacion WHERE documentado),
      'sin_documentar', (SELECT count(*) FROM cc_documentacion WHERE NOT documentado)
    ),
    -- Additive aggregate only: no new invoice/policy identities or candidates.
    'seguros_cobertura', jsonb_build_object(
      'evaluada', true,
      'vinculados', (SELECT count(*) FROM seg_cobertura),
      'completos', (SELECT count(*) FROM seg_cobertura WHERE estado = 'completa'),
      'inconsistentes', (SELECT count(*) FROM seg_cobertura WHERE estado <> 'completa'),
      'sin_atribucion', (SELECT count(*) FROM seg_cobertura WHERE estado = 'sin_atribucion'),
      'asignacion_indeterminada', (SELECT count(*) FROM seg_cobertura WHERE estado = 'asignacion_indeterminada'),
      'sin_valoracion', (SELECT count(*) FROM seg_cobertura WHERE estado = 'sin_valoracion'),
      'insuficientes', (SELECT count(*) FROM seg_cobertura WHERE estado = 'insuficiente')
    ),
    'notas_credito_sin_base', (SELECT count(*) FROM pnc WHERE base IS NULL OR base_mxn IS NULL),
    'costo_sin_asignar_mxn', (SELECT coalesce(sum(public.a_mxn(greatest(base_gravable-asignado,0), moneda,tc_doc,tc_doc)),0) FROM pf WHERE asignado > 0),
    'facturas_sobreasignadas', (SELECT count(*) FROM pf WHERE asignado > base_gravable + 0.01),
    'costo_sobreasignado_mxn', (SELECT coalesce(sum(public.a_mxn(greatest(asignado-base_gravable,0), moneda,tc_doc,tc_doc)),0) FROM pf WHERE asignado > 0),
    'tc_por_documento', true,
    'excluidos_sin_tc', (
      (SELECT count(*) FROM cv WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM cc WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM f_neto WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM pf_neto WHERE moneda <> 'MXN' AND tc_doc IS NULL)
    ),
    'venta', jsonb_build_object(
      'presupuestada_mxn', (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM cv),
      'real_mxn', t.venta_real_mxn,
      'pdte_cobro_mxn', _pending_total
    ),
    'costo', jsonb_build_object(
      'presupuestado_mxn', (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM cc),
      'real_mxn', t.costo_real_mxn,
      'pdte_pago_mxn', (SELECT coalesce(sum(public.a_mxn(saldo, moneda, tc_doc, tc_doc)),0)
                         FROM pf_saldo)
    ),
    'utilidad_mxn', NULL,
    'por_concepto', (
      SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY x.real_mxn DESC NULLS LAST, x.presupuestada_mxn DESC), '[]'::jsonb) FROM (
        SELECT coalesce(max(etiqueta), concepto) AS concepto,
               coalesce(sum(presup),0) AS presupuestada_mxn,
               CASE WHEN count(*) FILTER (WHERE real IS NULL)>0 THEN NULL
                 ELSE coalesce(sum(real),0) END AS real_mxn
        FROM (
          SELECT concepto, etiqueta,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup,
                 0::numeric AS real FROM cv
          UNION ALL
          SELECT d.key, NULL::text, 0::numeric, (d.value #>> '{}')::numeric
          FROM jsonb_each(_detail_data) d
        ) u GROUP BY concepto
      ) x
    ),
    'por_concepto_costo', (
      SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY (x.presupuestado_mxn + x.real_mxn) DESC), '[]'::jsonb) FROM (
        SELECT coalesce(max(etiqueta), concepto) AS concepto,
               coalesce(sum(presup),0) AS presupuestado_mxn,
               coalesce(sum(real),0) AS real_mxn
        FROM (
          SELECT concepto, etiqueta,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup,
                 0::numeric AS real FROM cc
          UNION ALL
          SELECT concepto, etiqueta, 0::numeric, public.a_mxn(monto, moneda, tc_doc, tc_doc)
          FROM pf_detalle WHERE monto <> 0
          UNION ALL
          SELECT '(nota de crédito proveedor)'::text, '(nota de crédito proveedor)'::text, 0::numeric,
                 -pnc.base_mxn
          FROM pnc JOIN pf ON pf.id = pnc.proveedor_factura_id
          UNION ALL
          SELECT concepto, etiqueta, 0::numeric,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc)
          FROM seg
        ) u GROUP BY concepto
      ) x
    ),
    'por_proveedor', (
      SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) FROM (
        SELECT u.proveedor_id, coalesce(max(p.nombre), max(u.proveedor_nombre)) AS proveedor_nombre,
               coalesce(sum(presup_mxn),0) AS presupuestado_mxn,
               coalesce(sum(real_mxn),0) AS real_mxn,
               coalesce(sum(facturas_count),0) AS facturas_count
        FROM (
          SELECT proveedor_id, proveedor_nombre,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup_mxn,
                 0::numeric AS real_mxn, 0 AS facturas_count, false AS es_seguro FROM cc
          UNION ALL SELECT proveedor_id, proveedor_nombre, 0::numeric,
                 monto_mxn, 1, false FROM pf_neto
          UNION ALL SELECT proveedor_id, proveedor_nombre, 0::numeric,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc), 1, true FROM seg
        ) u LEFT JOIN public.proveedores p
          ON p.id = u.proveedor_id AND p.organization_id = _org AND p.deleted_at IS NULL
        GROUP BY u.proveedor_id, CASE WHEN u.proveedor_id IS NULL THEN u.proveedor_nombre END, u.es_seguro
      ) x
    )
  ) INTO _base FROM totales t;
  BEGIN
    IF NOT _income_incomplete AND _base->>'estado_costos' = 'completo' THEN
      _net := round((_base#>>'{venta,real_mxn}')::numeric - (_base#>>'{costo,real_mxn}')::numeric,2);
      _base := _base || jsonb_build_object('utilidad_mxn',_net,'margen_real_pct',
        CASE WHEN (_base#>>'{venta,real_mxn}')::numeric > 0
          THEN _net / (_base#>>'{venta,real_mxn}')::numeric * 100 ELSE NULL END);
    ELSE
      _base := _base || jsonb_build_object('margen_real_pct',NULL);
    END IF;
  EXCEPTION WHEN numeric_value_out_of_range THEN
    _base := _base || jsonb_build_object('utilidad_mxn',NULL,'margen_real_pct',NULL,
      'estado_ingresos','incompleto');
    _base := jsonb_set(_base,'{ingresos_documentacion,desbordamientos}',to_jsonb(_overflows+1));
  END;
  RETURN _base;
END;
$_$;
