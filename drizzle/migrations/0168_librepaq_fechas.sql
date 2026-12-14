-- La fecha operativa es la de la transición, no la última edición ni la consulta al SAT.
-- No reconstruir bajas históricas sin evidencia ni acreditar notas que nunca se aplicaron.
CREATE TABLE public.lp_supplier_credit_ends (
  org uuid NOT NULL,
  note_id uuid NOT NULL,
  effective date NOT NULL,
  was_applied boolean NOT NULL,
  PRIMARY KEY(org,note_id)
);
--> statement-breakpoint
ALTER TABLE public.lp_supplier_credit_ends ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.lp_supplier_credit_ends FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_capture_supplier_credit_end() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO public.lp_supplier_credit_ends(org,note_id,effective,was_applied)
    VALUES(NEW.organization_id,NEW.id,public.fecha_negocio_mx(),OLD.estado='Aplicada')
    ON CONFLICT (org,note_id) DO NOTHING;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_capture_supplier_credit_end() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_supplier_credit_end AFTER UPDATE OF estado ON public.proveedor_notas_credito
  FOR EACH ROW WHEN (OLD.estado IS DISTINCT FROM NEW.estado AND NEW.estado='Cancelada' AND NEW.organization_id IS NOT NULL)
  EXECUTE FUNCTION public.lp_capture_supplier_credit_end();
--> statement-breakpoint
-- Tanto lp_source como lp_balances leen _end. Mantener las ramas, filtros y ACL de 0157.
ALTER VIEW public.lp_financial_sources RENAME TO lp_financial_sources_before_dates;
--> statement-breakpoint
CREATE VIEW public.lp_financial_sources WITH (security_invoker=true) AS
SELECT s.organization_id,s.kind,s.id,s.variant,s.day,s.currency,s.amount,s.doc_rate,s.reference,
  CASE WHEN c.was_applied IS FALSE THEN 'excluded' ELSE s.state END AS state,
  CASE WHEN c.was_applied THEN s.details||jsonb_build_object('_end',least(c.effective,(s.details->>'_end')::date))
    ELSE s.details END AS details
