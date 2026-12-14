-- Una cuenta vacía no necesita valuación. Un importe desconocido sigue sin conciliar.
CREATE OR REPLACE FUNCTION public.lp_balances(p_org uuid,p_period date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH cut AS (SELECT date_trunc('month',p_period)::date AS first_day), docs AS (
   SELECT s.*,public.lp_rate(s.currency,s.doc_rate,s.day) AS rate,(s.details->>'_end')::date AS ended,
     (s.details->>'_base')::numeric AS base
   FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind IN ('sale','purchase','sale_credit','purchase_credit')
     AND s.day<=p_period AND s.state<>'excluded' AND coalesce((s.details->>'_sandbox')::boolean,false)=false
 ), debt AS (
   SELECT kind,public.lp_open_at(p_org,kind,id,p_period) AS bal,rate FROM docs WHERE kind IN ('sale','purchase')
 ), activity AS (
   SELECT d.kind,d.id,d.amount,d.rate,d.base, (CASE WHEN d.day>=c.first_day THEN 1 ELSE 0 END
     - CASE WHEN d.ended BETWEEN c.first_day AND p_period THEN 1 ELSE 0 END)
     * CASE WHEN d.kind IN ('sale_credit','purchase_credit') THEN -1 ELSE 1 END AS sign
   FROM docs d CROSS JOIN cut c WHERE d.state<>'cancelled' OR d.ended IS NOT NULL
 ), allocation AS MATERIALIZED (
   SELECT kind,sign,round(base*rate,2) AS mxn,base AS amount,public.lp_document_split(p_org,kind,id,base) AS parts
   FROM activity WHERE sign<>0
 ), components AS (
   SELECT CASE kind WHEN 'sale' THEN 'cxc' ELSE 'cxp' END AS metric,round(bal*rate,2) AS value
   FROM debt WHERE bal IS DISTINCT FROM 0
   UNION ALL
   SELECT CASE WHEN a.kind IN ('sale','sale_credit') THEN 'revenue' ELSE 'costs' END,
     a.sign * CASE WHEN NOT (a.parts @> '[{"thirdParty":true}]'::jsonb) THEN a.mxn ELSE (
       -- Misma distribución en centavos y desempate que LibrePaq (distribucion.ts).
       -- Un reparto incompleto no debe hacer parecer conciliado un documento.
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
       SELECT CASE WHEN (SELECT sum(w)=round(a.amount*100) AND min(w)>0 FROM weights)
                         AND a.mxn IS NOT NULL
                   THEN coalesce(sum(final) FILTER (WHERE own),0)/100 END
       FROM distributed
     ) END
   FROM allocation a
   UNION ALL
   SELECT 'banks',CASE WHEN nominal.balance=0 THEN 0
     ELSE nominal.balance*public.lp_rate(b.moneda::text,NULL,p_period) END
   FROM public.cuentas_bancarias b CROSS JOIN LATERAL (SELECT public.lp_bank_at(p_org,b.id,p_period) AS balance OFFSET 0) nominal WHERE b.organization_id=p_org AND b.fecha_saldo_inicial<=p_period
    AND (b.deleted_at IS NULL OR public.lp_day(b.deleted_at)>p_period)
 ), totals AS (
   SELECT metric,CASE WHEN count(*)=count(value) THEN round(sum(value),2) END AS total FROM components GROUP BY metric
 )
 SELECT jsonb_object_agg(keys.key,CASE WHEN t.metric IS NULL THEN 0 ELSE t.total END)
 FROM unnest(ARRAY['cxc','cxp','banks','revenue','costs']) keys(key) LEFT JOIN totals t ON t.metric=keys.key;
$$;
