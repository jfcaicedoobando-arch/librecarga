-- Los pendientes sin acuse no forman parte de la contabilidad de destino.
-- Incluir la última versión por origen, incluso antes de materializar su payload.
CREATE FUNCTION public.lp_closing_origin(p_org uuid, p_period date, p_page integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH pending AS MATERIALIZED (
    SELECT q.id,q.version,q.kind,q.status,q.source,c.cutoff,
           coalesce(q.payload,public.lp_source(q.org,q.kind,q.source,c.cutoff)) AS doc
      FROM public.lp_connections c JOIN public.lp_outbox q ON q.org=c.org
     WHERE c.org=p_org AND c.state IN ('active','paused') AND c.cutoff<=p_period
       AND q.status IN ('queued','sending','retry','failed')
       AND NOT EXISTS (SELECT FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
         AND n.source=q.source AND n.version>q.version)
  ), dated AS (
    SELECT id AS event_id,version,kind,status,coalesce(nullif(doc->>'reference',''),source) AS reference,
      CASE WHEN doc->>'state'='cancelled' THEN coalesce(nullif(doc->>'cancelledOn',''),doc->>'date')
           WHEN kind='rep' THEN coalesce(nullif(doc->>'paymentOn',''),doc->>'date')
           ELSE greatest(doc->>'date',doc->>'reclassifiedOn',cutoff::text) END AS day
    FROM pending
    WHERE doc->>'state' IS DISTINCT FROM 'excluded' OR status='failed'
  ), due AS MATERIALIZED (
    SELECT * FROM dated WHERE day IS NULL OR day<=p_period::text
  ), page AS (
    SELECT * FROM due ORDER BY version DESC LIMIT 51 OFFSET (greatest(0,p_page)::bigint*50)
  )
  SELECT jsonb_build_object('count',(SELECT count(*) FROM due),
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY version DESC) FROM page),'[]'::jsonb))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_closing_origin(uuid,date,integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_closing_origin(uuid,date,integer) TO service_role;
