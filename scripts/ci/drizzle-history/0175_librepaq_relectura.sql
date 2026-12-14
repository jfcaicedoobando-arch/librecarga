-- Revinculación: conservar el acuse original de una versión confirmada e idéntica.
-- La semilla manual sigue permitiendo el reproceso explícito.
CREATE OR REPLACE FUNCTION public.lp_recover_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record;
BEGIN
  IF TG_WHEN='BEFORE' THEN
    IF OLD.state='revoked' AND NEW.state='connecting' THEN NEW.recovery_id:=gen_random_uuid(); END IF;
    RETURN NEW;
  END IF;
  IF OLD.state='connecting' AND NEW.state='paused' AND NEW.recovery_id IS NOT NULL THEN
    UPDATE public.lp_outbox SET status='superseded',reason='Relectura tras revinculación'
      WHERE org=NEW.org AND status IN ('queued','retry','sending','failed');
    FOR item IN
      WITH known AS MATERIALIZED (
        SELECT DISTINCT ON (q.kind,q.source) q.kind,q.source,q.payload,q.status
        FROM public.lp_outbox q WHERE q.org=NEW.org ORDER BY q.kind,q.source,q.version DESC
      ), candidates AS (
        SELECT kind,source FROM known
        UNION
        SELECT s.kind,CASE WHEN s.variant='' THEN '' ELSE s.variant||':' END||s.id::text
        FROM public.lp_financial_sources s WHERE s.organization_id=NEW.org AND s.state<>'excluded'
          AND (s.day>=NEW.cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
      )
      SELECT c.kind,c.source,k.status,k.payload FROM candidates c LEFT JOIN known k USING(kind,source)
        ORDER BY c.kind,c.source
    LOOP
      -- Comparar sólo cuando el snapshot no depende de archivos privados enriquecidos por Edge.
      IF item.status IN ('approved','linked','rejected') AND item.payload IS NOT NULL
        AND item.kind NOT IN ('sale','purchase','sale_credit','purchase_credit','rep')
        AND item.payload=public.lp_source(NEW.org,item.kind,item.source,NEW.cutoff) THEN CONTINUE; END IF;
      IF item.status IS NULL AND public.lp_source(NEW.org,item.kind,item.source,NEW.cutoff)->>'state'='excluded'
        THEN CONTINUE; END IF;
      PERFORM public.lp_enqueue(NEW.org,item.kind,item.source);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
