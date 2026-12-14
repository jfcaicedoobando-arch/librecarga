-- Los controles de plataforma no modifican la pausa elegida por el cliente.
ALTER TABLE public.lp_connections
  ADD COLUMN suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN remote_suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN revision bigint NOT NULL DEFAULT 1,
  ADD COLUMN observed_since timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN last_attempt_at timestamptz,
  ADD COLUMN last_contact_at timestamptz,
  ADD COLUMN last_success_at timestamptz,
  ADD COLUMN error_code text CHECK(error_code IN ('LC_UNAVAILABLE','LC_RFC_CHANGED','LC_STATUS_INVALID','LC_DELIVERY_FAILED')),
  ADD COLUMN remote_pending integer CHECK(remote_pending>=0),
  ADD COLUMN remote_blocked integer CHECK(remote_blocked>=0),
  ADD COLUMN remote_rejected integer CHECK(remote_rejected>=0);
--> statement-breakpoint
CREATE TABLE public.lp_admin_log (
  request_id uuid PRIMARY KEY,
  org uuid NOT NULL REFERENCES public.lp_connections(org) ON DELETE CASCADE,
  revision bigint NOT NULL,
  action text NOT NULL CHECK(action IN ('adminSuspend','adminResume','adminRetry','adminDiagnose')),
  actor uuid NOT NULL,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 240),
  retried integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE INDEX lp_admin_log_org ON public.lp_admin_log(org,created_at DESC);
--> statement-breakpoint
CREATE TABLE public.lp_admin_alerts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org uuid NOT NULL REFERENCES public.lp_connections(org) ON DELETE CASCADE,
  code text NOT NULL CHECK(code IN ('no_contact','delivery_failed','rfc_changed')),
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX lp_admin_alerts_open ON public.lp_admin_alerts(org,code) WHERE resolved_at IS NULL;
--> statement-breakpoint
ALTER TABLE public.lp_admin_alerts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.lp_admin_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.lp_admin_log,public.lp_admin_alerts FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_control_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.state IS DISTINCT FROM OLD.state OR NEW.suspended<>OLD.suspended OR NEW.remote_suspended<>OLD.remote_suspended THEN
    NEW.revision:=OLD.revision+1;
    NEW.observed_since:=now();
  END IF;
  IF NEW.state<>OLD.state AND NEW.state IN ('revoked','connecting') THEN
    NEW.remote_suspended:=false;
    NEW.remote_pending:=NULL;
    NEW.remote_blocked:=NULL;
    NEW.remote_rejected:=NULL;
    NEW.error_code:=NULL;
    IF NEW.state='connecting' THEN
      NEW.last_contact_at:=NULL;
      NEW.last_attempt_at:=NULL;
      NEW.last_success_at:=NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_control_revision() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_control_revision BEFORE UPDATE ON public.lp_connections
