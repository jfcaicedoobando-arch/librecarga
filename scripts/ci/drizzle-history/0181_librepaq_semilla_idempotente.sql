-- El payload de Edge incorpora archivos privados. Comparar la fuente local y
-- las versiones de Storage sin conservar rutas, XML ni PDF en nuevas columnas.
ALTER TABLE public.lp_outbox ADD COLUMN source_digest bytea;
--> statement-breakpoint
CREATE FUNCTION public.lp_source_digest(p_data jsonb) RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT sha256(convert_to(jsonb_build_array(p_data,(
    SELECT jsonb_agg(jsonb_build_array(o.id,o.updated_at) ORDER BY o.id)
      FROM storage.objects o WHERE o.bucket_id='facturas' AND o.name IN (
        SELECT split_part(regexp_replace(v,'^https?://[^/]+/storage/v1/object/(sign|public|authenticated)/facturas/','', 'i'),'?',1)
          FROM unnest(ARRAY[p_data->>'_xml',p_data->>'_invoice_xml',p_data->>'_pdf']) v
      )
  ))::text,'UTF8'))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_digest(jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_freeze_digest() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  SELECT public.lp_source_digest(public.lp_source(NEW.org,NEW.kind,NEW.source,c.cutoff))
    INTO NEW.source_digest FROM public.lp_connections c WHERE c.org=NEW.org;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_freeze_digest() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_freeze_digest BEFORE UPDATE OF payload ON public.lp_outbox
FOR EACH ROW WHEN (OLD.payload IS NULL AND NEW.payload IS NOT NULL AND OLD.status='sending')
EXECUTE FUNCTION public.lp_freeze_digest();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_seed(p_org uuid,p_cutoff date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; n integer:=0; key text; last_row public.lp_outbox; snapshot jsonb;
BEGIN
  IF NOT EXISTS(SELECT FROM public.lp_connections c WHERE c.org=p_org AND c.cutoff=p_cutoff AND c.state IN ('paused','active')) THEN
    RAISE EXCEPTION 'Vinculación o corte no disponible' USING ERRCODE='22023';
  END IF;
  FOR item IN SELECT s.kind,s.id,s.variant,s.day,s.state FROM public.lp_financial_sources s
      WHERE s.organization_id=p_org AND s.state NOT IN ('excluded')
        AND (s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
      ORDER BY s.kind,s.id,s.variant
  LOOP
    IF item.variant='opening' THEN
      CONTINUE WHEN public.lp_bank_opening(p_org,item.kind,'opening:'||item.id,p_cutoff,'{}')->>'state'='excluded';
    ELSIF item.day<p_cutoff AND item.kind IN ('sale','purchase') THEN
      CONTINUE WHEN public.lp_open_at(p_org,item.kind,item.id,p_cutoff-1)=0;
    ELSIF item.day<p_cutoff AND item.state<>'active' THEN CONTINUE;
    END IF;
    key:=CASE WHEN item.variant='' THEN '' ELSE item.variant||':' END||item.id::text;
    IF item.kind='advance' AND item.day<p_cutoff AND public.lp_source(p_org,item.kind,key,p_cutoff)->>'state'='excluded' THEN CONTINUE; END IF;
    n:=n+1;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.kind||':'||key,0));
    SELECT * INTO last_row FROM public.lp_outbox q
      WHERE q.org=p_org AND q.kind=item.kind AND q.source=key ORDER BY q.version DESC LIMIT 1;
    IF FOUND THEN
      IF last_row.status IN ('queued','sending','retry','failed') AND last_row.payload IS NULL THEN CONTINUE; END IF;
      snapshot:=public.lp_source(p_org,item.kind,key,p_cutoff);
      IF last_row.status<>'superseded' AND (
        last_row.source_digest=public.lp_source_digest(snapshot)
        OR (last_row.source_digest IS NULL AND last_row.payload=snapshot)
      ) THEN CONTINUE; END IF;
    END IF;
    PERFORM public.lp_enqueue(p_org,item.kind,key);
  END LOOP;
  RETURN n;
END;
$$;
--> statement-breakpoint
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
        SELECT DISTINCT ON (q.kind,q.source) q.kind,q.source,q.payload,q.status,q.source_digest
        FROM public.lp_outbox q WHERE q.org=NEW.org ORDER BY q.kind,q.source,q.version DESC
      ), candidates AS (
        SELECT kind,source FROM known
        UNION
        SELECT s.kind,CASE WHEN s.variant='' THEN '' ELSE s.variant||':' END||s.id::text
        FROM public.lp_financial_sources s WHERE s.organization_id=NEW.org AND s.state<>'excluded'
          AND (s.day>=NEW.cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
      )
      SELECT c.kind,c.source,k.status,k.payload,k.source_digest FROM candidates c LEFT JOIN known k USING(kind,source)
        ORDER BY c.kind,c.source
    LOOP
      IF item.status IN ('approved','linked','rejected') AND (
        item.source_digest=public.lp_source_digest(public.lp_source(NEW.org,item.kind,item.source,NEW.cutoff))
        OR (item.source_digest IS NULL AND item.payload=public.lp_source(NEW.org,item.kind,item.source,NEW.cutoff))
      ) THEN CONTINUE; END IF;
      IF item.status IS NULL AND public.lp_source(NEW.org,item.kind,item.source,NEW.cutoff)->>'state'='excluded'
        THEN CONTINUE; END IF;
      PERFORM public.lp_enqueue(NEW.org,item.kind,item.source);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
