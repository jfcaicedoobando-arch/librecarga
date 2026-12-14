-- El estado cancelado también puede significar exclusión o papelera.
-- No inferir una baja fiscal del estado operativo ni de la fecha de borrado.
CREATE FUNCTION public.lp_cancellation(p_org uuid,p_kind text,p_source text,result jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  source_id uuid;
  effective_day date;
  confirmed boolean;
BEGIN
  IF result->>'state' IS DISTINCT FROM 'cancelled' OR position(':' IN p_source)>0 THEN RETURN result; END IF;
  source_id:=p_source::uuid;
  IF p_kind IN ('receipt','rep') THEN
    SELECT public.lp_day(coalesce(CASE WHEN public.pago_rep_anulado(p.estado_rep) THEN p.rep_cancelado_en END, p.deleted_at)),
      p_kind='rep' AND p.estado_rep='Cancelado' AND p.rep_cancellation_status='accepted'
      AND p.rep_cancelado_en IS NOT NULL AND upper(coalesce(p.rep_cancelado_uuid,p.uuid_rep))=upper(result->>'uuid')
      INTO effective_day,confirmed FROM public.pagos_factura p
      WHERE p.organization_id=p_org AND p.id=source_id;
  ELSIF p_kind='sale' THEN
    SELECT public.lp_day(f.cancelado_en),f.estado IN ('Cancelada','Sustituida')
      AND (f.cancellation_status='accepted' OR f.acuse_cancelacion_status='accepted' OR f.uuid_estatus_sat='Cancelado')
      AND f.ambiente IS DISTINCT FROM 'sandbox' AND upper(f.uuid_fiscal)=upper(result->>'uuid')
      INTO effective_day,confirmed FROM public.facturas f WHERE f.organization_id=p_org AND f.id=source_id;
  ELSIF p_kind='sale_credit' THEN
    SELECT public.lp_day(n.cancelado_en), n.estado='Cancelada'
      AND (n.cancellation_status='accepted' OR n.acuse_cancelacion_status='accepted')
      AND n.ambiente IS DISTINCT FROM 'sandbox' AND upper(n.uuid_fiscal)=upper(result->>'uuid')
      INTO effective_day,confirmed FROM public.factura_notas_credito n WHERE n.organization_id=p_org AND n.id=source_id;
  ELSIF p_kind='purchase' AND result->>'foreign' IS DISTINCT FROM 'true' THEN
    SELECT public.lp_day(f.fecha_cancelacion), f.estado='Cancelada' AND f.uuid_estatus_sat='Cancelado'
      AND upper(f.uuid_fiscal)=upper(result->>'uuid') INTO effective_day,confirmed
      FROM public.proveedor_facturas f WHERE f.organization_id=p_org AND f.id=source_id;
  END IF;
  IF effective_day IS NOT NULL THEN
    result:=result||jsonb_build_object('cancelledOn',effective_day);
    IF confirmed THEN result:=result||'{"fiscalCancellationConfirmed":true}'::jsonb; END IF;
  END IF;
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_cancellation(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_with_pdf;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_with_pdf(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT public.lp_cancellation(p_org,p_kind,p_source,public.lp_source_with_pdf(p_org,p_kind,p_source,p_cutoff))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- Las versiones ya enviadas permanecen inmutables.
SELECT public.lp_enqueue(q.org,q.kind,q.source)
  FROM public.lp_outbox q WHERE q.status IN ('pending','blocked','failed','retry')
  AND q.payload->>'state'='cancelled' AND q.kind IN ('sale','purchase','sale_credit','receipt','rep')
  AND NOT EXISTS(SELECT 1 FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
    AND n.source=q.source AND n.version>q.version);
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
