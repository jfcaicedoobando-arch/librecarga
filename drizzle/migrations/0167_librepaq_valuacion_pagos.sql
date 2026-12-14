-- El anticipo se aplica al costo de origen. El pago a proveedor en la misma
-- divisa puede liquidarse con otra paridad aun si no hubo conversión nominal.
CREATE FUNCTION public.lp_enrich_fx(p_org uuid,p_kind text,p_source text,p_cutoff date,base jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  original_rate numeric;
  payment_fx numeric;
  invalid boolean;
  bank_id uuid;
  bank_cur text;
  bank_value numeric;
  conversion numeric;
  expected numeric;
  linked integer;
  is_lot boolean:=p_source LIKE 'lot:%';
  source_id uuid;
BEGIN
  IF base->>'state' IS DISTINCT FROM 'active' OR base->>'issue' IS NOT NULL
    OR p_kind NOT IN ('advance_apply','payment','receipt')
    OR p_source LIKE 'bank:%' OR p_source LIKE 'opening:%'
    OR (base->>'date')::date<p_cutoff THEN RETURN base; END IF;

  IF p_kind='advance_apply' THEN
    SELECT public.lp_rate(a.moneda::text,a.tipo_cambio_usd,a.fecha_anticipo)
      INTO original_rate FROM public.anticipos_aplicaciones ap
      JOIN public.anticipos_proveedor a ON a.organization_id=ap.organization_id AND a.id=ap.anticipo_id
      WHERE ap.organization_id=p_org AND ap.id=p_source::uuid AND ap.deleted_at IS NULL
        AND a.id::text=base->>'support' AND a.moneda::text=base->>'currency'
        AND a.deleted_at IS NULL AND a.estado<>'cancelado';
    IF original_rate IS NULL OR original_rate<=0 THEN
      RETURN base||jsonb_build_object('issue','Verifica el anticipo y su tipo de cambio de origen');
    END IF;
    RETURN base||jsonb_build_object('advanceRate',original_rate);
  END IF;

  IF p_kind='payment' AND base->>'currency' IN ('USD','EUR') THEN
    -- El registro operativo puede carecer de diferencial entre documentos
    -- en USD o incluir un TC de referencia de una factura en pesos. Comparar
    -- las dos valuaciones de cada aplicación, también en lotes mixtos.
    SELECT sum(round((a->>'amount')::numeric*(base->>'rate')::numeric,2)
               -round((a->>'applied')::numeric*(a->>'rate')::numeric,2)),
           bool_or(CASE WHEN coalesce((a->>'rate')::numeric,0)<=0 OR coalesce((base->>'rate')::numeric,0)<=1
                            OR a->>'currency' NOT IN ('MXN','USD','EUR')
                            OR (a->>'currency'<>'MXN' AND (a->>'rate')::numeric<=1)
                        THEN true
                        ELSE public.convertir_monto_pago_a_factura(
                          (a->>'amount')::numeric,(base->>'currency')::public.moneda,(base->>'rate')::numeric,
                          (a->>'currency')::public.moneda,(a->>'rate')::numeric
                        ) IS DISTINCT FROM (a->>'applied')::numeric END)
      INTO payment_fx,invalid FROM jsonb_array_elements(base->'applications') a;
    IF invalid THEN
      RETURN base||jsonb_build_object('issue','Verifica importes y paridad de las facturas aplicadas');
    END IF;
    IF payment_fx IS NOT NULL AND payment_fx<>coalesce((base->>'fx')::numeric,0) THEN
      base:=base||jsonb_build_object('fx',payment_fx);
    END IF;
  END IF;
  IF base->>'bankId' IS NULL THEN RETURN base; END IF;
  bank_id:=(base->>'bankId')::uuid;
  SELECT b.moneda::text INTO bank_cur FROM public.cuentas_bancarias b
    WHERE b.organization_id=p_org AND b.id=bank_id;
  IF bank_cur=base->>'currency' THEN RETURN base; END IF;
  -- La moneda de la aplicación puede diferir tanto del pago como del banco.
  -- Exigir el movimiento real ligado en la misma empresa y en el sentido correcto.
  source_id:=(CASE WHEN is_lot THEN substr(p_source,5) ELSE p_source END)::uuid;
  SELECT f.doc_rate INTO conversion FROM public.lp_financial_sources f
    WHERE f.organization_id=p_org AND f.kind=p_kind AND f.id=source_id
      AND f.variant=CASE WHEN is_lot THEN 'lot' ELSE '' END;
  SELECT count(*),max(CASE WHEN p_kind='receipt' AND coalesce(m.cargo,0)=0 THEN m.abono
                            WHEN p_kind='payment' AND coalesce(m.abono,0)=0 THEN m.cargo END)
    INTO linked,bank_value FROM public.bbva_movimientos m
    WHERE m.organization_id=p_org AND m.cuenta_bancaria_id=bank_id AND m.deleted_at IS NULL
      AND ((p_kind='payment' AND NOT is_lot AND m.pago_proveedor_id=source_id)
        OR (p_kind='payment' AND is_lot AND m.pago_proveedor_lote_id=source_id)
        OR (p_kind='receipt' AND NOT is_lot AND m.pago_factura_id=source_id)
        OR (p_kind='receipt' AND is_lot AND m.pago_factura_lote_id=source_id));
  IF conversion>1 THEN
    expected:=CASE
      WHEN bank_cur='USD' AND base->>'currency'='MXN' THEN round((base->>'amount')::numeric/conversion,2)
      WHEN bank_cur='MXN' AND base->>'currency'='USD' AND conversion=(base->>'rate')::numeric
        THEN round((base->>'amount')::numeric*conversion,2)
    END;
  END IF;
  IF linked<>1 OR expected IS NULL OR expected<=0 OR bank_value IS DISTINCT FROM expected THEN
    RETURN base||jsonb_build_object('issue','Verifica el movimiento bancario, su moneda y paridad en LibreCarga');
  END IF;
  RETURN base||jsonb_build_object('bankCurrency',bank_cur,'bankAmount',bank_value,
    'bankRate',CASE WHEN bank_cur='MXN' THEN 1 ELSE conversion END);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_enrich_fx(uuid,text,text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
