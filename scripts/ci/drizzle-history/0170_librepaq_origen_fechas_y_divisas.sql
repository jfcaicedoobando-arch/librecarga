-- Conservar el lector de apertura, soporte de ajustes, lotes y bajas fiscales de 0164.
-- Los enriquecedores reciben sólo el JSON generado en el servidor.
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_before_fin19;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_before_fin19(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  payload jsonb:=public.lp_source_before_fin19(p_org,p_kind,p_source,p_cutoff);
BEGIN
  IF p_kind IN ('receipt','payment','rep','purchase_credit') THEN
    payload:=public.lp_enrich_dates(p_org,p_kind,p_source,p_cutoff,payload);
  END IF;
  IF p_kind IN ('receipt','payment','advance_apply') AND payload->>'state'='active' THEN
    payload:=public.lp_enrich_fx(p_org,p_kind,p_source,p_cutoff,payload);
  END IF;
  IF p_kind='commission_payment' THEN
    RETURN public.lp_identify_commission(p_org,p_source,payload);
  END IF;
  RETURN payload;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- Sólo las últimas propuestas aún sin resolución cuyo contenido enriquecido cambia.
-- Mantener intocados los acuses, las pólizas y las entregas ya en curso.
SELECT public.lp_enqueue(q.org,q.kind,q.source)
  FROM public.lp_outbox q JOIN public.lp_connections c ON c.org=q.org
 WHERE c.state IN ('paused','active') AND q.status IN ('pending','blocked')
   AND q.kind IN ('receipt','payment','advance_apply','rep','purchase_credit','commission_payment')
   AND q.payload IS NOT NULL
   AND q.source ~ '^(bank:|lot:|supplier:|broker:)?[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   AND NOT EXISTS (SELECT FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
     AND n.source=q.source AND n.version>q.version)
   AND (public.lp_source(q.org,q.kind,q.source,c.cutoff) - ARRAY['_xml','_invoice_xml','_invoice_id','xml'])
     IS DISTINCT FROM (public.lp_source_before_fin19(q.org,q.kind,q.source,c.cutoff) - ARRAY['_xml','_invoice_xml','_invoice_id','xml']);
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
