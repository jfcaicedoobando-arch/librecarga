-- El corte es permanente. El lote sólo restringe qué versiones puede tomar el despachador.
ALTER TABLE public.lp_connections ADD COLUMN history_month date;
--> statement-breakpoint
ALTER TABLE public.lp_outbox ADD COLUMN history_month date;
--> statement-breakpoint
-- El país del proveedor no anula un CFDI. Resolver la ruta antes de validar las
-- bajas fiscales (0161 y 0168) y antes de calcular la huella del origen (0181).
-- No modificar acuses ni instantáneas anteriores. La relectura detecta el cambio.
CREATE OR REPLACE FUNCTION public.lp_source_with_pdf(p_org uuid,p_kind text,p_source text,p_cutoff date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb:=public.lp_source_base(p_org,p_kind,p_source,p_cutoff);
  attachment text;
BEGIN
  IF p_kind IN ('purchase','purchase_credit') AND result->>'foreign'='true' THEN
    IF nullif(btrim(result->>'uuid'),'') IS NOT NULL THEN
      RETURN result||jsonb_build_object('foreign',false,'uuid',btrim(result->>'uuid'));
    END IF;
    result:=result-'uuid';
    IF result->>'state'='active' THEN
      IF p_kind='purchase' THEN
        SELECT archivo_pdf_url INTO attachment FROM public.proveedor_facturas
          WHERE organization_id=p_org AND id=p_source::uuid AND deleted_at IS NULL;
      ELSE
        SELECT archivo_pdf_url INTO attachment FROM public.proveedor_notas_credito
          WHERE organization_id=p_org AND id=p_source::uuid AND deleted_at IS NULL;
      END IF;
      IF attachment IS NOT NULL THEN result:=result||jsonb_build_object('_pdf',attachment); END IF;
    END IF;
  END IF;
  RETURN result;
END $$;
--> statement-breakpoint
-- Una baja o reclasificación posterior se procesa cuando ya existe la evidencia.
-- Las aperturas anteriores se revisan en el primer mes, sin cambiar la fecha original.
-- Sólo los REP emitidos activos tienen paymentOn. Conservar la fecha del timbre
-- en el documento y agrupar por el cobro igual que lp_closing_origin.
CREATE FUNCTION public.lp_history_month(p_cutoff date,p_doc jsonb) RETURNS date
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT CASE WHEN p_doc->>'date' IS NOT NULL AND p_doc->>'state'<>'excluded'
    THEN date_trunc('month',greatest(p_cutoff,
      coalesce(CASE WHEN p_doc->>'state'='active' THEN (p_doc->>'paymentOn')::date END,(p_doc->>'date')::date),
      (p_doc->>'cancelledOn')::date,(p_doc->>'reclassifiedOn')::date)::timestamp)::date END
$$;
--> statement-breakpoint
-- Misma selección para la simulación, la preparación mensual y la semilla completa.
-- La última no materializa todas las fuentes si aún no hay versiones previas.
CREATE FUNCTION public.lp_history_sources(p_org uuid,p_cutoff date,p_month date)
RETURNS TABLE(kind text,source text,doc jsonb)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE item record;
BEGIN
  FOR item IN SELECT s.kind,s.id,s.variant,s.day,s.state FROM public.lp_financial_sources s
      WHERE s.organization_id=p_org AND s.state<>'excluded'
        AND (s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
        AND (p_month IS NULL OR s.day IS NULL OR s.day<p_month+interval '1 month'
             OR (s.kind='rep' AND s.variant='' AND s.state='active'))
        AND (p_month IS NULL OR s.day IS NULL OR s.day>=p_month OR p_month<=p_cutoff
             OR (s.state='cancelled' AND s.kind NOT IN ('accrual_cost','accrual_income'))
             OR s.variant='bank' OR s.kind='rep')
      ORDER BY s.kind,s.id,s.variant
  LOOP
    kind:=item.kind;
    source:=CASE WHEN item.variant='' THEN '' ELSE item.variant||':' END||item.id::text;
    IF item.variant='opening' THEN
      CONTINUE WHEN public.lp_bank_opening(p_org,kind,source,p_cutoff,'{}')->>'state'='excluded';
    ELSIF item.day<p_cutoff AND kind IN ('sale','purchase') THEN
      CONTINUE WHEN public.lp_open_at(p_org,kind,item.id,p_cutoff-1)=0;
    ELSIF item.day<p_cutoff AND item.state<>'active' THEN CONTINUE;
    END IF;
    doc:=NULL;
    IF p_month IS NOT NULL OR (kind='advance' AND item.day<p_cutoff) THEN
      doc:=public.lp_source(p_org,kind,source,p_cutoff);
      CONTINUE WHEN doc->>'state'='excluded';
      CONTINUE WHEN p_month IS NOT NULL AND public.lp_history_month(p_cutoff,doc) IS DISTINCT FROM p_month;
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;
--> statement-breakpoint
-- Las instantáneas ya enviadas incluyen adjuntos privados. Reutilizar su huella de origen.
CREATE FUNCTION public.lp_history_action(p_status text,p_digest bytea,p_payload jsonb,p_doc jsonb)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT CASE
    WHEN p_status IS NULL OR p_status='superseded' THEN 'new'
    WHEN (p_status IN ('queued','sending','retry','failed') AND p_payload IS NULL)
        OR (p_digest IS NOT NULL AND p_digest=public.lp_source_digest(p_doc))
        OR (p_digest IS NULL AND p_payload=p_doc)
      THEN CASE WHEN p_status IN ('queued','sending','retry','failed') THEN 'queued' ELSE 'unchanged' END
    ELSE 'new' END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_seed(p_org uuid,p_cutoff date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; n integer:=0; last_row public.lp_outbox;
BEGIN
  PERFORM 1 FROM public.lp_connections c WHERE c.org=p_org AND c.cutoff=p_cutoff
      AND c.state IN ('paused','active') AND c.history_month IS NULL FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vinculación o corte no disponible' USING ERRCODE='22023'; END IF;
  FOR item IN SELECT * FROM public.lp_history_sources(p_org,p_cutoff,NULL) LOOP
    n:=n+1;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.kind||':'||item.source,0));
    SELECT * INTO last_row FROM public.lp_outbox q
      WHERE q.org=p_org AND q.kind=item.kind AND q.source=item.source ORDER BY q.version DESC LIMIT 1;
    IF FOUND THEN
      IF last_row.payload IS NULL AND last_row.status IN ('queued','sending','retry','failed') THEN CONTINUE; END IF;
      IF public.lp_history_action(last_row.status,last_row.source_digest,last_row.payload,
          public.lp_source(p_org,item.kind,item.source,p_cutoff))<>'new' THEN CONTINUE; END IF;
    END IF;
    PERFORM public.lp_enqueue(p_org,item.kind,item.source);
  END LOOP;
  RETURN n;
END $$;
--> statement-breakpoint
-- El plan privado sólo conserva identificadores de cola. Ningún XML, importe o ruta sale por la RPC.
CREATE FUNCTION public.lp_history_plan(p_org uuid,p_cutoff date,p_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF p_month IS NULL OR NOT isfinite(p_month) OR extract(day FROM p_month)<>1
     OR p_month+interval '1 month'<=p_cutoff OR NOT EXISTS(
       SELECT FROM public.lp_connections c WHERE c.org=p_org AND c.cutoff=p_cutoff AND c.state IN ('active','paused')
     ) THEN RAISE EXCEPTION 'Revisa la vinculación, el mes y el corte' USING ERRCODE='22023'; END IF;
  WITH plan AS MATERIALIZED (
    SELECT s.kind,s.source,q.id,s.doc->>'state' AS state,s.doc ? 'openAmount' AS opening,
      coalesce(nullif(s.doc->>'issue',''),CASE
        WHEN s.doc->>'state'='pending' THEN 'Movimiento pendiente de completar'
        WHEN q.status='failed' THEN 'Revisar el envío fallido'
        WHEN s.doc->>'state'='cancelled' AND s.kind IN ('sale','purchase','sale_credit','purchase_credit','rep')
          AND s.doc->>'foreign' IS DISTINCT FROM 'true'
          AND s.doc->>'fiscalCancellationConfirmed' IS DISTINCT FROM 'true'
          THEN 'Baja sin confirmación de cancelación fiscal'
        WHEN s.doc->>'state'='active' AND s.kind IN ('purchase','purchase_credit')
          AND s.doc->>'foreign'='true' AND nullif(s.doc->>'_pdf','') IS NULL
          THEN 'Falta el PDF del proveedor extranjero'
        WHEN s.doc->>'state'='active' AND s.kind IN ('sale','purchase','sale_credit','purchase_credit','rep')
          AND s.doc->>'foreign' IS DISTINCT FROM 'true'
          AND nullif(s.doc->>'_xml','') IS NULL AND nullif(s.doc->>'_invoice_xml','') IS NULL
          THEN 'Falta la referencia del XML para cotejo' END) AS issue,
      public.lp_history_action(q.status,q.source_digest,q.payload,s.doc) AS action
    FROM public.lp_history_sources(p_org,p_cutoff,p_month) s
    LEFT JOIN LATERAL (
      SELECT id,status,payload,source_digest FROM public.lp_outbox o
      WHERE o.org=p_org AND o.kind=s.kind AND o.source=s.source ORDER BY o.version DESC LIMIT 1
    ) q ON true
  ), kinds AS (SELECT kind,count(*) AS total FROM plan GROUP BY kind),
    issues AS (SELECT issue,count(*) AS total FROM plan WHERE issue IS NOT NULL GROUP BY issue)
  SELECT jsonb_build_object(
    'month',p_month,'cutoff',p_cutoff,'total',count(*),
    'ready',count(*) FILTER (WHERE state='active' AND issue IS NULL),
    'review',count(*) FILTER (WHERE state<>'cancelled' AND (state<>'active' OR issue IS NOT NULL)),
    'cancelled',count(*) FILTER (WHERE state='cancelled'),
    'openings',count(*) FILTER (WHERE opening),
    'queued',count(*) FILTER (WHERE action='queued'),
    'unchanged',count(*) FILTER (WHERE action='unchanged'),
    'newEvents',count(*) FILTER (WHERE action='new'),
    'deferred',(SELECT count(*) FROM public.lp_outbox WHERE org=p_org AND status IN ('queued','sending','retry','failed'))
      -count(*) FILTER (WHERE action='queued'),
    'kinds',coalesce((SELECT jsonb_agg(kinds ORDER BY kind) FROM kinds),'[]'),
    'issues',coalesce((SELECT jsonb_agg(issues ORDER BY total DESC,issue) FROM issues),'[]'),
    '_selected',coalesce(jsonb_agg(jsonb_build_object('kind',kind,'source',source,'id',id,'action',action)
      ORDER BY kind,source) FILTER (WHERE action<>'unchanged'),'[]')
  ) INTO result FROM plan;
  RETURN result;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.lp_history_preview(p_org uuid,p_cutoff date,p_month date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT public.lp_history_plan(p_org,p_cutoff,p_month)-'_selected'
$$;
--> statement-breakpoint
-- El cliente confirma el alcance observado. Serializar preparaciones con la pausa,
-- impedir que un clic atrasado libere todos los pendientes y preservar los reintentos.
CREATE FUNCTION public.lp_prepare_history(p_org uuid,p_cutoff date,p_month date,p_expected_month date,p_actor uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  plan jsonb; item record; last_id uuid; selected uuid[]:='{}';
BEGIN
  PERFORM 1 FROM public.lp_connections c
    WHERE c.org=p_org AND c.cutoff=p_cutoff AND c.state='paused'
      AND c.history_month IS NOT DISTINCT FROM p_expected_month FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Revisa la pausa, el mes y el corte' USING ERRCODE='22023'; END IF;
  UPDATE public.lp_connections SET history_month=p_month,modified_at=clock_timestamp(),revision=revision+1
    WHERE org=p_org AND history_month IS DISTINCT FROM p_month;
  INSERT INTO public.lp_history(org,action,reason,actor)
    VALUES(p_org,CASE WHEN p_month IS NULL THEN 'history_all' ELSE 'history_month' END,
      to_char(p_month,'YYYY-MM-DD'),p_actor);
  IF p_month IS NULL THEN
    RETURN jsonb_build_object('count',public.lp_seed(p_org,p_cutoff));
  END IF;
  plan:=public.lp_history_plan(p_org,p_cutoff,p_month);
  FOR item IN SELECT * FROM jsonb_to_recordset(plan->'_selected') AS t(kind text,source text,id uuid,action text) LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.kind||':'||item.source,0));
    SELECT q.id INTO last_id FROM public.lp_outbox q WHERE q.org=p_org AND q.kind=item.kind AND q.source=item.source
      ORDER BY q.version DESC LIMIT 1 FOR UPDATE;
    IF last_id IS DISTINCT FROM item.id THEN
      RAISE EXCEPTION 'Cambió la cola al preparar el mes. Vuelve a intentarlo' USING ERRCODE='40001';
    END IF;
    IF item.action='new' THEN
      PERFORM public.lp_enqueue(p_org,item.kind,item.source);
      SELECT q.id INTO STRICT last_id FROM public.lp_outbox q WHERE q.org=p_org AND q.kind=item.kind
        AND q.source=item.source AND q.status='queued' AND q.payload IS NULL ORDER BY q.version DESC LIMIT 1;
    END IF;
    selected:=array_append(selected,last_id);
  END LOOP;
  -- Sólo la última versión pendiente de cada origen del lote puede salir. Esto incluye
  -- la cola reconstruida al revincular y no descarta las filas de otros meses.
  UPDATE public.lp_outbox SET history_month=CASE WHEN id=ANY(selected) THEN p_month END
    WHERE org=p_org AND status IN ('queued','retry','sending','failed')
      AND history_month IS DISTINCT FROM CASE WHEN id=ANY(selected) THEN p_month END;
  RETURN plan-'_selected';
END $$;
--> statement-breakpoint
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
-- La lectura de Edge y la adquisición de la fila son transacciones distintas.
-- Verificar la fecha otra vez antes de congelar el comprobante que se enviará.
CREATE OR REPLACE FUNCTION public.lp_freeze_digest() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.lp_connections; original jsonb;
BEGIN
  SELECT * INTO STRICT c FROM public.lp_connections WHERE org=NEW.org;
  IF c.history_month IS NOT NULL AND (NEW.history_month IS DISTINCT FROM c.history_month OR
      public.lp_history_month(c.cutoff,NEW.payload) IS DISTINCT FROM c.history_month) THEN
    RAISE EXCEPTION 'El movimiento cambió de mes. Revisa el lote' USING ERRCODE='22023';
  END IF;
  original:=public.lp_source(NEW.org,NEW.kind,NEW.source,c.cutoff);
  IF NEW.kind IN ('purchase','purchase_credit') AND
     (NEW.payload->>'uuid' IS DISTINCT FROM original->>'uuid'
      OR (NEW.payload->>'foreign'='true') IS DISTINCT FROM (original->>'foreign'='true')) THEN
    RAISE EXCEPTION 'Cambió el soporte fiscal. Vuelve a leer la compra' USING ERRCODE='22023';
  END IF;
  NEW.source_digest:=public.lp_source_digest(original);
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_history_month(date,jsonb),public.lp_history_sources(uuid,date,date),
  public.lp_history_action(text,bytea,jsonb,jsonb),public.lp_history_plan(uuid,date,date),
  public.lp_history_preview(uuid,date,date),public.lp_prepare_history(uuid,date,date,date,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_history_preview(uuid,date,date),public.lp_prepare_history(uuid,date,date,date,uuid)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
