-- Cierre sin desembolso. La autorización proviene de la bitácora de la RPC de CxP.
-- No transmitir comentarios, identidades ni otros datos de la bitácora.
CREATE FUNCTION public.lp_adjustment(p_org uuid, p_source text, result jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  audit_id uuid;
  doc_rate numeric;
BEGIN
  IF result->>'state' IS DISTINCT FROM 'active' THEN RETURN result; END IF;
  SELECT a.id,public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision) INTO audit_id,doc_rate
    FROM public.pagos_proveedor p JOIN public.proveedor_facturas f
      ON f.organization_id=p.organization_id AND f.id=p.proveedor_factura_id
    JOIN public.bitacora_actividad a ON a.organization_id=p.organization_id
      AND a.entidad_id=p.proveedor_factura_id AND a.usuario_id=p.created_by
      AND a.modulo='cxp' AND a.accion='cerrar_sin_pago'
      AND a.detalles->>'rol_ejecutor' IN ('admin','admin_org','super_admin','contador','tesorero')
      AND a.detalles->>'motivo'=p.motivo_ajuste AND a.detalles->>'pago_ajuste_id'=p.id::text
      AND a.detalles->'saldo_ajustado'=to_jsonb(p.monto)
    WHERE p.organization_id=p_org AND p.id=p_source::uuid AND p.es_ajuste
      AND NOT p.es_anticipo_aplicado AND p.cuenta_bancaria_id IS NULL AND p.deleted_at IS NULL
      AND p.moneda=f.moneda AND p.monto=p.monto_en_moneda_factura AND p.monto>0
      AND f.estado_aprobacion='aprobada' AND f.estado NOT IN ('Borrador','Cancelada') AND f.deleted_at IS NULL
    ORDER BY a.created_at DESC,a.id LIMIT 1;
  IF audit_id IS NULL THEN
    RETURN result||jsonb_build_object('issue','Falta verificar el cierre sin pago en la bitácora de CxP');
  END IF;
  IF doc_rate IS NULL OR doc_rate<=0 THEN
    RETURN result||jsonb_build_object('issue','Paridad documental insuficiente para el cierre sin pago');
  END IF;
  -- El pago de ajuste no tiene paridad bancaria. Se cancela la deuda a su valor documental.
  IF result->>'issue' IN ('Paridad fiscal insuficiente','Ajuste de cartera: revisar su contrapartida autorizada') THEN
    result:=result-'issue';
  END IF;
  RETURN result||jsonb_build_object('support','cxp:'||audit_id::text,'rate',doc_rate);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_adjustment(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb:=public.lp_source_with_pdf(p_org,p_kind,p_source,p_cutoff);
BEGIN
  IF p_kind IN ('payment','receipt') AND p_source LIKE 'opening:%' THEN
    RETURN public.lp_bank_opening(p_org,p_kind,p_source,p_cutoff,result);
  ELSIF p_kind='rep' AND p_source LIKE 'supplier:%' THEN
    RETURN public.lp_rep_lote(p_org,p_source,p_cutoff,result);
  ELSIF p_kind='adjustment' THEN
    RETURN public.lp_adjustment(p_org,p_source,result);
  END IF;
  RETURN public.lp_cancellation(p_org,p_kind,p_source,result);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='lp_connections' THEN
    IF TG_OP='INSERT' OR NEW.state IS DISTINCT FROM OLD.state THEN
      INSERT INTO public.lp_history(org,action,actor,reason) VALUES (NEW.org,NEW.state,NEW.modified_by,
        CASE WHEN NEW.state='revoked' AND NEW.modified_by IS NULL THEN 'Revocación remota desde LibrePaq' END);
    END IF;
  ELSIF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.lp_history(org,event_id,action,reason) VALUES(NEW.org,NEW.id,NEW.status,NEW.reason);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Crear una versión sólo de la última entrega elegible. Mantener la huella de los acuses anteriores.
SELECT public.lp_enqueue(q.org,q.kind,q.source) FROM public.lp_outbox q
  JOIN public.lp_connections c ON c.org=q.org AND c.state IN ('active','paused')
  WHERE ((q.status IN ('pending','blocked') AND (q.kind='adjustment' OR (q.kind='rep' AND q.source LIKE 'supplier:%')))
      OR (q.kind IN ('sale','rep','purchase','sale_credit') AND q.status IN ('approved','linked')
        AND q.payload->>'state'='cancelled' AND NOT (q.payload ? 'fiscalCancellationConfirmed')
        AND public.lp_source(q.org,q.kind,q.source,c.cutoff)->'fiscalCancellationConfirmed'='true'::jsonb))
    AND NOT EXISTS (SELECT FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
      AND n.source=q.source AND n.version>q.version);
--> statement-breakpoint
-- Recuperar también cuentas omitidas por la preparación histórica anterior.
-- Una apertura ya decidida por el contador conserva su decisión.
SELECT public.lp_enqueue(c.org,b.kind,'opening:'||b.id)
  FROM public.lp_connections c JOIN public.lp_financial_sources b ON b.organization_id=c.org
 WHERE c.state IN ('active','paused') AND b.variant='opening' AND b.day>=c.cutoff
   AND public.lp_bank_opening(c.org,b.kind,'opening:'||b.id,c.cutoff,'{}')->>'state' IN ('active','pending')
   AND NOT EXISTS(SELECT FROM public.lp_outbox q WHERE q.org=c.org AND q.source='opening:'||b.id
     AND q.status IN ('approved','linked','rejected','sending','queued','retry'));
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
