-- Tres tandas por minuto para dejar espacio a las consultas de control
-- y de documentos que acompañan a los avisos de cada ejecución.
CREATE OR REPLACE FUNCTION public.lp_claim(p_org uuid) RETURNS SETOF public.lp_outbox
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH candidates AS (
    SELECT q.id FROM public.lp_outbox q
    JOIN public.lp_connections c ON c.org=q.org AND c.state='active' AND NOT c.suspended AND NOT c.remote_suspended
    WHERE q.org=p_org AND q.status IN ('queued','retry','sending') AND q.next_attempt<=clock_timestamp()
      AND CASE WHEN c.history_month IS NULL THEN true WHEN q.history_month=c.history_month
        THEN public.lp_history_month(c.cutoff,coalesce(q.payload,public.lp_source(q.org,q.kind,q.source,c.cutoff)))=c.history_month
        ELSE false END
    ORDER BY q.version LIMIT 20 FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.lp_outbox q SET status='sending',attempts=attempts+1,next_attempt=now()+interval '3 minutes'
    FROM candidates WHERE candidates.id=q.id RETURNING q.*
$$;
--> statement-breakpoint
-- Mantener el mismo trabajo, comando, tiempo de espera y estado.
DO $schedule$
DECLARE
  job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  SELECT jobid INTO job_id FROM cron.job WHERE jobname='librepaq-sync';
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM cron.alter_job(job_id, schedule := '20 seconds');
END $schedule$;
