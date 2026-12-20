-- El expediente y el concepto identifican al devengo durante toda su vida.
-- Sólo una línea fiscal con linaje o una proforma íntegra permite descontar
-- ventas. Una coincidencia por descripción, expediente o importe no es linaje.
CREATE FUNCTION public.lp_sale_coverage(p_org uuid,p_id uuid)
RETURNS TABLE(covered numeric,billed_on date,issue text)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  c public.conceptos_venta;
  pr public.proformas;
  group_total numeric;
  group_size integer;
  direct_total numeric;
  linked_total numeric;
  has_ambiguous boolean;
  invalid_link boolean;
  has_lineage boolean;
BEGIN
  SELECT * INTO STRICT c FROM public.conceptos_venta WHERE organization_id=p_org AND id=p_id;
  covered:=0;
  IF c.proforma_id IS NOT NULL THEN
    SELECT * INTO pr FROM public.proformas
      WHERE organization_id=p_org AND id=c.proforma_id AND deleted_at IS NULL
        AND estado_proforma<>'cancelada';
    IF NOT FOUND THEN
      issue:='Verifica la proforma del ingreso y su estado';
      RETURN NEXT; RETURN;
    END IF;
    SELECT count(*),round(sum(v.total),2) INTO group_size,group_total
      FROM public.conceptos_venta v WHERE v.organization_id=p_org AND v.proforma_id=c.proforma_id
        AND v.moneda=c.moneda AND v.deleted_at IS NULL AND v.total>0;
    WITH lines AS (
      SELECT f.fecha_emision,cf.total,cf.embarque_id,cf.moneda,f.uuid_estatus_sat,
        CASE WHEN jsonb_typeof(cf.origen_fiscal->'lineas')='array' THEN cf.origen_fiscal->'lineas' END AS lineage,
        (cf.proforma_id_origen=c.proforma_id OR (cf.proforma_id_origen IS NULL AND
          (f.proforma_id=c.proforma_id OR f.id IN (pr.factura_id,pr.factura_secundaria_id)))) AS related,
        cf.origen_fiscal->'lineas' @> jsonb_build_array(jsonb_build_object(
          'concepto_venta_id',p_id,'proforma_id',c.proforma_id)) AS specific
      FROM public.facturas f LEFT JOIN public.conceptos_factura cf
        ON cf.organization_id=p_org AND cf.factura_id=f.id AND cf.deleted_at IS NULL
      WHERE f.organization_id=p_org AND f.moneda=c.moneda AND f.deleted_at IS NULL
        AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
        AND f.ambiente IS DISTINCT FROM 'sandbox'
        AND (f.proforma_id=c.proforma_id OR f.id IN (pr.factura_id,pr.factura_secundaria_id)
          OR cf.proforma_id_origen=c.proforma_id OR f.proforma_id=pr.consolidada_en)
    )
    SELECT round(sum(total) FILTER (WHERE specific AND jsonb_array_length(lineage)=1),2),
      round(sum(total) FILTER (WHERE related),2),max(fecha_emision),
      bool_or(lineage IS NULL OR (specific AND jsonb_array_length(lineage)<>1)),
      bool_or(total IS NULL OR total<=0 OR moneda<>c.moneda OR uuid_estatus_sat='Cancelado'
        OR (embarque_id IS NOT NULL AND embarque_id<>c.embarque_id
        AND (specific OR group_size=1))),bool_or(lineage IS NOT NULL)
      INTO direct_total,linked_total,billed_on,has_ambiguous,invalid_link,has_lineage
      FROM lines WHERE related OR specific;
    IF invalid_link THEN
      issue:='Verifica el desglose de la factura de venta';
    ELSIF NOT has_ambiguous AND direct_total IS NOT NULL THEN
      covered:=direct_total;
    ELSIF linked_total IS NOT NULL AND group_size=1 AND NOT has_lineage THEN
      covered:=linked_total;
    ELSIF linked_total=group_total AND NOT has_lineage THEN
      covered:=round(c.total,2);
    ELSIF has_ambiguous OR linked_total>group_total OR (group_size=1 AND has_lineage) THEN
      issue:='Desglosa la facturación parcial de la proforma por concepto';
    END IF;
  END IF;
  IF issue IS NULL AND covered=0 AND (c.estado_facturacion='facturado'
      OR (c.estado_facturacion='en_proforma' AND c.proforma_id IS NULL)
      OR pr.estado_proforma='facturada' OR pr.folio_factura_externa IS NOT NULL
      OR EXISTS (SELECT FROM public.embarques e WHERE e.id=c.embarque_id AND e.organization_id=p_org AND e.facturado_historico)) THEN
    issue:='Falta el vínculo entre la partida histórica y su factura definitiva';
  END IF;
  RETURN NEXT;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_sale_coverage(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Se suman las aplicaciones a precisión completa y se redondean una sola vez.
-- Importe original = base facturada + remanente, también en costos subcentavo.
CREATE FUNCTION public.lp_accrual(p_org uuid,p_kind text,p_id uuid,p_cutoff date,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  original numeric; covered numeric; remaining numeric; billed_on date;
  issue text; invalid boolean; inactive boolean; ship public.embarques;
  c public.conceptos_costo;
BEGIN
  IF p_data->>'support' IS DISTINCT FROM p_id::text THEN RETURN p_data; END IF;
  SELECT * INTO STRICT ship FROM public.embarques
    WHERE organization_id=p_org AND id=(p_data#>>'{allocations,0,shipmentId}')::uuid;
  IF p_kind='accrual_income' THEN
    SELECT round(v.total,2),v.deleted_at IS NOT NULL OR v.autorizacion_estado NOT IN ('no_aplica','autorizada')
      INTO original,inactive FROM public.conceptos_venta v WHERE v.organization_id=p_org AND v.id=p_id;
    SELECT s.covered,s.billed_on,s.issue INTO covered,billed_on,issue FROM public.lp_sale_coverage(p_org,p_id) s;
  ELSE
    SELECT * INTO STRICT c FROM public.conceptos_costo WHERE organization_id=p_org AND id=p_id;
    original:=round(c.monto,2);
    inactive:=c.deleted_at IS NOT NULL OR c.autorizacion_estado NOT IN ('no_aplica','autorizada')
      OR c.origen='ajuste_factura_proveedor';
    SELECT coalesce(round(sum(x.applied),2),0),max(x.fecha_emision),bool_or(x.invalid OR x.applied IS NULL)
      INTO covered,billed_on,invalid FROM (
        SELECT pf.fecha_emision,pc.monto*pc.cantidad*CASE WHEN pf.moneda=c.moneda THEN 1
          ELSE public.lp_rate(pf.moneda::text,pf.tipo_cambio_usd,pf.fecha_emision) /
            nullif(public.lp_rate(c.moneda::text,CASE WHEN c.moneda='USD' THEN ship.tipo_cambio_usd
              WHEN c.moneda='EUR' THEN ship.tipo_cambio_eur END,pf.fecha_emision),0) END AS applied,
          pc.monto<=0 OR pc.cantidad<=0 OR (c.proveedor_id IS NOT NULL AND pf.proveedor_id<>c.proveedor_id)
            OR pf.uuid_estatus_sat='Cancelado' AS invalid
        FROM public.proveedor_facturas_conceptos pc JOIN public.proveedor_facturas pf
          ON pf.id=pc.proveedor_factura_id AND pf.organization_id=pc.organization_id
        WHERE pc.organization_id=p_org AND pc.concepto_costo_id=p_id AND pf.deleted_at IS NULL
          AND pf.estado NOT IN ('Cancelada','Borrador') AND pf.estado_aprobacion='aprobada'
      ) x;
    IF invalid THEN issue:='Verifica el proveedor, el desglose y la paridad de la factura del costo'; END IF;
  END IF;
  remaining:=greatest(0,original-covered);
  p_data:=jsonb_set(p_data,'{allocations,0,amount}',to_jsonb(remaining)) ||
    jsonb_build_object('originalAmount',original,'coveredAmount',covered,'amount',remaining);
  IF original<=0 AND p_data->>'state'='active' THEN
    RETURN (p_data-'issue')||jsonb_build_object('state',CASE WHEN EXISTS (
      SELECT FROM public.lp_outbox q WHERE q.org=p_org AND q.kind=p_kind AND q.source=p_id::text
        AND q.payload->>'state' IN ('active','pending') AND (q.payload->>'amount')::numeric>0
    ) THEN 'cancelled' ELSE 'excluded' END);
  END IF;
  IF inactive OR ship.deleted_at IS NOT NULL OR ship.estado='Cancelado' OR ship.estado IN ('Borrador','Cotización')
      OR original<=0 THEN
    RETURN p_data;
  END IF;
  IF covered>original THEN issue:='La facturación supera la base del concepto. Revisa el desglose'; END IF;
  IF issue IS NOT NULL THEN RETURN p_data||jsonb_build_object('state','pending','issue',issue); END IF;
  IF covered>0 THEN
    p_data:=p_data||jsonb_build_object('coveredOn',billed_on);
    IF remaining=0 THEN
      IF (p_data->>'date')::date<p_cutoff AND billed_on<p_cutoff THEN RETURN p_data; END IF;
      RETURN (p_data-'issue')||jsonb_build_object('state','cancelled','cancelledOn',billed_on);
    END IF;
    -- La vista anterior clasificaba como cubierta toda proforma con factura.
    p_data:=p_data||jsonb_build_object('state','active','date',greatest((p_data->>'date')::date,p_cutoff));
  END IF;
  RETURN p_data;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_accrual(uuid,text,uuid,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El soporte de la comisión es la factura cobrada. Su identificador es
-- independiente del de la liquidación y del cargo ya registrado en bancos.
CREATE VIEW public.lp_commission_origins WITH (security_invoker=true) AS
SELECT c.organization_id AS org,c.id::text AS source,c.liquidacion_id AS settlement,
  c.vendedora_id AS beneficiary,c.pago_factura_id AS payment,c.factura_id AS invoice,
  c.embarque_id AS shipment,round(c.comision_mxn,2) AS amount,c.estado::text AS state,
  c.deleted_at IS NULL AS live,false AS broker
FROM public.comisiones_devengadas c
UNION ALL
SELECT c.organization_id,'broker:'||c.id,c.liquidacion_id,c.broker_id,c.pago_factura_id,c.factura_id,
  c.embarque_id,round(c.comision_mxn,2),c.estado::text,true,true
FROM public.comisiones_broker c;
--> statement-breakpoint
REVOKE ALL ON public.lp_commission_origins FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_commission_support(p_org uuid,p_kind text,p_source text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  lines jsonb; total numeric; invalid boolean; c public.lp_commission_origins;
  amount numeric:=round((p_data->>'amount')::numeric,2);
BEGIN
  IF amount=0 AND p_data->>'state' IN ('active','cancelled') THEN
    -- El cero de KAM que conserva el espejo del broker no es una póliza.
    -- Si el origen se corrigió a cero, sí debe retirar la versión anterior.
    RETURN (p_data-'issue')||jsonb_build_object('state',CASE WHEN EXISTS (
      SELECT FROM public.lp_outbox q WHERE q.org=p_org AND q.kind=p_kind AND q.source=p_source
        AND q.payload->>'state' IN ('active','pending') AND (q.payload->>'amount')::numeric>0
    ) THEN 'cancelled' ELSE 'excluded' END);
  END IF;
  IF p_data->>'state' IS DISTINCT FROM 'active' THEN RETURN p_data; END IF;
  IF p_kind='commission' THEN
    SELECT * INTO STRICT c FROM public.lp_commission_origins o WHERE o.org=p_org AND o.source=p_source;
    p_data:=p_data||jsonb_build_object('paymentId',c.payment);
    IF NOT EXISTS (
      SELECT FROM public.pagos_factura p JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p.organization_id
      JOIN public.embarques e ON e.id=c.shipment AND e.organization_id=p.organization_id
      WHERE p.organization_id=p_org AND p.id=c.payment AND p.factura_id=c.invoice AND p.deleted_at IS NULL
        AND NOT public.pago_rep_anulado(p.estado_rep) AND p.ambiente IS DISTINCT FROM 'sandbox'
        AND f.deleted_at IS NULL AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
        AND f.ambiente IS DISTINCT FROM 'sandbox' AND f.uuid_estatus_sat IS DISTINCT FROM 'Cancelado'
        AND e.deleted_at IS NULL AND e.estado NOT IN ('Cancelado','Borrador','Cotización')
        AND (e.id=f.embarque_id OR EXISTS(SELECT FROM public.factura_embarques fe
          WHERE fe.organization_id=p_org AND fe.factura_id=f.id AND fe.embarque_id=e.id)
          OR EXISTS(SELECT FROM public.conceptos_factura cf WHERE cf.organization_id=p_org
            AND cf.factura_id=f.id AND cf.embarque_id=e.id AND cf.deleted_at IS NULL))
    ) OR c.beneficiary IS NULL THEN
      RETURN p_data||jsonb_build_object('state','pending','issue','Verifica el cobro, la factura y el expediente de la comisión');
    END IF;
  ELSE
    SELECT jsonb_agg(jsonb_build_object('source',o.source,'amount',o.amount) ORDER BY o.source),
      sum(o.amount),bool_or(o.state<>'Liquidada' OR o.beneficiary::text IS DISTINCT FROM p_data->>'thirdParty')
      INTO lines,total,invalid FROM public.lp_commission_origins o
      WHERE o.org=p_org AND o.settlement=replace(p_source,'broker:','')::uuid
        AND o.broker=(p_source LIKE 'broker:%') AND o.live AND o.amount>0;
    IF invalid OR total IS DISTINCT FROM amount THEN
      RETURN p_data||jsonb_build_object('state','pending','issue',coalesce(p_data->>'issue',
        'Verifica los devengos, el beneficiario y el importe de la liquidación'));
    END IF;
    p_data:=p_data||jsonb_build_object('commissions',lines);
  END IF;
  RETURN p_data;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_commission_support(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_before_accruals;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_before_accruals(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE data jsonb:=public.lp_source_before_accruals(p_org,p_kind,p_source,p_cutoff);
BEGIN
  IF p_kind IN ('accrual_income','accrual_cost') THEN
    RETURN public.lp_accrual(p_org,p_kind,p_source::uuid,p_cutoff,data);
  ELSIF p_kind IN ('commission','commission_payment') THEN
    RETURN public.lp_commission_support(p_org,p_kind,p_source,data);
  END IF;
  RETURN data;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- La misma clave de cola se actualiza si cambia la factura, el cobro, la
-- composición de una liquidación o el reparto de ingresos de la proforma.
ALTER FUNCTION public.lp_capture_row(text,jsonb) RENAME TO lp_capture_row_before_accruals;
--> statement-breakpoint
CREATE FUNCTION public.lp_capture_row(p_table text,r jsonb) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p_org uuid:=(r->>'organization_id')::uuid; origin uuid:=(r->>'id')::uuid; item record;
BEGIN
  PERFORM public.lp_capture_row_before_accruals(p_table,r);
  IF p_table NOT IN ('comisiones_devengadas','comisiones_broker','facturas','pagos_factura',
      'factura_embarques','conceptos_factura','conceptos_venta','proformas')
    OR NOT EXISTS (SELECT FROM public.lp_connections l WHERE l.org=p_org AND l.state IN ('active','paused')) THEN RETURN; END IF;
  IF p_table IN ('comisiones_devengadas','comisiones_broker') THEN
    IF r->>'liquidacion_id' IS NOT NULL THEN
      PERFORM public.lp_enqueue(p_org,'commission_payment',
        CASE WHEN p_table='comisiones_broker' THEN 'broker:' ELSE '' END||(r->>'liquidacion_id'));
    END IF;
  ELSIF p_table IN ('facturas','pagos_factura','factura_embarques','conceptos_factura') THEN
    FOR item IN SELECT o.source FROM public.lp_commission_origins o WHERE o.org=p_org AND
      (CASE p_table WHEN 'pagos_factura' THEN o.payment=origin WHEN 'facturas' THEN o.invoice=origin
       ELSE o.invoice=(r->>'factura_id')::uuid END) ORDER BY o.source
    LOOP
      PERFORM public.lp_enqueue(p_org,'commission',item.source);
    END LOOP;
  ELSIF p_table='conceptos_venta' AND r->>'proforma_id' IS NOT NULL THEN
    FOR item IN SELECT v.id FROM public.conceptos_venta v WHERE v.organization_id=p_org AND v.id<>origin
        AND v.proforma_id=(r->>'proforma_id')::uuid AND v.moneda::text=r->>'moneda' ORDER BY v.id
    LOOP PERFORM public.lp_enqueue(p_org,'accrual_income',item.id::text); END LOOP;
  END IF;
  IF p_table IN ('facturas','proformas','conceptos_factura') THEN
    FOR item IN SELECT v.id FROM public.proformas pr JOIN public.conceptos_venta v
        ON v.organization_id=pr.organization_id AND v.proforma_id=pr.id
      WHERE pr.organization_id=p_org AND pr.consolidada_en=CASE p_table
        WHEN 'proformas' THEN origin WHEN 'facturas' THEN (r->>'proforma_id')::uuid
        ELSE (r->>'proforma_id_origen')::uuid END ORDER BY v.id
    LOOP PERFORM public.lp_enqueue(p_org,'accrual_income',item.id::text); END LOOP;
  END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_capture_row(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Revisar el mes de la baja aunque el devengo haya nacido antes. En semilla
-- completa el cero inicial tampoco debe producir una propuesta vacía.
CREATE OR REPLACE FUNCTION public.lp_history_sources(p_org uuid,p_cutoff date,p_month date)
RETURNS TABLE(kind text,source text,doc jsonb)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE item record;
BEGIN
  FOR item IN SELECT s.kind,s.id,s.variant,s.day,s.state FROM public.lp_financial_sources s
      WHERE s.organization_id=p_org AND s.state<>'excluded'
        AND (s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
        AND (p_month IS NULL OR s.day IS NULL OR s.day<p_month+interval '1 month'
             OR (s.kind='rep' AND s.variant='' AND s.state='active'))
        AND (p_month IS NULL OR s.day IS NULL OR s.day>=p_month OR p_month<=p_cutoff
             OR s.state='cancelled' OR s.kind IN ('accrual_cost','accrual_income')
             OR s.variant='bank' OR s.kind='rep')
      ORDER BY s.kind,s.id,s.variant
  LOOP
    kind:=item.kind;
    source:=CASE WHEN item.variant='' THEN '' ELSE item.variant||':' END||item.id::text;
    IF item.variant='opening' THEN
      CONTINUE WHEN public.lp_bank_opening(p_org,kind,source,p_cutoff,'{}')->>'state'='excluded';
    ELSIF item.day<p_cutoff AND kind IN ('sale','purchase') THEN
      CONTINUE WHEN public.lp_open_at(p_org,kind,item.id,p_cutoff-1)=0;
    ELSIF item.day<p_cutoff AND item.state<>'active' AND kind NOT IN ('accrual_cost','accrual_income') THEN CONTINUE;
    END IF;
    doc:=NULL;
    IF p_month IS NOT NULL OR kind IN ('commission','commission_payment','accrual_cost','accrual_income') OR (kind='advance' AND item.day<p_cutoff) THEN
      doc:=public.lp_source(p_org,kind,source,p_cutoff);
      CONTINUE WHEN doc->>'state'='excluded';
      CONTINUE WHEN p_month IS NOT NULL AND public.lp_history_month(p_cutoff,doc) IS DISTINCT FROM p_month;
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;
