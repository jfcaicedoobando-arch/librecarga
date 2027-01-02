-- Proyección contable de la aprobación humana. Los ids, importes y tipos de
-- cambio permanecen en sus registros originales. El presupuesto sustituido se
-- omite por id, aunque coincidan otros costos por concepto, proveedor o monto.
CREATE VIEW mcp_privado.costos_atribuidos AS
 SELECT c.id,c.organization_id,c.embarque_id,c.embarque_id AS embarque_original,
   c.concepto,c.monto,c.moneda,c.proveedor_id,c.proveedor_nombre,c.deleted_at,c.origen,
   e.tipo_cambio_usd AS tc_usd_original,e.tipo_cambio_eur AS tc_eur_original,
   coalesce(e.eta,e.etd,e.created_at::date) AS fecha_original,
   NULL::uuid AS factura_atribuida
 FROM public.conceptos_costo c
 JOIN public.embarques e ON e.id=c.embarque_id AND e.organization_id=c.organization_id
 WHERE NOT EXISTS (
   SELECT FROM mcp_privado.consolidacion_costos m
   WHERE m.costo_origen=c.id AND m.organization_id=c.organization_id AND m.origen=c.embarque_id
 ) AND NOT EXISTS (
   SELECT FROM mcp_privado.consolidacion_costos m
   WHERE m.costo_destino=c.id AND m.organization_id=c.organization_id AND m.destino=c.embarque_id
 )
 UNION ALL
 SELECT c.id,c.organization_id,m.destino,c.embarque_id,
   c.concepto,c.monto,c.moneda,c.proveedor_id,c.proveedor_nombre,c.deleted_at,c.origen,
   e.tipo_cambio_usd,e.tipo_cambio_eur,coalesce(e.eta,e.etd,e.created_at::date),m.proveedor_factura_id
 FROM mcp_privado.consolidacion_costos m
 JOIN public.conceptos_costo c ON c.id=m.costo_origen AND c.embarque_id=m.origen
   AND c.organization_id=m.organization_id
 JOIN public.embarques e ON e.id=c.embarque_id AND e.organization_id=c.organization_id;