FOR EACH ROW EXECUTE FUNCTION public.lp_control_revision();
--> statement-breakpoint
-- Solo las fallas de transporte de la última versión admiten reintento técnico.
CREATE INDEX lp_outbox_latest ON public.lp_outbox(org,kind,source,version DESC);
--> statement-breakpoint
CREATE FUNCTION public.lp_technical_failures(p_org uuid)
RETURNS TABLE(id uuid,retryable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT q.id,coalesce(q.reason IN ('LC_SOURCE_OR_NETWORK','LC_UNAVAILABLE','LC_ACK_INVALID'),false)
  FROM public.lp_outbox q WHERE q.org=p_org AND q.status='failed'
    AND NOT EXISTS (SELECT FROM public.lp_outbox newer
      WHERE newer.org=q.org AND newer.kind=q.kind AND newer.source=q.source AND newer.version>q.version)
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_technical_counts(p_org uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('queued',(SELECT count(*) FROM public.lp_outbox
      WHERE org=p_org AND status IN ('queued','sending','retry')),
    'failed',count(*),'retryable',count(*) FILTER(WHERE retryable))
  FROM public.lp_technical_failures(p_org)
$$;
--> statement-breakpoint
-- La lectura también reconcilia alertas si el programador dejó de ejecutarse.
CREATE FUNCTION public.lp_refresh_alerts(p_org uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH current_alerts AS MATERIALIZED (
    SELECT c.org,a.code FROM public.lp_connections c
    CROSS JOIN LATERAL (VALUES
      ('no_contact', c.state='active' AND NOT c.suspended AND NOT c.remote_suspended AND
        coalesce(c.last_contact_at,c.observed_since)<now()-interval '15 minutes'),
      ('delivery_failed', EXISTS (SELECT FROM public.lp_technical_failures(c.org))),
      ('rfc_changed', c.error_code='LC_RFC_CHANGED')
    ) a(code,needed)
    WHERE c.state IN ('paused','active') AND (p_org IS NULL OR c.org=p_org) AND a.needed
  ), closed AS (
    UPDATE public.lp_admin_alerts t SET resolved_at=clock_timestamp()
    WHERE (p_org IS NULL OR t.org=p_org) AND t.resolved_at IS NULL
      AND NOT EXISTS(SELECT FROM current_alerts a WHERE a.org=t.org AND a.code=t.code)
  )
  INSERT INTO public.lp_admin_alerts(org,code) SELECT org,code FROM current_alerts
  ON CONFLICT(org,code) WHERE resolved_at IS NULL DO NOTHING
$$;
--> statement-breakpoint
-- Esta proyección explícita no lleva credencial, documentos, metadatos de movimientos ni errores libres.
CREATE FUNCTION public.lp_admin_read(p_actor uuid,p_org uuid,p_search text,p_filter text,p_page integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE output jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM public.user_roles WHERE user_id=p_actor AND role='super_admin') THEN
    RAISE EXCEPTION 'LP_FORBIDDEN';
  END IF;
  PERFORM public.lp_refresh_alerts(p_org);
  WITH items AS MATERIALIZED (
    SELECT c.org,o.nombre AS name,c.rfc,c.state,c.revision,c.suspended,c.remote_suspended AS "remoteSuspended",
      c.last_attempt_at AS "lastAttemptAt",c.last_contact_at AS "lastContactAt",c.last_success_at AS "lastSuccessAt",
      c.error_code AS "errorCode",c.remote_pending AS pending,c.remote_blocked AS blocked,c.remote_rejected AS rejected,
      (stats.v->>'queued')::int AS queued,(stats.v->>'failed')::int AS failed,(stats.v->>'retryable')::int AS retryable,
      ARRAY(SELECT a.code FROM public.lp_admin_alerts a WHERE a.org=c.org AND a.resolved_at IS NULL ORDER BY a.code) AS alerts
    FROM public.lp_connections c JOIN public.organizations o ON c.org=o.id
    CROSS JOIN LATERAL (SELECT public.lp_technical_counts(c.org) AS v OFFSET 0) stats
    WHERE (p_org IS NULL OR c.org=p_org)
      AND (p_search='' OR strpos(lower(o.nombre),lower(p_search))>0 OR strpos(lower(c.rfc),lower(p_search))>0)
  ), filtered AS (
    SELECT * FROM items i WHERE CASE p_filter
      WHEN 'all' THEN true WHEN 'error' THEN cardinality(i.alerts)>0 OR i."errorCode" IS NOT NULL
      WHEN 'suspended' THEN i.state IN ('active','paused') AND (i.suspended OR i."remoteSuspended")
      WHEN 'active' THEN i.state='active' AND NOT i.suspended AND NOT i."remoteSuspended"
      ELSE i.state=p_filter END
  ), page AS (
    SELECT * FROM filtered ORDER BY cardinality(alerts) DESC,name,org LIMIT 25 OFFSET p_page*25
  )
  SELECT CASE WHEN p_org IS NULL THEN jsonb_build_object(
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(pg) ORDER BY cardinality(pg.alerts) DESC,pg.name,pg.org) FROM page pg),'[]'::jsonb),
    'total',(SELECT count(*) FROM filtered),
    'summary',(SELECT jsonb_build_object(
      'linked',count(*) FILTER(WHERE state IN ('active','paused')),
      'active',count(*) FILTER(WHERE state='active' AND NOT suspended AND NOT "remoteSuspended"),
      'paused',count(*) FILTER(WHERE state='paused'),
      'suspended',count(*) FILTER(WHERE state IN ('active','paused') AND (suspended OR "remoteSuspended")),
      'errors',count(*) FILTER(WHERE cardinality(alerts)>0 OR "errorCode" IS NOT NULL),
      'queued',coalesce(sum(queued) FILTER(WHERE state IN ('active','paused')),0),
      'lastSuccessAt',max("lastSuccessAt")) FROM items))
    ELSE jsonb_build_object('item',(SELECT to_jsonb(i) FROM items i),
      'history',coalesce((SELECT jsonb_agg(t ORDER BY t.at DESC) FROM
        (SELECT action,actor,reason,retried,created_at AS at FROM public.lp_admin_log WHERE org=p_org ORDER BY created_at DESC LIMIT 50) t),'[]'::jsonb),
      'alerts',coalesce((SELECT jsonb_agg(a ORDER BY a."openedAt" DESC) FROM
        (SELECT code,opened_at AS "openedAt",resolved_at AS "resolvedAt" FROM public.lp_admin_alerts WHERE org=p_org ORDER BY opened_at DESC LIMIT 50) a),'[]'::jsonb))
    END INTO output;
  RETURN output;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.lp_admin_action(p_actor uuid,p_org uuid,p_revision bigint,p_request uuid,p_action text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  c public.lp_connections%ROWTYPE;
  prev public.lp_admin_log%ROWTYPE;
  n integer:=0;
BEGIN
  IF NOT EXISTS (SELECT FROM public.user_roles WHERE user_id=p_actor AND role='super_admin') THEN
    RAISE EXCEPTION 'LP_FORBIDDEN';
  END IF;
  SELECT * INTO c FROM public.lp_connections WHERE org=p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LP_NOT_FOUND'; END IF;
  SELECT * INTO prev FROM public.lp_admin_log WHERE request_id=p_request;
  IF FOUND THEN
    IF (prev.org,prev.revision,prev.actor,prev.action,prev.reason) IS DISTINCT FROM
       (p_org,p_revision,p_actor,p_action,p_reason) THEN RAISE EXCEPTION 'LP_CONFLICT'; END IF;
    RETURN jsonb_build_object('ok',true,'duplicate',true,'retried',prev.retried);
  END IF;
  IF c.state NOT IN ('paused','active') OR c.revision IS DISTINCT FROM p_revision OR
     (p_action='adminSuspend' AND c.suspended) OR (p_action='adminResume' AND NOT c.suspended)
    THEN RAISE EXCEPTION 'LP_CONFLICT'; END IF;
  IF p_action IN ('adminSuspend','adminResume') THEN
    UPDATE public.lp_connections SET suspended=(p_action='adminSuspend') WHERE org=p_org;
  ELSIF p_action='adminRetry' THEN
    IF c.suspended OR c.remote_suspended OR c.state<>'active' THEN RAISE EXCEPTION 'LP_CONFLICT'; END IF;
    WITH failures AS (
      SELECT q.id FROM public.lp_outbox q JOIN public.lp_technical_failures(p_org) f ON f.id=q.id
      WHERE f.retryable AND q.org=p_org AND q.status='failed'
      ORDER BY q.version LIMIT 20 FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE public.lp_outbox q SET attempts=0,status='retry',next_attempt=now()
    FROM failures f WHERE q.id=f.id AND q.org=p_org AND q.status='failed';
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n=0 THEN RAISE EXCEPTION 'LP_CONFLICT'; END IF;
  ELSIF p_action IS DISTINCT FROM 'adminDiagnose' THEN
    RAISE EXCEPTION 'LP_CONFLICT';
  END IF;
  INSERT INTO public.lp_admin_log(request_id,org,revision,actor,action,reason,retried)
    VALUES(p_request,p_org,p_revision,p_actor,p_action,p_reason,n);
  PERFORM public.lp_refresh_alerts(p_org);
  RETURN jsonb_build_object('ok',true,'duplicate',false,'retried',n);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_technical_failures(uuid),public.lp_technical_counts(uuid),public.lp_refresh_alerts(uuid),
  public.lp_admin_read(uuid,uuid,text,text,integer),public.lp_admin_action(uuid,uuid,bigint,uuid,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_technical_counts(uuid),public.lp_refresh_alerts(uuid),
  public.lp_admin_read(uuid,uuid,text,text,integer),public.lp_admin_action(uuid,uuid,bigint,uuid,text,text) TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_claim(p_org uuid) RETURNS SETOF public.lp_outbox
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH candidates AS (
    SELECT q.id FROM public.lp_outbox q
    JOIN public.lp_connections c ON c.org=q.org AND c.state='active' AND NOT c.suspended AND NOT c.remote_suspended
    WHERE q.org=p_org AND q.status IN ('queued','retry','sending') AND q.next_attempt<=clock_timestamp()
    ORDER BY q.version LIMIT 20 FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.lp_outbox q SET status='sending',attempts=attempts+1,next_attempt=now()+interval '3 minutes'
    FROM candidates WHERE candidates.id=q.id RETURNING q.*
$$;
--> statement-breakpoint
-- También se consulta el estado de las pausadas para detectar suspensiones y revocaciones.
DO $schedule$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL AND to_regnamespace('net') IS NOT NULL THEN
    PERFORM cron.schedule('librepaq-sync','*/5 * * * *',$job$
      SELECT net.http_post(url := endpoint.decrypted_secret,
          headers := jsonb_build_object('Content-Type','application/json','X-Cron-Secret',credential.decrypted_secret),
          body := '{"action":"cron"}'::jsonb, timeout_milliseconds := 55000)
      FROM vault.decrypted_secrets endpoint, vault.decrypted_secrets credential
      WHERE endpoint.name='librepaq_sync_url' AND credential.name='librepaq_cron_secret'
      AND EXISTS (SELECT FROM public.lp_connections WHERE state IN ('active','paused'));
    $job$);
  END IF;
END $schedule$;
