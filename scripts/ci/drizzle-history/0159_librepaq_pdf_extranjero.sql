-- Adjuntar el localizador sólo al lector servidor y en la misma instantánea que los importes.
-- El Edge retira _pdf antes de materializar el evento en lp_outbox.
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_base;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_base(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb := public.lp_source_base(p_org,p_kind,p_source,p_cutoff);
  attachment text;
BEGIN
  IF result->>'state'='active' AND result->>'foreign'='true' THEN
    IF p_kind='purchase' THEN
      SELECT archivo_pdf_url INTO attachment FROM public.proveedor_facturas
        WHERE organization_id=p_org AND id=p_source::uuid AND deleted_at IS NULL;
    ELSIF p_kind='purchase_credit' THEN
      SELECT archivo_pdf_url INTO attachment FROM public.proveedor_notas_credito
        WHERE organization_id=p_org AND id=p_source::uuid AND deleted_at IS NULL;
    END IF;
    IF attachment IS NOT NULL THEN
      result := result || jsonb_build_object('_pdf',attachment);
    END IF;
  END IF;
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- Recuperar propuestas antiguas sin PDF mediante una nueva versión. Conservar acuses e historial.
SELECT public.lp_enqueue(q.org,q.kind,q.source)
FROM public.lp_outbox q JOIN public.lp_connections l ON l.org=q.org AND l.state IN ('active','paused')
WHERE q.kind IN ('purchase','purchase_credit') AND q.status IN ('pending','blocked','failed','retry')
  AND q.payload->>'foreign'='true' AND q.payload->>'state'='active' AND q.payload->>'support' IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
    AND n.source=q.source AND n.version>q.version);
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
