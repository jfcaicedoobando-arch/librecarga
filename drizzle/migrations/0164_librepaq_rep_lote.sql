-- Cada pago conserva su propio REP posible. El conjunto se incluye sólo si
-- el lote vigente y sus facturas se pueden cotejar como una sola transferencia.
CREATE FUNCTION public.lp_rep_lote(p_org uuid,p_source text,p_cutoff date,result jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  batch public.pagos_proveedor_lote;
  items jsonb;
BEGIN
  IF p_source NOT LIKE 'supplier:%' OR result->>'state' IS DISTINCT FROM 'pending'
    OR (result->>'date')::date < p_cutoff THEN RETURN result; END IF;
  SELECT l.* INTO batch FROM public.pagos_proveedor p
    JOIN public.pagos_proveedor_lote l ON l.organization_id=p.organization_id AND l.id=p.lote_id
    WHERE p.id=split_part(p_source,':',2)::uuid AND p.organization_id=p_org
      AND l.deleted_at IS NULL AND p.deleted_at IS NULL;
  IF NOT FOUND THEN RETURN result; END IF;
  SELECT jsonb_agg(jsonb_build_object('id',p.id,'uuid',upper(f.uuid_fiscal),'amount',p.monto,
           'applied',p.monto_en_moneda_factura,'currency',f.moneda,
           'rate',public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision)) ORDER BY p.id)
    INTO items FROM public.pagos_proveedor p LEFT JOIN public.proveedor_facturas f
      ON f.organization_id=p.organization_id AND f.id=p.proveedor_factura_id
    WHERE p.organization_id=p_org AND p.lote_id=batch.id AND p.deleted_at IS NULL
    HAVING count(*)>=2 AND sum(p.monto)=batch.monto_total
      AND bool_and(coalesce(NOT p.es_ajuste AND NOT p.es_anticipo_aplicado AND p.monto>0
        AND p.monto_en_moneda_factura>0 AND p.moneda=batch.moneda AND p.fecha_pago=batch.fecha_pago
        AND f.proveedor_id=batch.proveedor_id AND f.deleted_at IS NULL AND f.estado NOT IN ('Borrador','Cancelada')
        AND f.estado_aprobacion='aprobada' AND f.archivo_xml_url IS NOT NULL AND nullif(f.uuid_fiscal,'') IS NOT NULL,false));
  IF items IS NULL THEN RETURN result; END IF;
  RETURN result||jsonb_build_object('supplierBatch',jsonb_build_object('id',batch.id,'applications',items));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_rep_lote(uuid,text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Cuando cambia una aplicación vuelve a emitir la foto de las demás. La
-- función de encolado deduplica eventos aún no materializados.
CREATE FUNCTION public.lp_rep_lote_cambio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  affected record;
  old_batch uuid;
  new_batch uuid;
  old_org uuid;
  new_org uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN old_batch:=OLD.lote_id; old_org:=OLD.organization_id; END IF;
  IF TG_OP<>'DELETE' THEN new_batch:=NEW.lote_id; new_org:=NEW.organization_id; END IF;
  IF old_batch IS NULL AND new_batch IS NULL THEN RETURN NULL; END IF;
  FOR affected IN SELECT p.id,p.organization_id FROM public.pagos_proveedor p
    JOIN public.lp_connections l ON l.org=p.organization_id AND l.state IN ('paused','active')
    WHERE ((p.organization_id=old_org AND p.lote_id=old_batch) OR (p.organization_id=new_org AND p.lote_id=new_batch))
      AND NOT p.es_ajuste AND NOT p.es_anticipo_aplicado AND p.deleted_at IS NULL
    ORDER BY p.organization_id,p.id LOOP
    PERFORM public.lp_enqueue(affected.organization_id,'rep','supplier:'||affected.id);
  END LOOP;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_rep_lote_cambio() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_rep_lote_cambio AFTER INSERT OR DELETE OR UPDATE OF lote_id,fecha_pago,monto,moneda,
  monto_en_moneda_factura,deleted_at,proveedor_factura_id,tipo_cambio_usd,es_ajuste,es_anticipo_aplicado ON public.pagos_proveedor
  FOR EACH ROW EXECUTE FUNCTION public.lp_rep_lote_cambio();
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
