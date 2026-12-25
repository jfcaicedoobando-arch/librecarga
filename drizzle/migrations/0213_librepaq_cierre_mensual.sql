-- Consultas sin escrituras. El origen se verifica contra la última versión de
-- cada clave y nunca a partir del solo hecho de que ambos importes coincidan.
CREATE FUNCTION public.lp_closing_cutoff(p_org uuid,p_period date) RETURNS date
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE cutoff_day date;
BEGIN
  SELECT c.cutoff INTO cutoff_day FROM public.lp_connections c
    WHERE c.org=p_org AND c.state IN ('paused','active');
  IF cutoff_day IS NULL OR p_period IS NULL OR NOT isfinite(p_period)
    OR p_period<cutoff_day OR p_period>public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'Verifica la vinculación, el corte y la fecha de conciliación' USING ERRCODE='22023';
  END IF;
  RETURN cutoff_day;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_closing_cutoff(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- No consultar archivos ni reconstruir los adjuntos de la cola. La huella de
-- origen incluye sus revisiones de Storage. Limitar el JSON histórico a la última
-- versión y evaluar lp_source una sola vez por clave. Reutilizar el plan
-- de lectura de la vista de fuentes únicamente dentro de este auxiliar.
CREATE FUNCTION public.lp_closing_coverage(p_org uuid,p_period date,p_cutoff date)
RETURNS TABLE(kind text,source text,day text,reference text,currency text,nominal numeric,
              rate numeric,parts jsonb,issue text,awaiting_delivery boolean)
LANGUAGE sql STABLE SET search_path='' SET plan_cache_mode='force_generic_plan' AS $$
 WITH latest AS MATERIALIZED (
   SELECT DISTINCT ON (q.kind,q.source) q.kind,q.source,q.status,q.seq,q.source_digest,q.payload
   FROM public.lp_outbox q WHERE q.org=p_org
   ORDER BY q.kind,q.source,q.version DESC
 ), raw AS (
   SELECT s.kind,CASE WHEN s.variant='' THEN '' ELSE s.variant||':' END||s.id::text AS source,
     s.day,s.state,s.variant FROM public.lp_financial_sources s WHERE s.organization_id=p_org
 ), docs AS MATERIALIZED (
   SELECT kind,source,q.status,q.seq,q.source_digest,q.payload,s.source IS NULL AS orphan,
     CASE WHEN s.source IS NULL THEN q.payload
          WHEN s.variant='opening' THEN public.lp_bank_opening(p_org,kind,source,p_cutoff,'{}')
          ELSE public.lp_source(p_org,kind,source,p_cutoff) END AS doc
   FROM raw s FULL JOIN latest q USING(kind,source)
   WHERE (s.day IS NULL OR s.day<=p_period OR s.kind='rep')
     AND (q.status IS NOT NULL OR (s.state<>'excluded' AND
       (s.day IS NULL OR s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income')
        OR s.variant='opening')))
 ), dated AS (
   SELECT d.*,CASE WHEN d.doc->>'reclassifiedOn' IS NOT NULL THEN greatest(d.doc->>'date',d.doc->>'reclassifiedOn')
       WHEN d.doc->>'state'='active' THEN coalesce(d.doc->>'paymentOn',d.doc->>'date')
       WHEN d.doc->>'state'='cancelled' AND d.doc->>'cancelledOn'<=p_period::text THEN d.doc->>'cancelledOn'
       ELSE d.doc->>'date' END AS origin_day,
     CASE WHEN d.kind IN ('sale','sale_credit','purchase','purchase_credit')
       THEN nullif(upper(btrim(d.doc->>'uuid')),'') END AS fiscal_id
   FROM docs d
   WHERE d.doc->>'state' IS DISTINCT FROM 'excluded'
     AND NOT (d.orphan AND d.status='superseded')
 ), due AS (
   SELECT d.*,count(*) OVER (PARTITION BY fiscal_id) AS copies,
     count(*) OVER (PARTITION BY d.kind,d.source) AS origins
   FROM dated d WHERE d.origin_day IS NULL OR d.origin_day<=p_period::text
 )
 SELECT d.kind,d.source,d.origin_day,coalesce(nullif(d.doc->>'reference',''),d.source),
   d.doc->>'currency',
   CASE WHEN jsonb_typeof(d.doc->'amount')='number' THEN (d.doc->>'amount')::numeric END,
   CASE WHEN jsonb_typeof(d.doc->'rate')='number' THEN (d.doc->>'rate')::numeric END,
   d.doc->'allocations',
   CASE
     WHEN d.origins>1 OR (d.fiscal_id IS NOT NULL AND d.copies>1) THEN 'duplicate'
     WHEN d.orphan THEN 'missing_source'
     WHEN d.doc->>'state'='cancelled' AND (d.doc->>'cancelledOn' IS NULL OR
        (d.kind IN ('sale','purchase','sale_credit','purchase_credit','rep')
          AND d.doc->>'foreign' IS DISTINCT FROM 'true'
          AND d.doc->>'fiscalCancellationConfirmed' IS DISTINCT FROM 'true')) THEN 'cancelled'
     WHEN d.doc->>'state'<>'cancelled' AND d.doc->>'currency' IN ('USD','EUR')
       AND coalesce((d.doc->>'rate')::numeric,0)<=1 THEN 'missing_rate'
     -- El REP de proveedor se completa en la Bóveda. La cartola se verifica
     -- al enviar. En ambos casos sólo vale un acuse final de la misma huella.
     WHEN d.doc->>'state'='pending' AND d.status IN ('approved','linked') AND d.payload IS NOT NULL
       AND ((d.kind='rep' AND d.source LIKE 'supplier:%' AND d.payload->>'state'='pending'
             AND d.doc->>'_invoice_xml' IS NOT NULL AND d.doc->>'relatedUuid' IS NOT NULL)
          OR (d.source LIKE 'bank:%' AND d.doc->>'category'='banco_sin_aplicacion'
             AND d.doc->>'issue' IS NULL AND d.payload->>'state'='active'))
       AND public.lp_history_action(d.status,d.source_digest,d.payload,d.doc)='unchanged' THEN NULL
     WHEN d.origin_day IS NULL OR d.doc->>'state' IS NULL OR d.doc->>'state' NOT IN ('active','cancelled')
       OR nullif(d.doc->>'issue','') IS NOT NULL
       OR (d.doc->>'state'='active' AND d.kind IN ('sale','purchase','sale_credit','purchase_credit','rep')
         AND CASE WHEN d.doc->>'foreign'='true' THEN nullif(d.doc->>'_pdf','') IS NULL
         ELSE nullif(d.doc->>'_xml','') IS NULL AND nullif(d.doc->>'_invoice_xml','') IS NULL
            AND nullif(d.payload->>'xml','') IS NULL END)
       THEN 'incomplete'
     WHEN d.status IS NULL OR d.status='superseded' THEN 'not_seeded'
     WHEN d.status IN ('failed','blocked','rejected','pending') THEN d.status
     WHEN d.status IN ('queued','sending','retry') THEN 'in_transit'
     WHEN d.status NOT IN ('approved','linked') THEN 'incomplete'
     WHEN public.lp_history_action(d.status,d.source_digest,d.payload,d.doc)<>'unchanged'
       OR d.payload IS NULL THEN 'source_changed'
   END,d.status IN ('queued','sending','retry','failed') AND d.seq=0
 FROM due d
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_closing_coverage(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_closing_summary(p_org uuid,p_period date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  cutoff_day date:=public.lp_closing_cutoff(p_org,p_period);
  expected jsonb:=public.lp_balances(p_org,p_period);
  result jsonb;
BEGIN
  -- Los grupos son disjuntos. Un auxiliar sin datos verificables conserva NULL.
  SELECT jsonb_build_object('expected',jsonb_build_object(
      'cxc',expected->'cxc','cxp',expected->'cxp','banks',expected->'banks',
      'revenue',expected->'revenue','costs',expected->'costs'),
    'cutoff',cutoff_day,'asOf',to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'sources',count(*),'covered',count(*)-count(issue),
    'incomplete',count(issue)-count(*) FILTER (WHERE awaiting_delivery),
    'unacknowledged',count(*) FILTER (WHERE awaiting_delivery))
  INTO result FROM public.lp_closing_coverage(p_org,p_period,cutoff_day);
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_closing_summary(uuid,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_closing_summary(uuid,date) TO service_role;
--> statement-breakpoint
-- Mismos cortes y signos de lp_balances (0174). Cartera y bancos son saldos.
-- Ingresos y costos son flujos netos desde el día 1, con baja al mes que corresponde.
-- Cada consulta calcula sólo su indicador. Se conservan UUID de la cola y
-- referencias sin devolver documentos originales, rutas o datos de adjuntos.
CREATE FUNCTION public.lp_closing_components(p_org uuid,p_period date,p_metric text)
RETURNS TABLE(kind text,source text,day text,reference text,currency text,nominal numeric,
              rate numeric,parts jsonb,value numeric)
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH docs AS MATERIALIZED (
   SELECT s.kind,s.id,s.day,s.reference,s.currency,public.lp_rate(s.currency,s.doc_rate,s.day) AS rate,
     (s.details->>'_end')::date AS ended,(s.details->>'_base')::numeric AS base,s.state,
     date_trunc('month',p_period::timestamp)::date AS first_day
   FROM public.lp_financial_sources s WHERE s.organization_id=p_org
     AND ((p_metric='cxc' AND s.kind='sale') OR (p_metric='cxp' AND s.kind='purchase')
       OR (p_metric='revenue' AND s.kind IN ('sale','sale_credit'))
       OR (p_metric='costs' AND s.kind IN ('purchase','purchase_credit')))
     AND s.day<=p_period AND s.state<>'excluded' AND NOT coalesce((s.details->>'_sandbox')::boolean,false)
     AND (p_metric IN ('cxc','cxp') OR s.day>=date_trunc('month',p_period::timestamp)::date
       OR (s.details->>'_end')::date BETWEEN date_trunc('month',p_period::timestamp)::date AND p_period)
 ), debt AS MATERIALIZED (
   SELECT d.*,public.lp_open_at(p_org,d.kind,d.id,p_period) AS bal
   FROM docs d WHERE p_metric IN ('cxc','cxp')
 ), activity AS (
   SELECT d.*, (CASE WHEN d.day>=d.first_day THEN 1 ELSE 0 END
     - CASE WHEN d.ended BETWEEN d.first_day AND p_period THEN 1 ELSE 0 END)
     * CASE WHEN d.kind IN ('sale_credit','purchase_credit') THEN -1 ELSE 1 END AS sign
   FROM docs d WHERE p_metric IN ('revenue','costs') AND (d.state<>'cancelled' OR d.ended IS NOT NULL)
 ), allocation AS MATERIALIZED (
   SELECT a.*,round(a.base*a.rate,2) AS mxn,public.lp_document_split(p_org,a.kind,a.id,a.base) AS parts
   FROM activity a WHERE a.sign<>0
 ), banks AS MATERIALIZED (
   SELECT b.id,b.alias,b.moneda::text AS currency,b.saldo_inicial,
     public.lp_bank_at(p_org,b.id,p_period) AS bal,public.lp_rate(b.moneda::text,NULL,p_period) AS rate
   FROM public.cuentas_bancarias b WHERE p_metric='banks' AND b.organization_id=p_org AND b.fecha_saldo_inicial<=p_period
     AND (b.deleted_at IS NULL OR public.lp_day(b.deleted_at)>p_period)
 ), actual AS (
   SELECT b.*,CASE WHEN b.bal=0 THEN 0 ELSE b.bal*b.rate END AS pesos FROM banks b
 )
 SELECT d.kind,d.id::text,d.day::text,d.reference,d.currency,d.bal,d.rate,
   public.lp_document_split(p_org,d.kind,d.id,d.base),round(d.bal*d.rate,2)
 FROM debt d WHERE d.bal IS DISTINCT FROM 0
 UNION ALL
 SELECT a.kind,a.id::text,(CASE WHEN a.day<a.first_day THEN a.ended ELSE a.day END)::text,
   a.reference,a.currency,a.sign*a.base,a.rate,a.parts,
   a.sign * CASE WHEN NOT (a.parts @> '[{"thirdParty":true}]'::jsonb) THEN a.mxn ELSE (
     -- Distribuir el residuo en centavos antes de restar la parte de terceros.
     WITH weights AS (
       SELECT i,part->>'thirdParty' IS DISTINCT FROM 'true' AS own,round((part->>'amount')::numeric*100) AS w
       FROM jsonb_array_elements(a.parts) WITH ORDINALITY AS item(part,i)
     ), portions AS (
       SELECT own,div(a.mxn*100*w,tot) AS cents,
         row_number() OVER (ORDER BY mod(a.mxn*100*w,tot) DESC,i) AS priority
       FROM (SELECT *,nullif(sum(w) OVER (),0) AS tot FROM weights) weighted
     ), distributed AS (
       SELECT own,cents + CASE WHEN priority<=a.mxn*100-sum(cents) OVER () THEN 1 ELSE 0 END AS final
       FROM portions
     )
     SELECT CASE WHEN (SELECT sum(w)=round(a.base*100) AND min(w)>0 FROM weights)
                       AND a.mxn IS NOT NULL
                 THEN round(coalesce(sum(final) FILTER (WHERE own),0)/100,2) END
     FROM distributed
   ) END
 FROM allocation a
 UNION ALL
 -- El banco se redondea sobre el total. Asignar el residuo por diferencia de
 -- acumulados en orden estable equivale al redondeo único del auxiliar.
 SELECT CASE WHEN a.saldo_inicial<0 THEN 'payment' ELSE 'receipt' END,'opening:'||a.id,
   p_period::text,a.alias,a.currency,a.bal,a.rate,NULL::jsonb,
   CASE WHEN a.pesos IS NOT NULL THEN round(sum(a.pesos) OVER (ORDER BY a.id),2)
     -round(coalesce(sum(a.pesos) OVER (ORDER BY a.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0),2) END
 FROM actual a
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_closing_components(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_closing_detail(p_org uuid,p_period date,p_page integer DEFAULT 0,p_metric text DEFAULT 'missing')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  cutoff_day date:=public.lp_closing_cutoff(p_org,p_period);
  result jsonb;
BEGIN
  IF p_page IS NULL OR p_page<0 OR p_metric IS NULL
      OR p_metric NOT IN ('cxc','cxp','banks','revenue','costs','missing') THEN
    RAISE EXCEPTION 'Verifica el indicador y la página' USING ERRCODE='22023';
  END IF;
  WITH entries AS MATERIALIZED (
    SELECT c.kind,c.source,c.day,c.reference,c.currency,c.nominal,c.rate,c.parts,c.issue,NULL::numeric AS value
    FROM public.lp_closing_coverage(p_org,p_period,cutoff_day) c
      WHERE p_metric='missing' AND c.issue IS NOT NULL
    UNION ALL
    SELECT c.kind,c.source,c.day,c.reference,c.currency,c.nominal,c.rate,c.parts,
      CASE WHEN c.value IS NULL THEN CASE WHEN c.rate IS NULL THEN 'missing_rate' ELSE 'incomplete' END END,c.value
    FROM public.lp_closing_components(p_org,p_period,p_metric) c WHERE p_metric<>'missing'
  ), page AS (
    SELECT * FROM entries ORDER BY day DESC NULLS FIRST,kind,source LIMIT 50 OFFSET p_page::bigint*50
  ), context AS (
    SELECT p.*,q.id,q.version,q.status,
      ARRAY(SELECT DISTINCT e.id FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(p.parts)='array' THEN p.parts ELSE '[]'::jsonb END) a
        JOIN public.embarques e ON e.organization_id=p_org AND e.id::text=a->>'shipmentId'
        ORDER BY e.id) AS ships
    FROM page p LEFT JOIN LATERAL (
      SELECT o.id,o.version,o.status FROM public.lp_outbox o
      WHERE o.org=p_org AND o.kind=p.kind AND o.source=p.source ORDER BY o.version DESC LIMIT 1
    ) q ON true
  )
  SELECT jsonb_build_object('count',(SELECT count(*) FROM entries),'page',p_page,'pageSize',50,
    'rows',coalesce(jsonb_agg(jsonb_build_object(
      'metric',p_metric,'kind',c.kind,'source',c.source,'event_id',c.id,'version',c.version,
      'status',c.status,'reference',c.reference,'date',c.day,
      'shipmentId',CASE WHEN cardinality(c.ships)=1 THEN c.ships[1] END,'shipmentIds',c.ships,
      'value',c.value,'currency',c.currency,'nominal',c.nominal,'rate',c.rate,'issue',c.issue)
      ORDER BY c.day DESC NULLS FIRST,c.kind,c.source),'[]'::jsonb))
    INTO result FROM context c;
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_closing_detail(uuid,date,integer,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_closing_detail(uuid,date,integer,text) TO service_role;
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
