-- La API de usuario pasa por Edge. Ninguna tabla contiene claves de la otra base.
CREATE TABLE public.lp_connections (
  org uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  company text,
  rfc text NOT NULL,
  cutoff date NOT NULL,
  credential text,
  state text NOT NULL CHECK(state IN ('connecting','paused','active','revoked')),
  cursor_seq bigint NOT NULL DEFAULT 0,
  modified_by uuid,
  modified_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.lp_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org uuid NOT NULL REFERENCES public.lp_connections(org) ON DELETE CASCADE,
  kind text NOT NULL,
  source text NOT NULL,
  version bigint GENERATED ALWAYS AS IDENTITY,
  payload jsonb,
  status text NOT NULL DEFAULT 'queued',
  reason text,
  poliza_id text,
  seq bigint NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(org,kind,source,version)
);
--> statement-breakpoint
CREATE INDEX lp_available ON public.lp_outbox(org,next_attempt,version) WHERE status IN ('queued','retry','sending');
--> statement-breakpoint
CREATE TABLE public.lp_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org uuid NOT NULL REFERENCES public.lp_connections(org) ON DELETE CASCADE,
  event_id uuid,
  action text NOT NULL,
  reason text,
  actor uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE INDEX lp_history_org ON public.lp_history(org,id DESC);
--> statement-breakpoint
ALTER TABLE public.lp_connections ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.lp_outbox ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.lp_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.lp_connections,public.lp_outbox,public.lp_history FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT ALL ON public.lp_connections,public.lp_outbox,public.lp_history TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='lp_connections' THEN
    IF TG_OP='INSERT' OR NEW.state IS DISTINCT FROM OLD.state THEN
      INSERT INTO public.lp_history(org,action,actor) VALUES (NEW.org,NEW.state,NEW.modified_by);
    END IF;
  ELSIF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.lp_history(org,event_id,action,reason) VALUES(NEW.org,NEW.id,NEW.status,NEW.reason);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER lp_connection_history AFTER INSERT OR UPDATE ON public.lp_connections FOR EACH ROW EXECUTE FUNCTION public.lp_audit();
--> statement-breakpoint
CREATE TRIGGER lp_event_history AFTER INSERT OR UPDATE ON public.lp_outbox FOR EACH ROW EXECUTE FUNCTION public.lp_audit();
--> statement-breakpoint
CREATE FUNCTION public.lp_enqueue(p_org uuid,p_kind text,p_source text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_source IS NULL OR NOT EXISTS (SELECT FROM public.lp_connections WHERE org=p_org AND state IN ('paused','active')) THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_kind||':'||p_source,0));
  -- Se pueden agrupar únicamente cambios todavía sin materializar.
  IF NOT EXISTS (SELECT FROM public.lp_outbox WHERE org=p_org AND kind=p_kind AND source=p_source
      AND status='queued' AND payload IS NULL FOR UPDATE) THEN
    INSERT INTO public.lp_outbox(org,kind,source) VALUES(p_org,p_kind,p_source);
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.lp_claim(p_org uuid) RETURNS SETOF public.lp_outbox
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH candidates AS (
    SELECT q.id FROM public.lp_outbox q
    JOIN public.lp_connections c ON c.org=q.org AND c.state='active'
    WHERE q.org=p_org AND q.status IN ('queued','retry','sending') AND q.next_attempt<=clock_timestamp()
    ORDER BY q.version LIMIT 20 FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.lp_outbox q SET status='sending',attempts=attempts+1,next_attempt=now()+interval '3 minutes'
    FROM candidates WHERE candidates.id=q.id RETURNING q.*
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_ack(p_org uuid,p_changes jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  item jsonb;
  last_seq bigint;
BEGIN
  SELECT cursor_seq INTO last_seq FROM public.lp_connections WHERE org=p_org FOR UPDATE;
  FOR item IN SELECT value FROM jsonb_array_elements(p_changes) ORDER BY (value->>'seq')::bigint LOOP
    IF (item->>'seq')::bigint <= last_seq THEN CONTINUE; END IF;
    last_seq := (item->>'seq')::bigint;
    UPDATE public.lp_outbox SET status=item->>'status',reason=item->>'reason',poliza_id=item->>'poliza_id',seq=last_seq
      WHERE org=p_org AND id=(item->>'event_id')::uuid AND seq<last_seq;
  END LOOP;
  UPDATE public.lp_connections SET cursor_seq=last_seq WHERE org=p_org;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_audit(),public.lp_enqueue(uuid,text,text),public.lp_claim(uuid),public.lp_ack(uuid,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_enqueue(uuid,text,text),public.lp_claim(uuid),public.lp_ack(uuid,jsonb) TO service_role;
--> statement-breakpoint
-- Las dos entradas de Vault se provisionan por entorno. Sin ellas el cron permanece inerte.
DO $schedule$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL AND to_regnamespace('net') IS NOT NULL THEN
    PERFORM cron.schedule('librepaq-sync','*/5 * * * *',$job$
      SELECT net.http_post(url := endpoint.decrypted_secret,
          headers := jsonb_build_object('Content-Type','application/json','X-Cron-Secret',credential.decrypted_secret),
          body := '{"action":"cron"}'::jsonb, timeout_milliseconds := 55000)
      FROM vault.decrypted_secrets endpoint, vault.decrypted_secrets credential
      WHERE endpoint.name='librepaq_sync_url' AND credential.name='librepaq_cron_secret'
      AND EXISTS (SELECT FROM public.lp_connections WHERE state='active');
    $job$);
  END IF;
END $schedule$;