FROM public.lp_financial_sources_before_dates s
LEFT JOIN public.lp_supplier_credit_ends c ON s.kind='purchase_credit' AND c.org=s.organization_id AND c.note_id=s.id;
--> statement-breakpoint
REVOKE ALL ON public.lp_financial_sources FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_open_at(p_org uuid, k text, doc uuid, as_of date) RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE t numeric; payments numeric; credits numeric; incomplete boolean; cur text; fx numeric;
BEGIN
  IF k='sale' THEN
    IF as_of<public.fecha_negocio_mx() AND EXISTS(SELECT FROM public.facturas f WHERE f.id=doc AND f.organization_id=p_org
      AND f.fecha_emision<=as_of AND f.uuid_fiscal IS NOT NULL AND f.estado IN ('Cancelada','Sustituida')
      AND f.cancelado_en IS NULL AND f.deleted_at IS NULL) THEN RETURN NULL; END IF;
    SELECT f.total,f.moneda::text,f.tipo_cambio INTO t,cur,fx FROM public.facturas f
    WHERE f.organization_id=p_org AND f.id=doc AND f.fecha_emision<=as_of
      AND f.estado NOT IN ('Borrador','Por timbrar')
      AND (f.deleted_at IS NULL OR public.lp_day(f.deleted_at)>as_of)
      AND (f.estado NOT IN ('Cancelada','Sustituida') OR public.lp_day(coalesce(f.cancelado_en,f.deleted_at))>as_of);
    IF NOT FOUND THEN RETURN 0; END IF;
    SELECT coalesce(sum(p.monto_aplicado_factura),0) INTO payments FROM public.pagos_factura p
    WHERE p.organization_id=p_org AND p.factura_id=doc AND p.fecha_pago<=as_of
      AND (p.deleted_at IS NULL OR public.lp_day(p.deleted_at)>as_of)
      AND (NOT public.pago_rep_anulado(p.estado_rep) OR public.lp_day(p.rep_cancelado_en)>as_of);
    SELECT coalesce(sum(v),0),coalesce(bool_or(v IS NULL),false) INTO credits,incomplete FROM (
      SELECT n.monto*public._nc_factor_moneda_factura(n.moneda::text,n.tipo_cambio,cur,fx) AS v
      FROM public.factura_notas_credito n WHERE n.organization_id=p_org AND n.factura_id=doc AND n.fecha_emision<=as_of
        AND (n.deleted_at IS NULL OR public.lp_day(n.deleted_at)>as_of)
        AND (n.estado IN ('Timbrada','Aplicada') OR (n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND public.lp_day(n.cancelado_en)>as_of))
    ) nc;
  ELSIF k='purchase' THEN
    IF as_of<public.fecha_negocio_mx() AND EXISTS(SELECT FROM public.proveedor_facturas f WHERE f.id=doc AND f.organization_id=p_org
      AND f.fecha_emision<=as_of AND f.estado='Cancelada' AND f.fecha_cancelacion IS NULL AND f.deleted_at IS NULL) THEN RETURN NULL; END IF;
    SELECT f.total,f.moneda::text,f.tipo_cambio_usd INTO t,cur,fx FROM public.proveedor_facturas f
    WHERE f.organization_id=p_org AND f.id=doc AND f.fecha_emision<=as_of AND f.estado<>'Borrador'
      AND f.estado_aprobacion='aprobada' AND (f.deleted_at IS NULL OR public.lp_day(f.deleted_at)>as_of)
      AND (f.estado<>'Cancelada' OR public.lp_day(coalesce(f.fecha_cancelacion,f.deleted_at))>as_of);
    IF NOT FOUND THEN RETURN 0; END IF;
    SELECT coalesce(sum(p.monto_en_moneda_factura),0),coalesce(bool_or(p.monto_en_moneda_factura IS NULL),false)
      INTO payments,incomplete FROM public.pagos_proveedor p
    WHERE p.organization_id=p_org AND p.proveedor_factura_id=doc AND p.fecha_pago<=as_of
      AND (p.deleted_at IS NULL OR public.lp_day(p.deleted_at)>as_of);
    IF incomplete THEN RETURN NULL; END IF;
    IF as_of<public.fecha_negocio_mx() AND EXISTS(SELECT FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org
      AND n.proveedor_factura_id=doc AND n.fecha<=as_of AND n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND n.deleted_at IS NULL
      AND NOT EXISTS(SELECT FROM public.lp_supplier_credit_ends c WHERE c.org=p_org AND c.note_id=n.id))
      THEN RETURN NULL; END IF;
    SELECT coalesce(sum(v),0),coalesce(bool_or(v IS NULL),false) INTO credits,incomplete FROM (
      SELECT public.monto_pago_en_moneda_factura(n.monto,n.moneda::text,n.tipo_cambio,cur) AS v
      FROM public.proveedor_notas_credito n
      LEFT JOIN public.lp_supplier_credit_ends c ON c.org=n.organization_id AND c.note_id=n.id
      WHERE n.organization_id=p_org AND n.proveedor_factura_id=doc AND n.fecha<=as_of
        AND (n.deleted_at IS NULL OR public.lp_day(n.deleted_at)>as_of)
        AND (n.estado='Aplicada' OR (n.estado='Cancelada' AND (
          (c.was_applied AND c.effective>as_of)
          OR (c.note_id IS NULL AND n.uuid_fiscal IS NOT NULL AND public.lp_day(n.deleted_at)>as_of)
        )))
    ) nc;
  ELSE RAISE EXCEPTION 'Clase de documento no admitida' USING ERRCODE='22023';
  END IF;
  RETURN CASE WHEN NOT incomplete THEN greatest(0,t-payments-credits) END;
END;
$$;

