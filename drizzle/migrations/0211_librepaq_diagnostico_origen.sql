-- Lectura a través de librepaq-sync tras validar org_scope, rol del cliente y RFC.
-- Toda la información sale de una misma instantánea. No prepara ni reenvía eventos.
CREATE FUNCTION public.lp_origin_inspection(p_org uuid,p_scope text,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff_day date; result jsonb; draft_issue text;
BEGIN
  IF p_scope IS NULL OR p_scope NOT IN ('shipment','sale','purchase') OR p_id IS NULL THEN
    RAISE EXCEPTION 'LC_INVALID_SOURCE';
  END IF;
  SELECT cutoff INTO cutoff_day FROM public.lp_connections
    WHERE org=p_org AND company IS NOT NULL AND state IN ('active','paused');
  IF NOT FOUND THEN RETURN jsonb_build_object('linked',false,'events','[]'::jsonb); END IF;
  IF p_scope='sale' THEN
    SELECT CASE
      WHEN f.fecha_emision IS NULL THEN 'Confirma la fecha fiscal de la venta.'
      WHEN f.fecha_emision<cutoff_day THEN 'La fecha es anterior al corte. Revisa si corresponde a un saldo inicial.'
      WHEN f.moneda::text<>'MXN' AND coalesce(public.lp_rate(f.moneda::text,f.tipo_cambio,f.fecha_emision),0)<=0
        THEN 'Falta la paridad documental o histórica de la fecha de emisión.'
      WHEN f.embarque_id IS NULL AND EXISTS (
        SELECT FROM public.conceptos_factura cf WHERE cf.organization_id=p_org AND cf.factura_id=f.id
          AND cf.deleted_at IS NULL AND cf.total>0 AND cf.embarque_id IS NULL
      ) THEN 'Hay conceptos sin embarque. Confirma su distribución antes de timbrar.'
    END INTO draft_issue FROM public.facturas f WHERE f.organization_id=p_org AND f.id=p_id
      AND f.deleted_at IS NULL AND f.estado='Borrador' AND f.ambiente IS DISTINCT FROM 'sandbox';
    IF draft_issue IS NOT NULL THEN
      RETURN jsonb_build_object('linked',true,'events','[]'::jsonb,'draftIssue',draft_issue);
    END IF;
  END IF;
  IF p_scope='shipment' AND NOT EXISTS (
    SELECT FROM public.embarques WHERE organization_id=p_org AND id=p_id AND deleted_at IS NULL
  ) THEN RETURN jsonb_build_object('linked',true,'events','[]'::jsonb); END IF;

  WITH invoices AS MATERIALIZED (
    SELECT f.id,'sale'::text AS kind FROM public.facturas f
    WHERE f.organization_id=p_org AND (
      (p_scope='sale' AND f.id=p_id) OR (p_scope='shipment' AND (f.embarque_id=p_id OR EXISTS (
        SELECT FROM public.conceptos_factura c WHERE c.organization_id=p_org AND c.factura_id=f.id
        AND c.embarque_id=p_id AND c.deleted_at IS NULL))))
    UNION ALL
    SELECT f.id,'purchase' FROM public.proveedor_facturas f
    WHERE f.organization_id=p_org AND (
      (p_scope='purchase' AND f.id=p_id) OR (p_scope='shipment' AND (f.embarque_id=p_id OR EXISTS (
        SELECT FROM public.proveedor_facturas_conceptos a JOIN public.conceptos_costo c
          ON c.organization_id=p_org AND c.id=a.concepto_costo_id AND c.deleted_at IS NULL
        WHERE a.organization_id=p_org AND a.proveedor_factura_id=f.id AND c.embarque_id=p_id))))
  ), commissions AS MATERIALIZED (
    SELECT * FROM public.lp_commission_origins c WHERE p_scope='shipment' AND c.org=p_org AND c.shipment=p_id
  ), candidates(kind,source) AS (
    SELECT i.kind,i.id::text FROM invoices i
    UNION
    SELECT 'accrual_income',v.id::text FROM public.conceptos_venta v
      WHERE p_scope='shipment' AND v.organization_id=p_org AND v.embarque_id=p_id
    UNION
    SELECT 'accrual_cost',c.id::text FROM public.conceptos_costo c
      WHERE p_scope='shipment' AND c.organization_id=p_org AND c.embarque_id=p_id
    UNION
    SELECT 'commission',source FROM commissions
    UNION
    SELECT 'commission_payment',CASE WHEN broker THEN 'broker:' ELSE '' END||settlement FROM commissions WHERE settlement IS NOT NULL
    UNION
    SELECT t.kind,CASE WHEN p.lote_id IS NULL THEN p.id::text ELSE 'lot:'||p.lote_id END
      FROM public.pagos_factura p JOIN invoices i ON i.kind='sale' AND i.id=p.factura_id
      CROSS JOIN (VALUES ('receipt'),('rep')) t(kind) WHERE p.organization_id=p_org
    UNION
    SELECT CASE WHEN p.es_ajuste THEN 'adjustment' ELSE 'payment' END,
      CASE WHEN p.lote_id IS NULL THEN p.id::text ELSE 'lot:'||p.lote_id END FROM public.pagos_proveedor p
      JOIN invoices i ON i.kind='purchase' AND i.id=p.proveedor_factura_id WHERE p.organization_id=p_org
    UNION
    SELECT 'rep','supplier:'||p.id FROM public.pagos_proveedor p
      JOIN invoices i ON i.kind='purchase' AND i.id=p.proveedor_factura_id WHERE p.organization_id=p_org
  ), current_rows AS MATERIALIZED (
    SELECT s.kind,s.source,q.id,q.version,q.status,q.poliza_id,q.reason,
      coalesce(q.payload,public.lp_source(p_org,s.kind,s.source,cutoff_day)) AS doc
    FROM candidates s
    LEFT JOIN LATERAL (
      SELECT * FROM public.lp_outbox b WHERE b.org=p_org AND b.kind=s.kind AND b.source=s.source
      ORDER BY b.version DESC LIMIT 1
    ) q ON true
    WHERE q.payload IS NOT NULL OR EXISTS (
      SELECT FROM public.lp_financial_sources f WHERE f.organization_id=p_org AND f.kind=s.kind
        AND f.id=split_part(s.source,':',-1)::uuid
        AND f.variant=CASE WHEN position(':' IN s.source)>0 THEN split_part(s.source,':',1) ELSE '' END
        AND (f.state<>'excluded' OR q.id IS NOT NULL)
    )
  ), projected AS (
    SELECT r.*,CASE
      WHEN p_scope<>'shipment' THEN NULL
      WHEN r.kind='commission_payment' THEN (SELECT sum((a->>'amount')::numeric)
        FROM jsonb_array_elements(r.doc->'commissions') a JOIN commissions c ON c.source=a->>'source')
      WHEN r.kind='commission' THEN (r.doc->>'amount')::numeric
      ELSE (SELECT sum((a->>'amount')::numeric) FROM jsonb_array_elements(r.doc->'allocations') a
        WHERE a->>'shipmentId'=p_id::text) END AS share
    FROM current_rows r WHERE r.doc IS NOT NULL AND (r.doc->>'state'<>'excluded' OR r.id IS NOT NULL)
  )
  SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'kind',r.kind,'source',r.source,'id',r.id,'version',r.version,'status',r.status,
    'polizaId',r.poliza_id,'issue',coalesce(nullif(r.doc->>'issue',''),r.reason),
    'state',r.doc->'state','reference',r.doc->'reference','date',r.doc->'date',
    'amount',r.doc->'amount','currency',r.doc->'currency','rate',r.doc->'rate','uuid',r.doc->'uuid',
    'foreign',r.doc->'foreign','support',r.doc->'support','bankId',r.doc->'bankId',
    'originalAmount',r.doc->'originalAmount','coveredAmount',r.doc->'coveredAmount','coveredOn',r.doc->'coveredOn',
    'cancelledOn',r.doc->'cancelledOn','allocations',r.doc->'allocations','shipmentAmount',r.share,
    'commissions',r.doc->'commissions','method',r.doc->'method'
  )) ORDER BY r.doc->>'date',r.kind,r.source) INTO result
  FROM projected r WHERE p_scope<>'shipment' OR r.kind NOT IN ('sale','purchase')
    OR r.share IS NOT NULL OR jsonb_array_length(coalesce(r.doc->'allocations','[]'))=0;
  RETURN jsonb_build_object('linked',true,'events',coalesce(result,'[]'::jsonb));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_origin_inspection(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_origin_inspection(uuid,text,uuid) TO service_role;
