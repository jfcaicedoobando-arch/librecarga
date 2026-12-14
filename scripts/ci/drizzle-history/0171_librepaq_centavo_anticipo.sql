-- Cada baja de un anticipo consume la diferencia entre los saldos antes y
-- después de aplicarlo. La deuda y el anticipo se valúan independientemente.
ALTER FUNCTION public.lp_enrich_fx(uuid,text,text,date,jsonb) RENAME TO lp_enrich_fx_before_0170;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_enrich_fx_before_0170(uuid,text,text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_enrich_fx(p_org uuid,p_kind text,p_source text,p_cutoff date,base jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  result jsonb:=public.lp_enrich_fx_before_0170(p_org,p_kind,p_source,p_cutoff,base);
  payment_id uuid;
  prior numeric;
  used numeric;
  rate numeric;
  book numeric;
  debt jsonb;
BEGIN
  IF p_kind<>'advance_apply' OR result->>'state' IS DISTINCT FROM 'active'
    OR result->>'issue' IS NOT NULL OR result->>'advanceRate' IS NULL THEN RETURN result; END IF;
  rate:=(result->>'advanceRate')::numeric;
  -- Mismo desempate que lp_applications para pagos de la misma fecha.
  SELECT p.id,ap.monto_aplicado,a.monto-coalesce((
    SELECT sum(other.monto_aplicado) FROM public.anticipos_aplicaciones other
      JOIN public.pagos_proveedor op ON op.organization_id=other.organization_id AND op.id=other.pago_proveedor_id
    WHERE other.organization_id=ap.organization_id AND other.anticipo_id=ap.anticipo_id
      AND other.deleted_at IS NULL AND op.deleted_at IS NULL
      AND (op.fecha_pago,op.created_at,op.id)<(p.fecha_pago,p.created_at,p.id)
  ),0)
    INTO payment_id,used,prior FROM public.anticipos_aplicaciones ap
    JOIN public.anticipos_proveedor a ON a.organization_id=ap.organization_id AND a.id=ap.anticipo_id
    JOIN public.pagos_proveedor p ON p.organization_id=ap.organization_id AND p.id=ap.pago_proveedor_id
        AND p.proveedor_factura_id=ap.proveedor_factura_id AND p.es_anticipo_aplicado AND p.deleted_at IS NULL
    WHERE ap.organization_id=p_org AND ap.id=p_source::uuid AND ap.deleted_at IS NULL;
  IF prior IS NULL OR used IS DISTINCT FROM (result->>'amount')::numeric OR prior<used THEN
    RETURN result||jsonb_build_object('issue','Verifica el saldo disponible del anticipo aplicado');
  END IF;
  IF result->>'currency' IN ('USD','EUR') THEN
    book:=round(prior*rate,2)-round((prior-used)*rate,2);
    IF book<>round(used*rate,2) THEN
      result:=result||jsonb_build_object('advanceMxn',book);
    END IF;
  END IF;
  IF result#>>'{applications,0,currency}' IN ('USD','EUR') THEN
    debt:=public.lp_applications(p_org,'payment',payment_id,false)#>'{0,appliedMxn}';
    IF debt IS NOT NULL THEN
      result:=jsonb_set(result,'{applications,0,appliedMxn}',debt);
    END IF;
  END IF;
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_enrich_fx(uuid,text,text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Una captura retroactiva puede cambiar el centavo de un anticipo ya enviado,
-- tanto por su saldo como por el de la factura. No tocar pólizas aprobadas:
-- la versión corregida vuelve a pasar por la revisión del contador.
CREATE FUNCTION public.lp_refresh_advance_rounding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  target record;
BEGIN
  FOR target IN
    WITH touched AS (
      SELECT (r->>'organization_id')::uuid AS org,(r->>'proveedor_factura_id')::uuid AS doc,
        (r->>'anticipo_id')::uuid AS advance,
        coalesce(r->>'fecha_aplicacion',r->>'fecha_pago',r->>'fecha')::date AS since
      FROM (VALUES(CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END),
                  (CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END)) changes(r)
      WHERE r IS NOT NULL
    ), affected AS (
      SELECT DISTINCT t.org,ap.id::text AS source,c.cutoff
      FROM touched t JOIN public.lp_connections c ON c.org=t.org AND c.state IN ('paused','active')
      JOIN public.anticipos_aplicaciones ap ON ap.organization_id=t.org AND ap.deleted_at IS NULL
        AND (ap.anticipo_id=t.advance OR ap.proveedor_factura_id=t.doc)
        AND ap.fecha_aplicacion>=greatest(t.since,c.cutoff)
    )
    SELECT a.org,a.source FROM affected a JOIN LATERAL (
      SELECT q.status,q.payload FROM public.lp_outbox q
      WHERE q.org=a.org AND q.kind='advance_apply' AND q.source=a.source ORDER BY q.version DESC LIMIT 1
    ) sent ON true
    WHERE sent.status='sending' OR (sent.status IN ('approved','linked','pending','blocked','retry')
      AND sent.payload->>'state'='active'
      AND EXISTS (
        SELECT FROM public.lp_source(a.org,'advance_apply',a.source,a.cutoff) AS fresh(data)
        WHERE (sent.payload->'advanceMxn',sent.payload#>'{applications,0,appliedMxn}')
              IS DISTINCT FROM (fresh.data->'advanceMxn',fresh.data#>'{applications,0,appliedMxn}')
      ))
    ORDER BY a.org,a.source
  LOOP
    PERFORM public.lp_enqueue(target.org,'advance_apply',target.source);
  END LOOP;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_refresh_advance_rounding() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_refresh_advance_rounding AFTER INSERT OR UPDATE OR DELETE ON public.anticipos_aplicaciones
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_advance_rounding();
--> statement-breakpoint
CREATE TRIGGER lp_refresh_advance_rounding AFTER INSERT OR UPDATE OR DELETE ON public.pagos_proveedor
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_advance_rounding();
--> statement-breakpoint
CREATE TRIGGER lp_refresh_advance_rounding AFTER INSERT OR UPDATE OR DELETE ON public.proveedor_notas_credito
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_advance_rounding();
--> statement-breakpoint
SELECT public.lp_enqueue(q.org,q.kind,q.source)
  FROM public.lp_outbox q JOIN public.lp_connections c ON c.org=q.org
  JOIN public.anticipos_aplicaciones ap ON ap.organization_id=q.org AND ap.id::text=q.source
 WHERE c.state IN ('paused','active') AND q.kind='advance_apply' AND q.status IN ('pending','blocked')
   AND q.payload->>'state'='active' AND ap.deleted_at IS NULL
   AND NOT EXISTS (SELECT FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
     AND n.source=q.source AND n.version>q.version)
   AND EXISTS (
     SELECT FROM public.lp_source(q.org,q.kind,q.source,c.cutoff) AS fresh(data)
     WHERE (q.payload->'advanceMxn',q.payload#>'{applications,0,appliedMxn}')
           IS DISTINCT FROM (fresh.data->'advanceMxn',fresh.data#>'{applications,0,appliedMxn}')
   );
