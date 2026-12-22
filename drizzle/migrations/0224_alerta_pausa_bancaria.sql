-- En el piloto bancario la pausa detiene sólo los asientos. El catálogo y los PDF
-- aún necesitan el latido. Una suspensión técnica sí detiene esas entregas.
CREATE OR REPLACE FUNCTION public.lp_refresh_alerts(p_org uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH current_alerts AS MATERIALIZED (
    SELECT c.org,a.code FROM public.lp_connections c
    CROSS JOIN LATERAL (VALUES
      ('no_contact', NOT c.suspended AND NOT c.remote_suspended AND (
        (c.state='active' AND coalesce(c.last_contact_at,c.observed_since)<now()-interval '15 minutes')
        OR (c.state='paused' AND c.conciliacion_2027 AND nullif(c.company,'') IS NOT NULL
          AND nullif(c.credential,'') IS NOT NULL
          AND greatest(c.last_contact_at,c.observed_since)<now()-interval '15 minutes'))),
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
REVOKE ALL ON FUNCTION public.lp_refresh_alerts(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lp_refresh_alerts(uuid) TO service_role;