--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_open_at(uuid,text,uuid,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_enrich_dates(p_org uuid,p_kind text,p_source text,p_cutoff date,base jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE effective date;
BEGIN
  IF base IS NULL OR base->>'state'='excluded' OR p_cutoff IS NULL THEN RETURN base; END IF;
  IF p_kind='receipt' AND p_source LIKE 'bank:%' AND base->>'category'='banco_sin_aplicacion' THEN
    -- Conservar la fecha original para verificar la cartola. La bitácora sólo identifica
    -- el cobro anterior. Su baja efectiva es la del REP, no el día de sincronización.
    SELECT public.lp_day(p.rep_cancelado_en) INTO effective
    FROM public.bbva_movimientos m JOIN public.bitacora_actividad b
      ON b.organization_id=m.organization_id AND b.entidad_id=m.id AND b.modulo='tesoreria'
      AND b.accion='desvincular_movimiento_cobro_rep_cancelado'
      AND b.detalles->>'cuenta_bancaria_id'=m.cuenta_bancaria_id::text AND b.detalles->'abono'=to_jsonb(m.abono)
    JOIN public.pagos_factura p ON p.organization_id=m.organization_id AND p.cuenta_bancaria_id=m.cuenta_bancaria_id
      AND p.id::text=b.detalles->>'pago_factura_id' AND p.estado_rep='Cancelado'
    WHERE m.organization_id=p_org AND m.id=substr(p_source,6)::uuid AND m.origen='estado_cuenta'
      AND m.pago_factura_id IS NULL AND m.deleted_at IS NULL
    ORDER BY b.created_at DESC,b.id LIMIT 1;
    IF effective IS NOT NULL THEN RETURN base||jsonb_build_object('reclassifiedOn',effective); END IF;
    IF FOUND THEN RETURN base||jsonb_build_object('issue','Verifica la fecha de desvinculación del cobro'); END IF;
  ELSIF p_kind='rep' AND position(':' IN p_source)=0 AND base->>'state'='active' THEN
    SELECT p.fecha_pago INTO effective FROM public.pagos_factura p
      WHERE p.organization_id=p_org AND p.id=p_source::uuid;
    IF effective IS NOT NULL THEN RETURN base||jsonb_build_object('paymentOn',effective); END IF;
  ELSIF base->>'state'='cancelled' THEN
    IF p_kind IN ('payment','adjustment') AND position(':' IN p_source)=0 THEN
      SELECT public.lp_day(p.deleted_at) INTO effective FROM public.pagos_proveedor p
        WHERE p.organization_id=p_org AND p.id=p_source::uuid;
    ELSIF p_kind='rep' AND p_source LIKE 'supplier:%' THEN
      SELECT public.lp_day(p.deleted_at) INTO effective FROM public.pagos_proveedor p
        WHERE p.organization_id=p_org AND p.id=substr(p_source,10)::uuid;
    ELSIF p_kind='payment' AND p_source LIKE 'lot:%' THEN
      SELECT public.lp_day(l.deleted_at) INTO effective FROM public.pagos_proveedor_lote l
        WHERE l.organization_id=p_org AND l.id=substr(p_source,5)::uuid;
    ELSIF p_kind='receipt' AND p_source LIKE 'lot:%' THEN
      SELECT public.lp_day(l.deleted_at) INTO effective FROM public.pagos_factura_lote l
        WHERE l.organization_id=p_org AND l.id=substr(p_source,5)::uuid;
    ELSIF p_kind='purchase_credit' AND position(':' IN p_source)=0 AND base->>'foreign' IS DISTINCT FROM 'true'
      AND base->>'cancelledOn' IS NOT NULL AND EXISTS(
        SELECT FROM public.proveedor_notas_credito n JOIN public.lp_supplier_credit_ends c
          ON c.org=n.organization_id AND c.note_id=n.id AND c.was_applied
        WHERE n.organization_id=p_org AND n.id=p_source::uuid AND n.estado='Cancelada'
          AND n.uuid_estatus_sat='Cancelado' AND upper(n.uuid_fiscal)=upper(base->>'uuid')
      ) THEN
      RETURN base||'{"fiscalCancellationConfirmed":true}'::jsonb;
    END IF;
    IF effective IS NOT NULL THEN RETURN base||jsonb_build_object('cancelledOn',effective); END IF;
  END IF;
  RETURN base;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_enrich_dates(uuid,text,text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
