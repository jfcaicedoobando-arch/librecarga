-- Conciliar al centavo por documento como en las partidas ya registradas.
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
   SELECT d.kind,d.rate,d.base, (CASE WHEN d.day>=c.first_day THEN 1 ELSE 0 END
     - CASE WHEN d.ended BETWEEN c.first_day AND p_period THEN 1 ELSE 0 END)
     * CASE WHEN d.kind IN ('sale_credit','purchase_credit') THEN -1 ELSE 1 END AS sign
   FROM docs d CROSS JOIN cut c WHERE d.state<>'cancelled' OR d.ended IS NOT NULL
 ), components AS (
   SELECT CASE kind WHEN 'sale' THEN 'cxc' ELSE 'cxp' END AS metric,round(bal*rate,2) AS value
   FROM debt WHERE bal IS DISTINCT FROM 0
   UNION ALL
   SELECT CASE WHEN kind IN ('sale','sale_credit') THEN 'revenue' ELSE 'costs' END,round(base*rate,2)*sign FROM activity WHERE sign<>0
   UNION ALL
   SELECT 'banks',public.lp_bank_at(p_org,b.id,p_period)*public.lp_rate(b.moneda::text,NULL,p_period)
   FROM public.cuentas_bancarias b WHERE b.organization_id=p_org AND b.fecha_saldo_inicial<=p_period
    AND (b.deleted_at IS NULL OR public.lp_day(b.deleted_at)>p_period)
 ), totals AS (
   SELECT metric,CASE WHEN count(*)=count(value) THEN round(sum(value),2) END AS total FROM components GROUP BY metric
 )
 SELECT jsonb_object_agg(keys.key,CASE WHEN t.metric IS NULL THEN 0 ELSE t.total END)
 FROM unnest(ARRAY['cxc','cxp','banks','revenue','costs']) keys(key) LEFT JOIN totals t ON t.metric=keys.key;
$$;
