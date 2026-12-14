-- Conservar sólo el respaldo financiero de bajas bancarias que cruzan meses.
CREATE TABLE public.lp_before_cancellation (
  org uuid NOT NULL REFERENCES public.lp_connections(org) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('advance','transfer')),
  source text NOT NULL, original jsonb NOT NULL, PRIMARY KEY(org,kind,source)
);
--> statement-breakpoint
ALTER TABLE public.lp_before_cancellation ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.lp_before_cancellation FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_snapshot_before_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  k text:=CASE WHEN TG_TABLE_NAME='anticipos_proveedor' THEN 'advance' ELSE 'transfer' END;
  cutoff_day date;
  doc jsonb;
BEGIN
  SELECT cutoff INTO cutoff_day FROM public.lp_connections
    WHERE org=OLD.organization_id AND state IN ('paused','active');
  IF NOT FOUND THEN RETURN NEW; END IF;
  doc:=public.lp_source(OLD.organization_id,k,OLD.id::text,cutoff_day);
  IF doc->>'state'='active' AND doc->>'issue' IS NULL AND (doc->>'date')::date>=cutoff_day
     AND left(doc->>'date',7)<left(public.lp_day(NEW.deleted_at)::text,7) THEN
    INSERT INTO public.lp_before_cancellation VALUES(OLD.organization_id,k,OLD.id::text,doc)
      ON CONFLICT(org,kind,source) DO UPDATE SET original=excluded.original;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_snapshot_before_cancel() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_snapshot_before_cancel BEFORE UPDATE OF deleted_at ON public.anticipos_proveedor
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION public.lp_snapshot_before_cancel();
--> statement-breakpoint
CREATE TRIGGER lp_snapshot_before_cancel BEFORE UPDATE OF deleted_at ON public.traspasos_bancarios
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION public.lp_snapshot_before_cancel();
--> statement-breakpoint
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_before_recovery;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_before_recovery(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb:=public.lp_source_before_recovery(p_org,p_kind,p_source,p_cutoff);
  original jsonb;
BEGIN
  IF p_kind IN ('advance','transfer') AND result->>'state'='cancelled'
     AND left(result->>'date',7)<left(result->>'cancelledOn',7) THEN
    SELECT s.original INTO original FROM public.lp_before_cancellation s
      WHERE s.org=p_org AND s.kind=p_kind AND s.source=p_source;
    IF FOUND THEN RETURN result||jsonb_build_object('priorMovement',original); END IF;
  END IF;
  RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- Reactivar tras una revocación obliga a releer incluso las fuentes ya excluidas del seed.
ALTER TABLE public.lp_connections ADD COLUMN recovery_id uuid;
--> statement-breakpoint
CREATE FUNCTION public.lp_recover_link() RETURNS trigger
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
    PERFORM public.lp_seed(NEW.org,NEW.cutoff);
    FOR item IN SELECT DISTINCT kind,source FROM public.lp_outbox WHERE org=NEW.org ORDER BY kind,source LOOP
      PERFORM public.lp_enqueue(NEW.org,item.kind,item.source);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_recover_link() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_recover_begin BEFORE UPDATE OF state ON public.lp_connections
FOR EACH ROW EXECUTE FUNCTION public.lp_recover_link();
--> statement-breakpoint
CREATE TRIGGER lp_recover_queue AFTER UPDATE OF state ON public.lp_connections
FOR EACH ROW EXECUTE FUNCTION public.lp_recover_link();
--> statement-breakpoint
-- Propagar cambios del expediente a sus dependientes y a repartos materializados.
CREATE FUNCTION public.lp_shipment_dependencies() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE dep record;
BEGIN
  IF NOT EXISTS(SELECT FROM public.lp_connections WHERE org=NEW.organization_id AND state IN ('active','paused'))
    THEN RETURN NEW; END IF;
  FOR dep IN
    SELECT DISTINCT kind,source FROM public.lp_outbox
      WHERE org=NEW.organization_id AND payload->'allocations' @> jsonb_build_array(jsonb_build_object('shipmentId',NEW.id))
    UNION SELECT 'commission',id::text FROM public.comisiones_devengadas WHERE organization_id=NEW.organization_id AND embarque_id=NEW.id
    UNION SELECT 'commission','broker:'||id::text FROM public.comisiones_broker WHERE organization_id=NEW.organization_id AND embarque_id=NEW.id
    ORDER BY 1,2
  LOOP PERFORM public.lp_enqueue(NEW.organization_id,dep.kind,dep.source); END LOOP;
  FOR dep IN SELECT f.id AS source,'sale' AS kind FROM public.facturas f WHERE f.organization_id=NEW.organization_id AND f.embarque_id=NEW.id
     UNION SELECT fe.factura_id,'sale' FROM public.factura_embarques fe WHERE fe.organization_id=NEW.organization_id AND fe.embarque_id=NEW.id
     UNION SELECT cf.factura_id,'sale' FROM public.conceptos_factura cf WHERE cf.organization_id=NEW.organization_id AND cf.embarque_id=NEW.id
     UNION SELECT f.id,'purchase' FROM public.proveedor_facturas f WHERE f.organization_id=NEW.organization_id AND f.embarque_id=NEW.id
     UNION SELECT pc.proveedor_factura_id,'purchase' FROM public.proveedor_facturas_conceptos pc JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id AND cc.organization_id=pc.organization_id WHERE pc.organization_id=NEW.organization_id AND cc.embarque_id=NEW.id
    ORDER BY kind,source LOOP
    IF dep.kind='sale' THEN
      PERFORM public.lp_capture_row('facturas',to_jsonb(f)) FROM public.facturas f
        WHERE f.id=dep.source AND f.organization_id=NEW.organization_id;
    ELSE
      PERFORM public.lp_capture_row('proveedor_facturas',to_jsonb(f)) FROM public.proveedor_facturas f
        WHERE f.id=dep.source AND f.organization_id=NEW.organization_id;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_shipment_dependencies() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_shipment_dependencies AFTER UPDATE OF modo,expediente ON public.embarques
FOR EACH ROW WHEN (OLD.modo IS DISTINCT FROM NEW.modo OR OLD.expediente IS DISTINCT FROM NEW.expediente)
EXECUTE FUNCTION public.lp_shipment_dependencies();
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
