-- Hasta 60 avisos por empresa y ciclo. Conserva la reserva de tres minutos,
-- las pausas, el mes seleccionado y los reintentos en orden de versión.
CREATE OR REPLACE FUNCTION public.lp_claim(p_org uuid) RETURNS SETOF public.lp_outbox
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH candidates AS (
    SELECT q.id FROM public.lp_outbox q
    JOIN public.lp_connections c ON c.org=q.org AND c.state='active' AND NOT c.suspended AND NOT c.remote_suspended
    WHERE q.org=p_org AND q.status IN ('queued','retry','sending') AND q.next_attempt<=clock_timestamp()
      AND CASE WHEN c.history_month IS NULL THEN true WHEN q.history_month=c.history_month
        THEN public.lp_history_month(c.cutoff,coalesce(q.payload,public.lp_source(q.org,q.kind,q.source,c.cutoff)))=c.history_month
        ELSE false END
    ORDER BY q.version LIMIT 60 FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.lp_outbox q SET status='sending',attempts=attempts+1,next_attempt=now()+interval '3 minutes'
    FROM candidates WHERE candidates.id=q.id RETURNING q.*
$$;
--> statement-breakpoint
-- No crear tareas en instalaciones sin el programador. Mantener el mismo
-- trabajo y su estado. La espera HTTP queda por debajo de la reserva.
DO $schedule$
DECLARE
  job_id bigint;
  job_command text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  SELECT jobid, command INTO job_id, job_command
    FROM cron.job WHERE jobname='librepaq-sync';
  IF NOT FOUND THEN RETURN; END IF;
  IF job_command NOT LIKE '%timeout_milliseconds := 55000)%'
     AND job_command NOT LIKE '%timeout_milliseconds := 120000)%' THEN
    RAISE EXCEPTION 'Revisa la espera HTTP de librepaq-sync antes de cambiar la cadencia';
  END IF;
  PERFORM cron.alter_job(job_id, schedule := '* * * * *',
    command := replace(job_command, 'timeout_milliseconds := 55000)', 'timeout_milliseconds := 120000)'));
END $schedule$;