REVOKE ALL ON mcp_privado.costos_atribuidos FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Los lectores directos del antecedente conservan su historia. Los agregados
-- usan la atribución efectiva y mantienen las firmas y permisos existentes.
CREATE OR REPLACE FUNCTION public.pnl_financiero_embarque(_embarque_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    FOR _note IN SELECT n.*,mcp_privado.conceptos_nc(n) AS imputacion FROM public.factura_notas_credito n
      WHERE n.factura_id = _invoice.id AND n.deleted_at IS NULL
        AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
    LOOP
      _active_nc := _active_nc + 1; _nc_count := _nc_count + 1;
      _nc_conceptos := _note.imputacion;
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
        FOR r_note IN SELECT n.*,mcp_privado.conceptos_nc(n) AS imputacion FROM public.factura_notas_credito n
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
          FOR r_item IN SELECT value FROM jsonb_array_elements(r_note.imputacion)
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
           CASE WHEN moneda = 'EUR' THEN NULLIF(tc_eur_original,0) ELSE NULLIF(tc_usd_original,0) END AS tc_doc
    FROM mcp_privado.costos_atribuidos
    WHERE organization_id = _org AND (_embarque_id IN (embarque_id,embarque_original)) AND deleted_at IS NULL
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
             pf.tipo_cambio_usd, CASE WHEN fuente.id IS NULL
               THEN CASE WHEN pf.moneda = 'EUR' THEN _tc_eur ELSE _tc_usd END
               ELSE CASE WHEN pf.moneda = 'EUR' THEN fuente.tipo_cambio_eur ELSE fuente.tipo_cambio_usd END END) t) AS tc_doc
    FROM public.proveedor_facturas pf
    LEFT JOIN public.embarques fuente ON fuente.id=pf.embarque_id AND fuente.organization_id=_org
      AND EXISTS(SELECT FROM mcp_privado.consolidacion_costos m WHERE m.organization_id=_org
        AND m.destino=_embarque_id AND m.origen=fuente.id AND m.proveedor_factura_id=pf.id)
    WHERE pf.deleted_at IS NULL AND pf.organization_id = _org
      AND pf.estado::text NOT IN ('Borrador','Cancelada')
      AND COALESCE(pf.estado_aprobacion::text, 'pendiente') <> 'rechazada'
      AND (pf.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        JOIN mcp_privado.costos_atribuidos cc ON cc.id=pfc.concepto_costo_id AND cc.organization_id=_org
        WHERE pfc.proveedor_factura_id = pf.id AND _embarque_id IN (cc.embarque_id,cc.embarque_original)
          AND (cc.factura_atribuida IS NULL OR cc.factura_atribuida=pf.id)
          AND cc.deleted_at IS NULL AND cc.origen <> 'ajuste_factura_proveedor'))
  ),
  pf_asignaciones AS (
    SELECT pfc.proveedor_factura_id AS factura_id,
           CASE WHEN cc.embarque_original=_embarque_id THEN _embarque_id ELSE cc.embarque_id END AS embarque_id,
           lower(trim(coalesce(nullif(pfc.descripcion,''),cc.concepto,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(pfc.descripcion,''),nullif(cc.concepto,''),'(sin concepto)')) AS etiqueta,
           pfc.monto * coalesce(nullif(pfc.cantidad,0),1) AS monto,
           coalesce(nullif(pfc.cantidad,0),1) AS cantidad_efectiva
    FROM public.proveedor_facturas_conceptos pfc
    JOIN pf_cand pf ON pf.id = pfc.proveedor_factura_id
    JOIN mcp_privado.costos_atribuidos cc ON cc.id=pfc.concepto_costo_id
      AND (cc.factura_atribuida IS NULL OR cc.factura_atribuida=pf.id)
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
    FROM mcp_privado.costos_atribuidos c
    WHERE _embarque_id IN (c.embarque_id,c.embarque_original) AND c.organization_id = _org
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.profit_por_embarque()
 RETURNS TABLE(embarque_id uuid, venta_mxn numeric, costo_mxn numeric, venta_mxn_from_usd numeric, costo_mxn_from_usd numeric, venta_mxn_from_eur numeric, costo_mxn_from_eur numeric, venta_mxn_native numeric, costo_mxn_native numeric, venta_usd numeric, costo_usd numeric, tipo_cambio_usd numeric, tipo_cambio_eur numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH orgs AS (
    SELECT current_user_org_id() AS org,
           has_role(auth.uid(), 'super_admin'::app_role) AS is_super
  ),
  facturada AS (
    SELECT v.embarque_id,
      SUM(v.venta_doc) FILTER (WHERE v.moneda = 'USD') AS venta_usd_raw,
      SUM(v.venta_doc) FILTER (WHERE v.moneda = 'EUR') AS venta_eur_raw,
      SUM(v.venta_doc) FILTER (WHERE v.moneda = 'MXN') AS venta_mxn_raw,
      SUM(v.venta_mxn) FILTER (WHERE v.moneda = 'USD') AS venta_usd_mxn,
      SUM(v.venta_mxn) FILTER (WHERE v.moneda = 'EUR') AS venta_eur_mxn
    FROM public._venta_facturada_por_embarque(public.org_scope()) v
    GROUP BY v.embarque_id
  ),
  pactada AS (
    SELECT cv.embarque_id,
      SUM(cv.total) FILTER (WHERE cv.moneda::text = 'USD') AS venta_usd_raw,
      SUM(cv.total) FILTER (WHERE cv.moneda::text = 'EUR') AS venta_eur_raw,
      SUM(cv.total) FILTER (WHERE cv.moneda::text = 'MXN') AS venta_mxn_raw,
      SUM(cv.total * COALESCE(e1.tipo_cambio_usd, 0)) FILTER (WHERE cv.moneda::text = 'USD') AS venta_usd_mxn,
      SUM(cv.total * COALESCE(e1.tipo_cambio_eur, 0)) FILTER (WHERE cv.moneda::text = 'EUR') AS venta_eur_mxn
    FROM conceptos_venta cv
    JOIN embarques e1 ON e1.id = cv.embarque_id
    WHERE cv.deleted_at IS NULL
      AND e1.organization_id = public.org_scope()
      AND NOT EXISTS (SELECT 1 FROM facturada f WHERE f.embarque_id = cv.embarque_id)
    GROUP BY cv.embarque_id
  ),
  ventas AS (
    SELECT * FROM facturada
    UNION ALL
    SELECT * FROM pactada
  ),
  costos AS (
    SELECT
      cc.embarque_id,
      SUM(CASE WHEN cc.moneda = 'USD' THEN cc.monto ELSE 0 END) AS costo_usd_raw,
      SUM(CASE WHEN cc.moneda = 'EUR' THEN cc.monto ELSE 0 END) AS costo_eur_raw,
      SUM(CASE WHEN cc.moneda = 'MXN' THEN cc.monto ELSE 0 END) AS costo_mxn_raw,
      SUM(CASE WHEN cc.moneda = 'USD' THEN cc.monto * COALESCE(cc.tc_usd_original,0) ELSE 0 END) AS costo_usd_mxn,
      SUM(CASE WHEN cc.moneda = 'EUR' THEN cc.monto * COALESCE(cc.tc_eur_original,0) ELSE 0 END) AS costo_eur_mxn
    FROM mcp_privado.costos_atribuidos cc
    JOIN embarques e0 ON e0.id=cc.embarque_original AND e0.organization_id=cc.organization_id
      AND cc.organization_id=public.org_scope()
    CROSS JOIN orgs
    WHERE cc.deleted_at IS NULL
      AND (orgs.is_super OR e0.organization_id = orgs.org)
    GROUP BY cc.embarque_id
  )
  SELECT
    e.id AS embarque_id,
    COALESCE(v.venta_usd_mxn, 0) + COALESCE(v.venta_eur_mxn, 0) + COALESCE(v.venta_mxn_raw, 0) AS venta_mxn,
    COALESCE(c.costo_usd_mxn,0) + COALESCE(c.costo_eur_mxn,0) + COALESCE(c.costo_mxn_raw,0) AS costo_mxn,
    COALESCE(v.venta_usd_mxn, 0) AS venta_mxn_from_usd,
    COALESCE(c.costo_usd_mxn,0) AS costo_mxn_from_usd,
    COALESCE(v.venta_eur_mxn, 0) AS venta_mxn_from_eur,
    COALESCE(c.costo_eur_mxn,0) AS costo_mxn_from_eur,
    COALESCE(v.venta_mxn_raw, 0) AS venta_mxn_native,
    COALESCE(c.costo_mxn_raw, 0) AS costo_mxn_native,
    COALESCE(v.venta_usd_raw, 0) AS venta_usd,
    COALESCE(c.costo_usd_raw, 0) AS costo_usd,
    COALESCE(e.tipo_cambio_usd, 0) AS tipo_cambio_usd,
    COALESCE(e.tipo_cambio_eur, 0) AS tipo_cambio_eur
  FROM embarques e
  LEFT JOIN ventas v ON v.embarque_id = e.id
  LEFT JOIN costos c ON c.embarque_id = e.id
  WHERE e.deleted_at IS NULL
    AND (e.organization_id = public.org_scope()) AND NOT EXISTS (SELECT FROM public.embarque_consolidaciones v WHERE v.organization_id=e.organization_id AND v.origen=e.id)
    AND (
      COALESCE(v.venta_usd_raw, 0) > 0 OR COALESCE(v.venta_eur_raw, 0) > 0 OR COALESCE(v.venta_mxn_raw, 0) > 0
      OR COALESCE(c.costo_usd_raw, 0) > 0 OR COALESCE(c.costo_eur_raw, 0) > 0 OR COALESCE(c.costo_mxn_raw, 0) > 0
    );
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.profit_por_cliente(_fecha_desde date DEFAULT NULL::date, _fecha_hasta date DEFAULT NULL::date, _modo text DEFAULT NULL::text, _cliente_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(cliente_id uuid, cliente_nombre text, total_embarques bigint, venta_usd numeric, costo_usd numeric, venta_mxn numeric, costo_mxn numeric, embarques_sin_tc bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid := public.org_scope();
  v_global_role text;
  v_org_role text;
  v_effective_role text;
BEGIN
  -- No new service bypass: the existing no-UID/no-scope call remains empty.
  IF v_uid IS NULL THEN
    IF current_setting('role', true) = 'service_role' AND v_org IS NULL THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'LC_PROFIT_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  -- Exact global role, with the existing get_user_context priority. Do not use
  -- has_role: its hierarchy must not add roles to this financial allowlist.
  SELECT ur.role::text INTO v_global_role
  FROM public.user_roles ur
  WHERE ur.user_id = v_uid
  ORDER BY CASE ur.role::text
    WHEN 'super_admin' THEN 1 WHEN 'admin_org' THEN 2 WHEN 'admin' THEN 3
    WHEN 'gerente_operaciones' THEN 4 WHEN 'contador' THEN 5 WHEN 'tesorero' THEN 6
    WHEN 'ejecutivo_pricing' THEN 7 WHEN 'coordinador_logistico' THEN 8
    WHEN 'operador' THEN 9 WHEN 'vendedor' THEN 10 WHEN 'customer_service' THEN 11
    WHEN 'viewer' THEN 12 WHEN 'cliente' THEN 13 ELSE 99
  END, ur.role::text
  LIMIT 1;

  IF v_global_role = 'super_admin' THEN
    -- A platform role is never a cross-tenant financial scope.
    IF v_org IS NULL THEN
      RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.organizations o
                   WHERE o.id = v_org AND o.activo IS TRUE) THEN
      RAISE EXCEPTION 'LC_PROFIT_ORG_REQUIRED' USING ERRCODE = '42501';
    END IF;
    v_effective_role := v_global_role;
  ELSE
    -- Membership has no active/status column. Present membership in an active
    -- organization is required; a global role cannot revive a missing member.
    SELECT om.role::text INTO v_org_role
    FROM public.organization_members om
    JOIN public.organizations o ON o.id = om.organization_id
    WHERE om.user_id = v_uid AND om.organization_id = v_org
      AND o.activo IS TRUE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_PROFIT_MEMBERSHIP_REQUIRED' USING ERRCODE = '42501';
    END IF;
    -- Match UI precedence only inside this tenant. A legacy tenant super_admin
    -- is not a platform grant; NULL is defensive (role is currently NOT NULL).
    v_effective_role := COALESCE(NULLIF(v_org_role, 'super_admin'), v_global_role);
  END IF;

  IF v_effective_role IS NULL OR NOT (v_effective_role = ANY (ARRAY[
    'admin', 'admin_org', 'super_admin', 'ejecutivo_pricing', 'contador',
    'tesorero', 'gerente_operaciones', 'gerente_comercial', 'gerente_visor',
    'auxiliar_contable'
  ]::text[])) THEN
    RAISE EXCEPTION 'LC_PROFIT_ROLE_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      e.id,
      e.cliente_id,
      e.cliente_nombre,
      COALESCE(
        NULLIF(e.tipo_cambio_usd, 0),
        (SELECT d.usd_mxn FROM public.tc_dof_vigente(COALESCE(e.eta, e.etd, e.created_at::date)) d)
      ) AS tc_usd,
      COALESCE(
        NULLIF(e.tipo_cambio_eur, 0),
        (SELECT d.eur_mxn FROM public.tc_dof_vigente(COALESCE(e.eta, e.etd, e.created_at::date)) d)
      ) AS tc_eur
    FROM public.embarques e
    CROSS JOIN LATERAL (SELECT public._fecha_entrega_efectiva(e.id,e.organization_id) AS fecha) entrega
    WHERE e.deleted_at IS NULL
      -- AUD-ANALISIS-1: alineado con Utilidad/Tablero/Cierre.
      AND e.estado NOT IN ('Cotización'::estado_embarque, 'Borrador'::estado_embarque, 'Cancelado'::estado_embarque)
      AND (_fecha_desde IS NULL OR entrega.fecha >= _fecha_desde)
      AND (_fecha_hasta IS NULL OR entrega.fecha <= _fecha_hasta)
      AND (_modo IS NULL OR e.modo::text = _modo)
      AND (_cliente_id IS NULL OR e.cliente_id = _cliente_id)
      AND (e.organization_id = v_org)
      AND NOT EXISTS (
        SELECT FROM public.embarque_consolidaciones c
        WHERE c.organization_id=e.organization_id AND c.origen=e.id AND c.solicitud IS NULL
      )
  ),
  ventas AS (
    SELECT v.embarque_id, SUM(v.venta_mxn) AS venta_mxn,
      COUNT(*) FILTER (WHERE v.venta_mxn IS NULL) AS venta_sin_tc
    FROM public._venta_facturada_por_embarque(v_org) v
    JOIN base b ON b.id = v.embarque_id
    GROUP BY v.embarque_id
  ),
  ncs AS (SELECT NULL::uuid AS embarque_id, 0::numeric AS nc_mxn WHERE false),
  costos AS (
    SELECT
      cc.embarque_id,
      SUM(valuado.monto_mxn) AS costo_mxn,
      COUNT(*) FILTER (WHERE valuado.monto_mxn IS NULL) AS costo_sin_tc
    FROM mcp_privado.costos_atribuidos cc
    JOIN base b ON b.id = cc.embarque_id
    CROSS JOIN LATERAL (
      SELECT public.a_mxn(cc.monto,cc.moneda::text,
        CASE WHEN cc.embarque_original=b.id THEN b.tc_usd ELSE
          coalesce(nullif(cc.tc_usd_original,0),(SELECT d.usd_mxn FROM public.tc_dof_vigente(cc.fecha_original) d)) END,
        CASE WHEN cc.embarque_original=b.id THEN b.tc_eur ELSE
          coalesce(nullif(cc.tc_eur_original,0),(SELECT d.eur_mxn FROM public.tc_dof_vigente(cc.fecha_original) d)) END
      ) monto_mxn
    ) valuado
    WHERE cc.deleted_at IS NULL AND cc.organization_id=v_org
    GROUP BY cc.embarque_id
  ),
  neto AS (
    SELECT
      b.id, b.cliente_id, b.cliente_nombre, b.tc_usd,
      GREATEST(COALESCE(v.venta_mxn, 0) - COALESCE(nc.nc_mxn, 0), 0) AS venta_mxn,
      COALESCE(c.costo_mxn, 0) AS costo_mxn,
      COALESCE(v.venta_sin_tc, 0) AS venta_sin_tc,
      COALESCE(c.costo_sin_tc, 0) AS costo_sin_tc
    FROM base b
    LEFT JOIN ventas v ON v.embarque_id = b.id
    LEFT JOIN costos c ON c.embarque_id = b.id
    LEFT JOIN ncs   nc ON nc.embarque_id = b.id
  )
  SELECT
    n.cliente_id,
    MAX(n.cliente_nombre) AS cliente_nombre,
    COUNT(DISTINCT n.id) AS total_embarques,
    COALESCE(SUM(CASE WHEN COALESCE(n.tc_usd, 0) > 0 THEN round(n.venta_mxn / n.tc_usd, 4) END), 0) AS venta_usd,
    COALESCE(SUM(CASE WHEN COALESCE(n.tc_usd, 0) > 0 THEN round(n.costo_mxn / n.tc_usd, 4) END), 0) AS costo_usd,
    COALESCE(SUM(n.venta_mxn), 0) AS venta_mxn,
    COALESCE(SUM(n.costo_mxn), 0) AS costo_mxn,
    COUNT(DISTINCT n.id) FILTER (
      WHERE COALESCE(n.tc_usd, 0) <= 0 OR n.venta_sin_tc > 0 OR n.costo_sin_tc > 0
    ) AS embarques_sin_tc
  FROM neto n
  GROUP BY n.cliente_id;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcp_privado.columnas(e embarques)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 WITH cot AS (
   SELECT c.id,c.version,c.version_aceptada FROM public.cotizaciones c
   WHERE c.organization_id=e.organization_id AND c.id=e.cotizacion_id AND c.deleted_at IS NULL
 ), aceptados AS (
   SELECT k.concepto,k.moneda,k.costo_total monto FROM public.cotizacion_costos k
   JOIN cot c ON k.cotizacion_id=c.id AND c.version_aceptada=c.version
   WHERE k.organization_id=e.organization_id AND k.deleted_at IS NULL
   UNION ALL
   SELECT k.concepto,k.moneda,k.costo_total FROM public.cotizacion_costos_historico k
   JOIN cot c ON k.cotizacion_id=c.id AND c.version_aceptada<>c.version AND k.version=c.version_aceptada
   WHERE k.organization_id=e.organization_id
 ), costos AS MATERIALIZED (
   SELECT cc.id,cc.concepto,cc.moneda::text moneda,cc.monto,cc.tc_usd_original,cc.tc_eur_original,cc.factura_atribuida
   FROM mcp_privado.costos_atribuidos cc
   WHERE e.id IN (cc.embarque_id,cc.embarque_original) AND cc.organization_id=e.organization_id AND cc.deleted_at IS NULL
     AND cc.origen<>'ajuste_factura_proveedor'
 ), cambios AS (
   SELECT DISTINCT ON (lower(trim(j->>'concepto')),upper(j->>'moneda'))
     lower(trim(j->>'concepto')) concepto,upper(j->>'moneda') moneda,(j->>'monto_actual')::numeric monto
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.tarifa_delta_jsonb->'costos_refrescados')='array'
     THEN e.tarifa_delta_jsonb->'costos_refrescados' ELSE '[]' END) WITH ORDINALITY x(j,i)
   WHERE j->>'monto_actual' ~ '^-?[0-9]{1,18}([.][0-9]{1,12})?$' ORDER BY 1,2,i
 ), compras AS (
   SELECT c.concepto,p.id,p.moneda::text moneda,v.monto*coalesce(nullif(v.cantidad,0),1) monto,
     p.tipo_cambio_usd tc,p.fecha_emision fecha,c.tc_usd_original,c.tc_eur_original
   FROM costos c JOIN public.proveedor_facturas_conceptos v ON v.concepto_costo_id=c.id
     AND (c.factura_atribuida IS NULL OR c.factura_atribuida=v.proveedor_factura_id)
     AND v.organization_id=e.organization_id AND v.monto>0
   JOIN public.proveedor_facturas p ON p.id=v.proveedor_factura_id AND p.organization_id=e.organization_id
     AND p.deleted_at IS NULL AND p.estado NOT IN ('Borrador','Cancelada') AND p.estado_aprobacion IS DISTINCT FROM 'rechazada'
   UNION ALL
   SELECT '(sin desglose)',p.id,p.moneda::text,p.subtotal,p.tipo_cambio_usd,p.fecha_emision,
     e.tipo_cambio_usd,e.tipo_cambio_eur
   FROM public.proveedor_facturas p WHERE p.organization_id=e.organization_id AND p.embarque_id=e.id
     AND p.deleted_at IS NULL AND p.estado NOT IN ('Borrador','Cancelada') AND p.estado_aprobacion IS DISTINCT FROM 'rechazada'
     AND NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos v JOIN public.conceptos_costo cc
       ON cc.id=v.concepto_costo_id AND cc.organization_id=e.organization_id AND cc.deleted_at IS NULL
         AND cc.origen<>'ajuste_factura_proveedor' WHERE v.proveedor_factura_id=p.id AND v.monto>0)
 ), convertido AS (
   SELECT c.*,t.tc vigente,CASE WHEN c.moneda='MXN' THEN 1 WHEN c.moneda='USD' THEN c.tc_usd_original
     WHEN c.moneda='EUR' THEN c.tc_eur_original END base
   FROM compras c LEFT JOIN LATERAL public.tc_para_documento(c.fecha,c.moneda,c.tc,
     CASE WHEN c.moneda='EUR' THEN c.tc_eur_original ELSE c.tc_usd_original END) t ON true
 ), consolidado AS (
   SELECT lower(trim(concepto)) concepto,moneda,sum(monto) FILTER(WHERE clase='oferta') cotizado,
     sum(monto) FILTER(WHERE clase='presupuesto') presupuesto,
     sum(monto) FILTER(WHERE clase='factura') facturado,
     coalesce(jsonb_agg(DISTINCT id ORDER BY id) FILTER(WHERE id IS NOT NULL),'[]') facturas
   FROM (SELECT concepto,moneda,monto,'oferta' clase,NULL::uuid id FROM aceptados
     UNION ALL SELECT concepto,moneda,monto,'presupuesto',NULL FROM costos
     UNION ALL SELECT concepto,moneda,monto,'factura',id FROM compras) q
   GROUP BY 1,2
 ), ejes AS (
   SELECT c.*,coalesce(t.monto,c.cotizado,c.presupuesto) ajustado,t.monto IS NOT NULL sellado
   FROM consolidado c LEFT JOIN cambios t USING(concepto,moneda)
 )
 SELECT jsonb_build_object('cotizacion',(SELECT id FROM cot),'versionAceptada',(SELECT version_aceptada FROM cot),
   'efectoCambioComprasMxn',(SELECT CASE WHEN bool_and(vigente IS NOT NULL AND base IS NOT NULL AND (moneda='MXN' OR base>1))
      THEN round(sum(monto*(vigente-base)),2)::text END FROM convertido),
   'columnas',coalesce((SELECT jsonb_agg(jsonb_build_object('concepto',concepto,'moneda',moneda,
     'cotizado',cotizado::text,'ajustado',ajustado::text,'presupuesto',presupuesto::text,'ajusteSellado',sellado,
     'facturado',facturado::text,'facturas',facturas,'cambioTarifa',(ajustado-cotizado)::text,
     'cambioOperativo',(presupuesto-ajustado)::text,'cambioCompra',(facturado-ajustado)::text)
     ORDER BY concepto,moneda) FROM ejes),'[]'))
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcp_privado.margen(a mcp_accesos, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
 uno uuid:=(p->>'embarque')::uuid; ini date:=(p->>'inicio')::date; fin date:=(p->>'fin')::date;
 filas jsonb; resumen jsonb; minimo numeric;
BEGIN
 IF p-ARRAY['inicio','fin','embarque','cursor']<>'{}'
   OR (uno IS NOT NULL AND (ini IS NOT NULL OR fin IS NOT NULL)) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF uno IS NULL THEN PERFORM mcp_privado.rango(p); END IF;
 SELECT CASE WHEN valor#>>'{}' ~ '^[0-9]{1,3}([.][0-9]+)?$' THEN (valor#>>'{}')::numeric END INTO minimo
 FROM public.configuracion WHERE organization_id=a.org AND categoria='comercial' AND clave='margen_minimo_utilidad_pct';
 IF minimo IS NULL OR minimo NOT BETWEEN 0 AND 100 THEN minimo:=8; END IF;
 WITH resultados AS MATERIALIZED (
   SELECT e.id,e.fecha_creacion,mcp_privado.rentabilidad(e,minimo) dato FROM public.embarques e
   WHERE e.organization_id=a.org AND e.deleted_at IS NULL
     AND CASE WHEN uno IS NOT NULL THEN e.id=uno ELSE (
       e.estado NOT IN ('Cancelado','Cotización','Borrador') AND NOT EXISTS (
         SELECT FROM public.embarque_consolidaciones c
         WHERE c.organization_id=e.organization_id AND c.origen=e.id AND c.solicitud IS NULL
       ) AND e.fecha_creacion>= (ini::timestamp AT TIME ZONE 'America/Mexico_City') AND
       e.fecha_creacion< ((fin+1)::timestamp AT TIME ZONE 'America/Mexico_City')) END
 )
 SELECT jsonb_agg(dato ORDER BY fecha_creacion DESC,id),
   jsonb_build_object('completos',count(*) FILTER(WHERE dato->>'completa'='true'),
     'incompletos',count(*) FILTER(WHERE dato->>'completa'='false'))
 INTO filas,resumen FROM resultados;
 IF uno IS NOT NULL AND filas IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.pagina(a,'lc_margen_embarque',p,filas,resumen,25);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcp_privado.conciliar_embarque(a mcp_accesos, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE e public.embarques; ini date; fin date; ventas uuid[]; compras uuid[]; filas jsonb;
 ref text:=upper(p->>'referencia');
BEGIN
 IF p-ARRAY['embarque','expediente','referencia','inicio','fin','cursor']<>'{}'
 OR num_nonnulls(p->>'inicio',p->>'fin')=1 OR ref !~ '^[A-Z0-9-]{6,64}$' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 e:=mcp_privado.finanzas_embarque(a,p);
 ini:=coalesce((p->>'inicio')::date,least(e.fecha_creacion::date,mcp_privado.hoy())-15);
 fin:=coalesce((p->>'fin')::date,least(ini+365,mcp_privado.hoy()));
 IF fin>mcp_privado.hoy() OR fin-ini NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 ventas:=public._h14_facturas_baja_embarque(e.id,a.org,public._h14_proformas_baja_embarque(e.id,a.org));
 SELECT coalesce(array_agg(DISTINCT id ORDER BY id),'{}') INTO compras
 FROM (
   SELECT unnest(public._h14_cxp_baja_embarque(e.id,a.org)) id
   UNION ALL
   SELECT m.proveedor_factura_id FROM mcp_privado.consolidacion_costos m
   WHERE m.destino=e.id AND m.organization_id=a.org
 ) facturas_del_expediente;
 WITH documentos AS MATERIALIZED (
   SELECT f.id,f.numero AS folio,f.estado::text,f.moneda::text,f.total,f.fecha_emision AS fecha,
     public._saldo_factura_calc(f.id) AS saldo,'venta' AS lado FROM public.facturas f
   WHERE f.organization_id=a.org AND f.id=ANY(ventas) AND f.deleted_at IS NULL
   UNION ALL
   SELECT f.id,coalesce(nullif(f.folio_proveedor,''),f.folio_interno),f.estado::text,
     f.moneda::text,f.total,f.fecha_emision,s.saldo,'compra'
   FROM public.proveedor_facturas f LEFT JOIN public.v_proveedor_facturas_saldo s
     ON s.organization_id=a.org AND s.proveedor_factura_id=f.id
   WHERE f.organization_id=a.org AND f.id=ANY(compras) AND f.deleted_at IS NULL
 ), pagos AS MATERIALIZED (
   SELECT q.id,q.factura_id AS documento,q.fecha_pago AS fecha,q.monto AS importe,q.moneda::text,q.lote_id AS lote,
     q.cuenta_bancaria_id AS cuenta,'venta' AS lado,'cobro' AS clase FROM public.pagos_factura q
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND (q.factura_id=ANY(ventas) OR q.embarque_id=e.id)
   UNION ALL
   SELECT q.id,q.proveedor_factura_id,q.fecha_pago,q.monto,q.moneda::text,q.lote_id,q.cuenta_bancaria_id,'compra',
     CASE WHEN q.es_anticipo_aplicado THEN 'aplicacion_anticipo' WHEN q.es_ajuste THEN 'ajuste' ELSE 'pago' END
   FROM public.pagos_proveedor q WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND q.proveedor_factura_id=ANY(compras)
 ), movimientos AS MATERIALIZED (
   SELECT m.id,array_agg(DISTINCT p.id ORDER BY p.id) AS pagos,m.cuenta_bancaria_id AS cuenta,
     m.fecha,m.abono-m.cargo AS importe,c.moneda::text AS moneda,m.estado_conciliacion::text AS estado,
     coalesce(m.pago_factura_lote_id,m.pago_proveedor_lote_id) AS lote
   FROM pagos p JOIN public.bbva_movimientos m ON m.organization_id=a.org AND m.deleted_at IS NULL AND
     ((p.clase='cobro' AND (m.pago_factura_id=p.id OR m.pago_factura_lote_id=p.lote))
      OR (p.clase='pago' AND (m.pago_proveedor_id=p.id OR m.pago_proveedor_lote_id=p.lote)))
   JOIN public.cuentas_bancarias c ON c.organization_id=a.org AND c.id=m.cuenta_bancaria_id
   GROUP BY m.id,m.cuenta_bancaria_id,m.fecha,m.abono,m.cargo,c.moneda,m.estado_conciliacion,
     m.pago_factura_lote_id,m.pago_proveedor_lote_id
 ), aplicaciones AS MATERIALIZED (
   SELECT t.id,t.evidencia_id AS linea,t.movimiento_id AS movimiento,t.importe,m.cuenta,m.moneda,sign(m.importe) signo
   FROM movimientos m JOIN public.banco_aplicaciones t ON t.movimiento_id=m.id AND t.reverso IS NULL AND t.importe>0
   WHERE NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=t.id)
 ), referencias AS MATERIALIZED (
   SELECT DISTINCT upper(v) AS valor FROM unnest(ARRAY[ref,e.bl_master,e.bl_house,e.contenedor]||
      ARRAY(SELECT folio FROM documentos WHERE lado='compra')) v WHERE upper(v) ~ '^[A-Z0-9-]{6,64}$'
 ), candidatos AS MATERIALIZED (
   SELECT b.id,coincidencia.referencia FROM public.banco_evidencias b
   JOIN LATERAL (
     SELECT r.valor AS referencia FROM referencias r
     WHERE upper(b.referencia)=r.valor OR r.valor=ANY(regexp_split_to_array(upper(b.concepto),'[^A-Z0-9-]+'))
     ORDER BY r.valor LIMIT 1
   ) coincidencia ON true WHERE b.organization_id=a.org AND b.fecha BETWEEN ini AND fin
 ), fuentes AS MATERIALIZED (
   SELECT DISTINCT ON (b.id) b.id,b.cuenta_id AS cuenta,b.fecha,b.importe,b.moneda,d.id AS estado_id,d.version,c.referencia
   FROM public.banco_evidencias b JOIN public.banco_estados d ON d.organization_id=a.org AND d.cuenta_id=b.cuenta_id
     AND d.moneda=b.moneda AND d.digest=b.origen AND d.motivo_retiro IS NULL
   JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
   JOIN public.cuentas_bancarias k ON k.organization_id=a.org AND k.id=b.cuenta_id AND k.moneda::text=b.moneda
     AND k.activa AND k.deleted_at IS NULL
   LEFT JOIN candidatos c ON c.id=b.id WHERE b.organization_id=a.org AND
   (c.id IS NOT NULL OR EXISTS(SELECT FROM aplicaciones t WHERE t.linea=b.id AND t.cuenta=b.cuenta_id
      AND t.moneda=b.moneda AND t.signo=sign(b.importe)))
   AND EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') z(id uuid,date date,amount numeric)
      WHERE z.id=b.id AND z.date=b.fecha AND z.amount=b.importe)
   ORDER BY b.id,d.id
 ), relacionadas AS MATERIALIZED (
   SELECT t.*,f.estado_id,f.version,f.fecha,f.importe AS extracto FROM aplicaciones t
   JOIN fuentes f ON f.id=t.linea AND f.cuenta=t.cuenta AND f.moneda=t.moneda AND sign(f.importe)=t.signo
 ), filas_auditadas AS (
   SELECT 1 AS orden,fecha,id::text AS clave,jsonb_build_object('tipo','documento','importe',total::text,'saldo',saldo::text)
     ||(to_jsonb(d)-ARRAY['total','saldo']) AS dato FROM documentos d
   UNION ALL
   SELECT 2,fecha,id::text,to_jsonb(q)||jsonb_build_object('tipo','liquidacion','importe',importe::text) FROM pagos q
   UNION ALL
   SELECT 3,q.fecha_pago,q.id::text,jsonb_build_object('tipo','partida_lote','id',q.id,'lote',q.lote_id,
     'documento',q.factura_id,'folio',f.numero,'lado','venta','fecha',q.fecha_pago,'importe',q.monto::text,'moneda',q.moneda)
   FROM public.pagos_factura q JOIN public.facturas f ON f.organization_id=a.org AND f.id=q.factura_id
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND EXISTS(SELECT FROM pagos p WHERE p.lado='venta' AND p.lote=q.lote_id)
   UNION ALL
   SELECT 3,q.fecha_pago,q.id::text,jsonb_build_object('tipo','partida_lote','id',q.id,'lote',q.lote_id,
     'documento',q.proveedor_factura_id,'folio',f.folio_proveedor,'lado','compra','fecha',q.fecha_pago,'importe',q.monto::text,
     'moneda',q.moneda,'clase',CASE WHEN q.es_anticipo_aplicado THEN 'aplicacion_anticipo' WHEN q.es_ajuste THEN 'ajuste' ELSE 'pago' END)
   FROM public.pagos_proveedor q JOIN public.proveedor_facturas f ON f.organization_id=a.org AND f.id=q.proveedor_factura_id
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND EXISTS(SELECT FROM pagos p WHERE p.lado='compra' AND p.lote=q.lote_id)
   UNION ALL
   SELECT 4,fecha,id::text,to_jsonb(m)||jsonb_build_object('tipo','movimiento','fuente','apunte_erp','importe',importe::text)
   FROM movimientos m
   UNION ALL
   SELECT 5,fecha,id::text,(to_jsonb(t)-ARRAY['estado_id','extracto','signo'])||
     jsonb_build_object('tipo','aplicacion','statementId',estado_id,'importe',importe::text,'importeExtracto',extracto::text)
   FROM relacionadas t
   UNION ALL
   SELECT 6,fecha,id::text,(to_jsonb(f)-'estado_id')||jsonb_build_object('tipo','candidato','fuente','referencia_extracto',
      'importe',importe::text,'statementId',estado_id) FROM fuentes f WHERE f.referencia IS NOT NULL
     AND NOT EXISTS(SELECT FROM relacionadas t WHERE t.linea=f.id)
 )
 SELECT coalesce(jsonb_agg(dato ORDER BY orden,fecha,clave),'[]') INTO filas FROM filas_auditadas;
 RETURN mcp_privado.pagina(a,'lc_conciliar_embarque',p,filas,
   jsonb_build_object('id',e.id,'expediente',e.expediente,'inicioBusqueda',ini,'finBusqueda',fin),25);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.validar_cierre_embarque(p_embarque_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_emb embarques%ROWTYPE;
  v_checks jsonb := '[]'::jsonb; v_puede boolean := true; v_ok boolean;
  v_cxc_saldo numeric := 0; v_cxc_por_moneda jsonb := '[]'::jsonb;
  v_cxc_pagadas_sin_pago int := 0;
  v_cxp_saldo numeric := 0; v_cxp_por_moneda jsonb := '[]'::jsonb;
  v_docs_faltantes int;
  v_utilidad_mxn numeric; v_venta_mxn numeric; v_margen_min numeric; v_margen_pct numeric;
  v_pnl jsonb; v_com_count int; v_sin_comision boolean := false;
  v_cont_incompletos int := 0; v_cont_ids uuid[] := ARRAY[]::uuid[];
  v_cont_sin_fechas int := 0; v_cont_fechas_ids uuid[] := ARRAY[]::uuid[];
  v_tiene_contenedores boolean := false;
  v_es_fcl boolean;
  v_venta_pendientes int; v_venta_en_proforma int; v_venta_sin_emitir int := 0;
  v_costos_sin_factura int;
  v_rep_pendientes int := 0; v_rep_ids uuid[] := ARRAY[]::uuid[];
  v_ent_pendientes int := 0; v_ent_dias_max int := 0;
  v_ent_total int := 0; v_ent_vacio boolean := false;
  v_prov_sin_evidencia int := 0; v_prov_nombres text[] := ARRAY[]::text[];
  v_caller_org uuid; v_uid uuid; v_is_service boolean;
  v_puede_ver_margen boolean := false;
BEGIN
  SELECT * INTO v_emb FROM embarques WHERE id=p_embarque_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Embarque no encontrado'; END IF;
  v_uid := auth.uid();
  v_caller_org := public.current_user_org_id();
  v_is_service := (COALESCE(auth.role()::text,'') = 'service_role');
  IF NOT v_is_service AND NOT public.has_role(v_uid, 'super_admin'::app_role) THEN
    IF v_caller_org IS NULL OR v_emb.organization_id <> v_caller_org THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: sin acceso al embarque' USING ERRCODE='42501';
    END IF;
  END IF;
  v_puede_ver_margen := v_is_service OR public.has_any_role_in_org_exact(
    v_uid,
    ARRAY['admin','admin_org','super_admin','contador','tesorero','gerente_operaciones','gerente_visor','gerente_comercial']::public.app_role[],
    v_emb.organization_id
  );
  -- El servicio FCL/LCL prevalece sobre la descripción de carga. Para los
  -- expedientes históricos sin servicio se conserva la identificación anterior.
  v_es_fcl := v_emb.modo='Marítimo' AND
    COALESCE(v_emb.tipo_servicio::text,btrim(v_emb.tipo_carga),'') ILIKE 'FCL%';
  IF v_es_fcl THEN
    SELECT COUNT(*), COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_cont_incompletos, v_cont_ids
    FROM embarque_contenedores WHERE embarque_id=p_embarque_id AND organization_id=v_emb.organization_id AND deleted_at IS NULL
      AND (peso_kg IS NULL OR peso_kg<=0 OR volumen_m3 IS NULL OR volumen_m3<=0);
    v_ok := (v_cont_incompletos=0); v_puede := v_puede AND v_ok;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'regla','contenedores_datos_completos','ok',v_ok,
      'detalle', jsonb_build_object('contenedores_incompletos', v_cont_incompletos, 'ids', v_cont_ids)));
  END IF;
  SELECT EXISTS (SELECT 1 FROM embarque_contenedores
    WHERE embarque_id=p_embarque_id AND organization_id=v_emb.organization_id AND deleted_at IS NULL) INTO v_tiene_contenedores;
  -- v13.820.6: las fechas de descarga/devolución sólo aplican a contenedores
  -- completos (Marítimo FCL). En LCL (caja compartida) y otros modos no hay
  -- contenedor que descargar/devolver, aunque existan filas de agrupación.
  IF v_tiene_contenedores AND v_es_fcl THEN
    SELECT COUNT(*), COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_cont_sin_fechas, v_cont_fechas_ids
    FROM embarque_contenedores WHERE embarque_id=p_embarque_id AND organization_id=v_emb.organization_id AND deleted_at IS NULL
      AND (fecha_descarga IS NULL OR fecha_devolucion IS NULL);
    v_ok := (v_cont_sin_fechas=0); v_puede := v_puede AND v_ok;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'regla','contenedores_fechas_completas','ok',v_ok,
      'detalle', jsonb_build_object('contenedores_sin_fechas', v_cont_sin_fechas, 'ids', v_cont_fechas_ids)));
  END IF;
  SELECT COUNT(*) INTO v_docs_faltantes FROM documentos_embarque de
   WHERE de.embarque_id=p_embarque_id AND de.deleted_at IS NULL
     AND (de.archivo IS NULL OR de.archivo='') AND de.estado<>'No aplica';
  v_ok := (v_docs_faltantes=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','docs_completos','ok',v_ok,
    'detalle', jsonb_build_object('faltantes', v_docs_faltantes)));
  SELECT COUNT(*) INTO v_costos_sin_factura FROM mcp_privado.costos_atribuidos cc
   WHERE p_embarque_id IN (cc.embarque_id,cc.embarque_original)
     AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM proveedor_facturas_conceptos pfc
       JOIN proveedor_facturas pf2 ON pf2.id=pfc.proveedor_factura_id
       WHERE pfc.concepto_costo_id=cc.id AND pf2.deleted_at IS NULL AND pf2.estado<>'Cancelada');
  v_ok := (v_costos_sin_factura=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','costo_conceptos_con_factura','ok',v_ok,
    'detalle', jsonb_build_object('sin_factura', v_costos_sin_factura)));
  -- Buzón CxP: ningún invoice puede quedar sin capturar.
  SELECT COUNT(*),
         COALESCE(MAX(GREATEST(0, (now()::date - efe.created_at::date))), 0)
    INTO v_ent_pendientes, v_ent_dias_max
    FROM embarque_facturas_entrantes efe
   WHERE efe.embarque_id=p_embarque_id AND efe.deleted_at IS NULL
     AND COALESCE(efe.estado,'por_capturar')='por_capturar';
  SELECT COUNT(*) INTO v_ent_total
    FROM embarque_facturas_entrantes efe
   WHERE efe.embarque_id=p_embarque_id AND efe.deleted_at IS NULL
     AND COALESCE(efe.estado,'por_capturar')<>'rechazada';
  v_ent_vacio := (v_ent_total=0 AND v_costos_sin_factura>0);
  v_ok := (v_ent_pendientes=0 AND NOT v_ent_vacio); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','facturas_entrantes_capturadas','ok',v_ok,
    'detalle', jsonb_build_object('pendientes', v_ent_pendientes, 'dias_max', v_ent_dias_max,
      'buzon_vacio', v_ent_vacio, 'costos_sin_factura', v_costos_sin_factura)));
  -- Evidencia: cada proveedor con costos debe tener al menos un archivo en el
  -- buzón. v13.820.4: un costo ya ligado a una factura de proveedor vigente
  -- cuenta como evidencia aunque la factura no haya entrado por el buzón
  -- (captura directa desde Costos); antes el paso 1 quedaba pendiente para
  -- siempre pese a que el paso 3 estaba completo.
  SELECT COUNT(*), COALESCE(array_agg(nombre ORDER BY nombre), ARRAY[]::text[])
    INTO v_prov_sin_evidencia, v_prov_nombres
    FROM (
      SELECT DISTINCT COALESCE(NULLIF(cc.proveedor_nombre,''), 'Proveedor sin nombre') AS nombre
        FROM mcp_privado.costos_atribuidos cc
       WHERE p_embarque_id IN (cc.embarque_id,cc.embarque_original)
         AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
         AND cc.proveedor_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM embarque_facturas_entrantes efe
            WHERE efe.embarque_id=p_embarque_id AND efe.deleted_at IS NULL
              AND efe.proveedor_id=cc.proveedor_id
              AND COALESCE(efe.estado,'por_capturar')<>'rechazada')
         AND NOT EXISTS (
           SELECT 1 FROM proveedor_facturas_conceptos pfc
           JOIN proveedor_facturas pf3 ON pf3.id=pfc.proveedor_factura_id
            WHERE pfc.concepto_costo_id=cc.id
              AND pf3.deleted_at IS NULL AND pf3.estado<>'Cancelada')
      UNION
      SELECT 'Costos sin proveedor asignado' AS nombre
       WHERE EXISTS (
         SELECT 1 FROM mcp_privado.costos_atribuidos cc2
          WHERE p_embarque_id IN (cc2.embarque_id,cc2.embarque_original)
            AND cc2.organization_id=v_emb.organization_id AND cc2.deleted_at IS NULL
            AND cc2.proveedor_id IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM proveedor_facturas_conceptos pfc2
              JOIN proveedor_facturas pf4 ON pf4.id=pfc2.proveedor_factura_id
               WHERE pfc2.concepto_costo_id=cc2.id
                 AND pf4.deleted_at IS NULL AND pf4.estado<>'Cancelada'))
    ) faltantes;
  v_ok := (v_prov_sin_evidencia=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','facturas_entrantes_evidencia','ok',v_ok,
    'detalle', jsonb_build_object('proveedores_sin_evidencia', v_prov_sin_evidencia, 'proveedores', v_prov_nombres)));
  -- Audit139: assess each linked invoice after payments and applied credits.
  -- Active allocations define shipment membership; header is legacy fallback.
  -- Attribute the invoice residual by its active cost links, as in P&L.
  -- Payments/credits remain invoice-level facts; this is a calculated share,
  -- never a new claim that a specific payment settled a specific shipment.
  WITH candidatas AS (
    SELECT pf.*
    FROM proveedor_facturas pf
    WHERE pf.organization_id=v_emb.organization_id
      AND pf.deleted_at IS NULL AND pf.estado<>'Cancelada'
      AND (EXISTS (
        SELECT 1 FROM proveedor_facturas_conceptos pfc
        JOIN mcp_privado.costos_atribuidos cc ON cc.id=pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id=pf.id AND pfc.monto>0
          AND pfc.monto*COALESCE(NULLIF(pfc.cantidad,0),1)>0
          AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
          AND cc.origen<>'ajuste_factura_proveedor' AND p_embarque_id IN (cc.embarque_id,cc.embarque_original)
          AND (cc.factura_atribuida IS NULL OR cc.factura_atribuida=pf.id))
        OR (pf.embarque_id=p_embarque_id AND NOT EXISTS (
          SELECT 1 FROM proveedor_facturas_conceptos pfc
          JOIN conceptos_costo cc ON cc.id=pfc.concepto_costo_id
          WHERE pfc.proveedor_factura_id=pf.id AND pfc.monto>0
          AND pfc.monto*COALESCE(NULLIF(pfc.cantidad,0),1)>0
            AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
            AND cc.origen<>'ajuste_factura_proveedor')))
  ), asignadas AS (
    SELECT pf.*, a.asignado, a.asignado_embarque
    FROM candidatas pf CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(pc.monto * COALESCE(NULLIF(pc.cantidad,0),1)),0) AS asignado,
        COALESCE(SUM(pc.monto * COALESCE(NULLIF(pc.cantidad,0),1))
          FILTER (WHERE p_embarque_id IN (cc.embarque_id,cc.embarque_original)),0) AS asignado_embarque
      FROM proveedor_facturas_conceptos pc
      JOIN mcp_privado.costos_atribuidos cc ON cc.id=pc.concepto_costo_id
        AND (cc.factura_atribuida IS NULL OR cc.factura_atribuida=pf.id)
      WHERE pc.proveedor_factura_id=pf.id AND pc.monto>0
        AND pc.monto*COALESCE(NULLIF(pc.cantidad,0),1)>0
        AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
        AND cc.origen<>'ajuste_factura_proveedor'
    ) a
  ), facturas_cxp AS (
    SELECT pf.*, CASE WHEN asignado>0
      THEN asignado_embarque/GREATEST(subtotal,asignado)
      ELSE 1::numeric END AS factor
    FROM asignadas pf WHERE asignado_embarque>0
      OR (asignado=0 AND embarque_id=p_embarque_id)
  ), importes AS (
    SELECT pf.id, pf.factor, COALESCE(pf.moneda,'MXN') AS moneda, COALESCE(pf.total,0) AS total,
      COALESCE((SELECT SUM(public.monto_pago_proveedor_en_moneda_factura(
        pp.es_anticipo_aplicado, pp.monto_en_moneda_factura,
        pp.monto,pp.moneda::text,pp.tipo_cambio_usd,pf.moneda::text))
        FROM pagos_proveedor pp WHERE pp.proveedor_factura_id=pf.id
          AND pp.organization_id=v_emb.organization_id AND pp.deleted_at IS NULL),0) AS pagado,
      COALESCE((SELECT SUM(public.monto_pago_en_moneda_factura(
        nc.monto,nc.moneda::text,nc.tipo_cambio,pf.moneda::text))
        FROM proveedor_notas_credito nc WHERE nc.proveedor_factura_id=pf.id
          AND nc.organization_id=v_emb.organization_id AND nc.deleted_at IS NULL
          AND nc.estado='Aplicada'),0) AS notas_credito,
      EXISTS (SELECT 1 FROM pagos_proveedor pp
        WHERE pp.proveedor_factura_id=pf.id AND pp.organization_id=v_emb.organization_id
          AND pp.deleted_at IS NULL AND public.monto_pago_proveedor_en_moneda_factura(
            pp.es_anticipo_aplicado, pp.monto_en_moneda_factura,
            pp.monto,pp.moneda::text,pp.tipo_cambio_usd,pf.moneda::text) IS NULL) AS pago_sin_tc,
      EXISTS (SELECT 1 FROM proveedor_notas_credito nc
        WHERE nc.proveedor_factura_id=pf.id AND nc.organization_id=v_emb.organization_id
          AND nc.deleted_at IS NULL AND nc.estado='Aplicada'
          AND public.monto_pago_en_moneda_factura(
            nc.monto,nc.moneda::text,nc.tipo_cambio,pf.moneda::text) IS NULL) AS nc_sin_tc
    FROM facturas_cxp pf
  ), saldos AS (
    SELECT *, GREATEST(total-pagado-notas_credito,0)*factor AS saldo,
      -- Evaluar por factura antes del reparto: una deuda íntegra no es redondeo.
      total-pagado-notas_credito>0 AND pagado+notas_credito<=0 AS sin_cobertura
    FROM importes
  ), agg AS (
    SELECT moneda, SUM(total*factor) AS total, SUM(pagado*factor) AS pagado,
      SUM(notas_credito*factor) AS notas_credito, SUM(saldo) AS saldo,
      COUNT(*) FILTER (WHERE saldo>0.01 OR sin_cobertura) AS facturas_pendientes,
      COUNT(*) FILTER (WHERE sin_cobertura) AS facturas_sin_cobertura,
      COUNT(*) FILTER (WHERE pago_sin_tc) AS pagos_sin_tipo_cambio,
      COUNT(*) FILTER (WHERE nc_sin_tc) AS notas_sin_tipo_cambio,
      BOOL_OR(factor<1) AS reparto_proporcional
    FROM saldos GROUP BY moneda
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'moneda',moneda,'total',total,'pagado',pagado,'notas_credito',notas_credito,
      'saldo',saldo,'facturas_pendientes',facturas_pendientes,
      'facturas_sin_cobertura',facturas_sin_cobertura,
      'pagos_sin_tipo_cambio',pagos_sin_tipo_cambio,'notas_sin_tipo_cambio',notas_sin_tipo_cambio,
      'reparto_proporcional',reparto_proporcional
    ) ORDER BY moneda),'[]'::jsonb), COALESCE(SUM(saldo),0)
  INTO v_cxp_por_moneda, v_cxp_saldo FROM agg;
  -- BUG-13: el umbral se evalúa POR moneda; sumar saldos de monedas distintas
  -- mezcla unidades y puede pasar con USD pendiente compensado con MXN.
  v_ok := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_cxp_por_moneda) m
    WHERE (m->>'saldo')::numeric > 0.01
      OR (m->>'facturas_sin_cobertura')::integer > 0
      OR (m->>'pagos_sin_tipo_cambio')::integer > 0
      OR (m->>'notas_sin_tipo_cambio')::integer > 0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','cxp_pagada','ok',v_ok,
    'detalle', jsonb_build_object('por_moneda', v_cxp_por_moneda, 'saldo_total', v_cxp_saldo)));
  -- P1-1 (v13.824.x): `estado_facturacion='facturado'` se enciende en cuanto la
  -- proforma queda 'facturada', y eso ocurre al crear una factura BORRADOR.
  -- Fail-closed: un concepto sólo cuenta como facturado si (a) existe factura
  -- vigente EMITIDA ligada a su proforma y (b) NO queda ninguna factura vigente
  -- de esa misma proforma sin emitir (Borrador/Por timbrar). Esto cubre la
  -- proforma partida por moneda (facturas USD + MXN comparten proforma_id):
  -- emitir sólo una ya no da OK. Cancelada/Sustituida no bloquean ni acreditan.
  -- P1 (v13.824.x): el vínculo además exige MISMA MONEDA que el concepto
  -- (conceptos_venta.moneda ↔ facturas.moneda), porque construirFacturasAEmitir
  -- genera una factura por moneda desde total_usd/total_mxn: una proforma mixta
  -- con la USD Emitida y la MXN Cancelada dejaba el concepto MXN sin cubrir y
  -- daba OK. Una factura emitida en otra moneda no acredita al concepto.
  -- El vínculo factura↔proforma usa facturas.proforma_id, los punteros
  -- proformas.factura_id / factura_secundaria_id y conceptos_factura
  -- .proforma_id_origen (consolidadas). Conceptos legacy sin proforma se
  -- validan contra cualquier factura emitida del embarque en su moneda.
  WITH cv AS (
    SELECT cv.id, cv.estado_facturacion, cv.proforma_id,
           COALESCE(cv.moneda::text,'MXN') AS moneda
      FROM conceptos_venta cv
     WHERE cv.embarque_id=p_embarque_id AND cv.deleted_at IS NULL),
  lig AS (
    SELECT c.id AS cv_id, f.estado::text AS estado
      FROM cv c
      JOIN facturas f
        ON f.embarque_id=p_embarque_id AND f.deleted_at IS NULL
       AND COALESCE(f.moneda::text,'MXN') = c.moneda
       AND (c.proforma_id IS NULL
            OR f.proforma_id = c.proforma_id
            OR EXISTS (SELECT 1 FROM proformas pr
                        WHERE pr.id=c.proforma_id AND pr.deleted_at IS NULL
                          AND f.id IN (pr.factura_id, pr.factura_secundaria_id))
            OR EXISTS (SELECT 1 FROM conceptos_factura cf
                        WHERE cf.factura_id=f.id AND cf.deleted_at IS NULL
                          AND cf.proforma_id_origen = c.proforma_id)))
  SELECT COUNT(*) FILTER (WHERE c.estado_facturacion='pendiente'),
         COUNT(*) FILTER (WHERE c.estado_facturacion='en_proforma'),
         COUNT(*) FILTER (WHERE c.estado_facturacion='facturado' AND (
           NOT EXISTS (SELECT 1 FROM lig l WHERE l.cv_id=c.id
                        AND l.estado IN ('Emitida','Pagada','Parcialmente pagada','Vencida'))
           OR EXISTS (SELECT 1 FROM lig l WHERE l.cv_id=c.id
                       AND l.estado NOT IN ('Emitida','Pagada','Parcialmente pagada',
                                            'Vencida','Cancelada','Sustituida'))))
    INTO v_venta_pendientes, v_venta_en_proforma, v_venta_sin_emitir
    FROM cv c;

  v_ok := (v_venta_pendientes=0 AND v_venta_en_proforma=0 AND v_venta_sin_emitir=0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','venta_conceptos_facturados','ok',v_ok,
    'detalle', jsonb_build_object('pendientes', v_venta_pendientes,
      'en_proforma', v_venta_en_proforma, 'facturados_sin_emitir', v_venta_sin_emitir)));
  -- AUD54: clasificar en moneda documental antes de cualquier agregado.
  -- Pagada sin pago aplicado vigente conserva el alcance histórico: no inventar deuda.
  -- El saldo exacto y los hechos de pago/NC siguen en el canon, sin escritura.
  WITH facturas_cxc AS (
    SELECT f.*, public.saldo_factura(f.id) AS saldo_exacto,
      EXISTS (SELECT 1 FROM pagos_factura px
        WHERE px.factura_id=f.id AND px.organization_id=v_emb.organization_id
          AND px.deleted_at IS NULL AND NOT public.pago_rep_anulado(px.estado_rep)
          AND px.monto_aplicado_factura>0) AS tiene_pago_activo,
      (SELECT COALESCE(SUM(pf.monto_aplicado_factura),0) FROM pagos_factura pf
        WHERE pf.factura_id=f.id AND pf.deleted_at IS NULL
          AND NOT public.pago_rep_anulado(pf.estado_rep)
          AND pf.organization_id=v_emb.organization_id) AS abonos_cxc,
      (SELECT COALESCE(SUM(public.nc_convertida_a_moneda_factura(
          nc.monto,nc.moneda::text,nc.tipo_cambio,f.moneda::text,f.tipo_cambio)),0)
        FROM factura_notas_credito nc
        WHERE nc.factura_id=f.id AND nc.deleted_at IS NULL AND nc.estado IN ('Timbrada','Aplicada')
          AND nc.organization_id=v_emb.organization_id) AS notas_cxc
    FROM facturas f
    WHERE f.embarque_id=p_embarque_id AND f.organization_id=v_emb.organization_id
      AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Sustituida','Borrador')
  ), saldos_cxc AS (
    SELECT f.*, CASE WHEN f.estado='Pagada' AND NOT f.tiene_pago_activo THEN 0
      ELSE GREATEST(ROUND(f.saldo_exacto,2),0) END AS saldo
    FROM facturas_cxc f
  ), rep_pendientes AS (
    -- Sólo una baja confirmada y cubierta por la propia factura deja de bloquear.
    -- No usar el saldo histórico de Pagada ni compensar con otra factura u organización.
    SELECT pf.id
    FROM facturas_cxc f JOIN pagos_factura pf
      ON pf.factura_id=f.id AND pf.organization_id=f.organization_id
    WHERE f.metodo_pago='PPD' AND pf.deleted_at IS NULL
      AND CASE
        WHEN public.pago_rep_anulado(pf.estado_rep) THEN (
          pf.rep_cancellation_status='accepted' AND pf.rep_cancelado_en IS NOT NULL
          -- Un trámite abierto impide dispensar la baja, sin reclasificar el REP vigente.
          AND NOT EXISTS (
            SELECT 1 FROM pagos_factura tramite
            WHERE tramite.factura_id=f.id AND tramite.organization_id=f.organization_id
              AND tramite.deleted_at IS NULL
              AND tramite.rep_cancellation_status IN ('pending','verifying')
          )
          AND ROUND(f.saldo_exacto,2)<=0
          AND (f.abonos_cxc>0 OR f.notas_cxc>0)
          AND ROUND(f.total-f.abonos_cxc-f.notas_cxc,2)<=0
        ) IS NOT TRUE
        ELSE COALESCE(pf.estado_rep,'Pendiente') NOT IN ('Timbrado','No aplica')
      END
  ), agg AS (
    SELECT COALESCE(f.moneda,'MXN') AS moneda, COALESCE(SUM(f.total),0) AS total,
      COALESCE(SUM(f.saldo),0) AS saldo,
      SUM(f.abonos_cxc) AS pagado, SUM(f.notas_cxc) AS notas_credito,
      COUNT(*) FILTER (WHERE f.saldo>0) AS facturas_pendientes,
      COUNT(*) FILTER (WHERE f.estado='Pagada' AND NOT f.tiene_pago_activo
        AND ROUND(f.saldo_exacto,2)>0) AS pagadas_sin_pago_registrado
    FROM saldos_cxc f GROUP BY COALESCE(f.moneda,'MXN'))
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'moneda',moneda,'total',total,'pagado',pagado,'notas_credito',notas_credito,
      'saldo',GREATEST(saldo,0),'facturas_pendientes',facturas_pendientes
    ) ORDER BY moneda),'[]'::jsonb), COALESCE(SUM(GREATEST(saldo,0)),0),
    COALESCE(SUM(pagadas_sin_pago_registrado),0),
    ARRAY(SELECT id FROM rep_pendientes ORDER BY id)
  INTO v_cxc_por_moneda, v_cxc_saldo, v_cxc_pagadas_sin_pago, v_rep_ids FROM agg;
  -- La suma ya contiene saldos monetarios positivos POR factura y moneda.
  -- Sobrepagos o residuos subcentavo de otra factura no compensan deuda real.
  v_ok := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_cxc_por_moneda) m
    WHERE (m->>'saldo')::numeric > 0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','cxc_cobrada','ok',v_ok,
    'detalle', jsonb_build_object('por_moneda', v_cxc_por_moneda, 'saldo_total', v_cxc_saldo,
      'pagadas_sin_pago_registrado', v_cxc_pagadas_sin_pago)));
  v_rep_pendientes := cardinality(v_rep_ids);
  v_ok := (v_rep_pendientes=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','rep_timbrados','ok',v_ok,
    'detalle', jsonb_build_object('pendientes', v_rep_pendientes, 'ids', v_rep_ids)));
  -- Ola 2 · O2.2: se bloquea por pendientes REALES (nota de pendiente o
  -- cola de recálculo), no por la bandera `definitiva` que sólo se marca al
  -- cerrar (círculo vicioso que obligaba a "forzar" todos los cierres).
  -- v13.823.291: si el embarque no genera comisión (override propio o cliente
  -- marcado `sin_comision`), el check NO bloquea: la UI ya lo muestra en gris
  -- "No aplica" y el checklist se veía completo mientras el candado contaba una
  -- comisión huérfana (ELIMP00298: nota "Sin vendedora asignada al embarque").
  v_sin_comision := public.resolver_sin_comision(p_embarque_id);
  IF v_sin_comision THEN
    v_com_count := 0;
  ELSE
    SELECT COUNT(*) INTO v_com_count FROM comisiones_devengadas cd
     WHERE cd.embarque_id=p_embarque_id
       AND cd.estado='Devengada' AND cd.deleted_at IS NULL
       AND cd.nota IS NOT NULL;
    IF EXISTS (SELECT 1 FROM comisiones_recalculo_pendiente crp
                 JOIN pagos_factura pf2 ON pf2.id = crp.pago_factura_id
                 JOIN facturas f2 ON f2.id = pf2.factura_id
                WHERE f2.embarque_id = p_embarque_id
                  AND crp.resuelto_at IS NULL) THEN
      v_com_count := v_com_count + 1;
    END IF;
  END IF;
  v_ok := (v_com_count=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','comisiones_definitivas','ok',v_ok,
    'detalle', jsonb_build_object('no_definitivas', v_com_count,
      'sin_comision', v_sin_comision)));

  BEGIN
    v_pnl := public.pnl_financiero_embarque(p_embarque_id);
    v_utilidad_mxn := COALESCE((v_pnl->>'utilidad_mxn')::numeric, 0);
    v_venta_mxn := COALESCE(
      (v_pnl->'venta'->>'real_mxn')::numeric,
      (v_pnl->>'venta_mxn')::numeric, 0);
  EXCEPTION WHEN OTHERS THEN
    v_utilidad_mxn := 0; v_venta_mxn := 0;
  END;
  SELECT COALESCE((SELECT valor::numeric FROM configuracion_global
     WHERE categoria='fiscal' AND clave='pnl_margen_minimo_cierre' LIMIT 1), 0) INTO v_margen_min;
  v_margen_pct := CASE WHEN v_venta_mxn>0 THEN ROUND(v_utilidad_mxn/v_venta_mxn*100.0,2) ELSE NULL END;
  v_ok := (v_margen_pct IS NOT NULL) AND (v_margen_pct >= v_margen_min);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','margen_minimo','ok',v_ok,
    'detalle', CASE
      WHEN v_puede_ver_margen THEN jsonb_build_object(
        'utilidad_mxn', v_utilidad_mxn, 'venta_mxn', v_venta_mxn,
        'margen_pct', v_margen_pct, 'minimo_pct', v_margen_min)
      ELSE jsonb_build_object(
        'minimo_pct', v_margen_min, 'restringido', true)
    END));
  RETURN jsonb_build_object('puede_cerrar', v_puede, 'checks', v_checks);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._totales_cierre_embarque(p_embarque uuid, p_org uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH documentos(rubro, moneda, monto, fecha, tc_documento, embarque_original) AS (
    SELECT 'cxc', f.moneda::text, f.total, f.fecha_emision, f.tipo_cambio, f.embarque_id
    FROM public.facturas f WHERE f.embarque_id = p_embarque AND f.organization_id = p_org
      AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada', 'Sustituida')
    UNION ALL
    SELECT 'cxp', pf.moneda::text, pf.total, pf.fecha_emision, pf.tipo_cambio_usd, pf.embarque_id
    FROM public.proveedor_facturas pf WHERE pf.organization_id = p_org
      AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
      AND (pf.embarque_id=p_embarque OR EXISTS(SELECT FROM mcp_privado.consolidacion_costos m
        WHERE m.organization_id=p_org AND m.destino=p_embarque AND m.origen=pf.embarque_id AND m.proveedor_factura_id=pf.id))
    UNION ALL
    SELECT 'seguros_prima', s.moneda::text, s.prima, NULL, NULL, s.embarque_id
    FROM public.seguros_embarque s WHERE s.embarque_id = p_embarque AND s.organization_id = p_org
      AND s.deleted_at IS NULL
  ), valuacion AS (
    SELECT d.rubro, d.moneda, d.monto, t.tc, t.origen,
      CASE WHEN d.moneda IN ('MXN','USD','EUR') AND t.tc::text NOT IN ('NaN','Infinity','-Infinity')
           THEN round(d.monto * t.tc, 2) END AS mxn
    FROM documentos d
    JOIN public.embarques e ON e.id = d.embarque_original AND e.organization_id = p_org
    CROSS JOIN LATERAL public.tc_para_documento(d.fecha, d.moneda, d.tc_documento,
      CASE WHEN d.moneda = 'EUR' THEN e.tipo_cambio_eur ELSE e.tipo_cambio_usd END) t
  ), desglose AS (
    SELECT rubro, moneda, tc, origen, sum(monto) AS nominal,
           CASE WHEN count(mxn) = count(*) THEN sum(mxn) END AS equivalente_mxn
    FROM valuacion GROUP BY rubro, moneda, tc, origen
  ), rubros AS (
    SELECT r.nombre,
      CASE WHEN count(d.rubro) = count(d.equivalente_mxn) THEN coalesce(sum(d.equivalente_mxn),0) END AS total,
      coalesce(jsonb_agg(to_jsonb(d) - 'rubro' ORDER BY d.moneda,d.tc,d.origen)
        FILTER (WHERE d.rubro IS NOT NULL),'[]'::jsonb) AS detalle
    FROM (VALUES ('cxc'),('cxp'),('seguros_prima')) r(nombre)
    LEFT JOIN desglose d ON d.rubro = r.nombre GROUP BY r.nombre
  )
  SELECT jsonb_object_agg(nombre || '_total',total)
      || jsonb_build_object('moneda','MXN','desglose',jsonb_object_agg(nombre,detalle))
  FROM rubros;
$function$;
