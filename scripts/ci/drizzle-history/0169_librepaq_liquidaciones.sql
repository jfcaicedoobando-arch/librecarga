-- La cartola origina la única salida bancaria. La liquidación aplica el cargo
-- previamente identificado, sin inferir el banco a partir del beneficiario.
CREATE VIEW public.lp_paid_commissions WITH (security_invoker=true) AS
SELECT organization_id AS org,id::text AS source,fecha_pago AS day,total_mxn AS amount,
       upper(btrim(referencia)) AS ref
 FROM public.liquidaciones_comision
 WHERE deleted_at IS NULL AND estado::text IN ('Pagada','Pagado')
   AND upper(coalesce(metodo_pago,'')) NOT IN ('EFECTIVO','01')
UNION ALL
SELECT organization_id,'broker:'||id,fecha_pago,total_mxn,upper(btrim(referencia))
 FROM public.liquidaciones_broker WHERE estado::text IN ('Pagada','Pagado');
--> statement-breakpoint
REVOKE ALL ON public.lp_paid_commissions FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_identify_commission(p_org uuid,p_source text,base jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  c public.lp_paid_commissions;
  statement_id uuid;
  account_id uuid;
BEGIN
  IF base->>'state' IS DISTINCT FROM 'active'
    OR base->>'issue' IS DISTINCT FROM 'El movimiento carece de cuenta bancaria o medio de efectivo verificado'
    THEN RETURN base; END IF;
  SELECT * INTO c FROM public.lp_paid_commissions WHERE org=p_org AND source=p_source;
  IF NOT FOUND OR coalesce(length(c.ref),0)<3 OR c.amount<=0 THEN
    RETURN base||jsonb_build_object('issue','Se requiere la referencia bancaria de la liquidación pagada');
  END IF;
  base:=base||jsonb_build_object('reference',c.ref,'method',coalesce(nullif(base->>'method',''),'Transferencia'));
  IF EXISTS (SELECT FROM public.lp_paid_commissions d WHERE d.org=c.org AND d.day=c.day AND d.ref=c.ref
     AND d.amount=c.amount AND d.source<>c.source) THEN
    RETURN base||jsonb_build_object('issue','Referencia repetida entre liquidaciones. Revisa los pagos antes de reprocesar');
  END IF;
  BEGIN
    SELECT m.id,m.cuenta_bancaria_id INTO STRICT statement_id,account_id
      FROM public.bbva_movimientos m
      JOIN public.cuentas_bancarias a ON a.id=m.cuenta_bancaria_id AND a.organization_id=m.organization_id
     WHERE m.organization_id=c.org AND m.deleted_at IS NULL AND a.deleted_at IS NULL AND a.moneda='MXN'
       AND m.origen='estado_cuenta' AND m.estado_conciliacion='Pendiente'
       AND m.fecha=c.day AND m.cargo=c.amount AND coalesce(m.abono,0)=0 AND upper(btrim(m.referencia))=c.ref
       AND m.pago_factura_id IS NULL AND m.pago_proveedor_id IS NULL AND m.pago_factura_lote_id IS NULL
       AND m.pago_proveedor_lote_id IS NULL AND m.traspaso_id IS NULL AND m.anticipo_proveedor_id IS NULL;
  EXCEPTION
    WHEN no_data_found THEN RETURN base||jsonb_build_object('issue','Importa el cargo MXN pendiente con la misma fecha, referencia e importe y reprocesa la liquidación');
    WHEN too_many_rows THEN RETURN base||jsonb_build_object('issue','Hay más de un cargo coincidente. Revisa la referencia antes de reprocesar');
  END;
  RETURN (base-'issue')||jsonb_build_object('bankId',account_id,'support','bank:'||statement_id);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_identify_commission(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Una importación posterior, corrección o retiro reevalúa sólo los pagos afectados.
CREATE FUNCTION public.lp_statement_commissions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  s record;
BEGIN
  FOR s IN SELECT DISTINCT c.org,c.source FROM public.lp_paid_commissions c
    JOIN public.lp_connections l ON l.org=c.org AND l.state IN ('paused','active')
    WHERE (TG_OP<>'INSERT' AND c.org=OLD.organization_id AND c.day=OLD.fecha
      AND c.amount=OLD.cargo AND c.ref=upper(btrim(OLD.referencia)))
      OR (TG_OP<>'DELETE' AND c.org=NEW.organization_id AND c.day=NEW.fecha
      AND c.amount=NEW.cargo AND c.ref=upper(btrim(NEW.referencia)))
    ORDER BY c.org,c.source
  LOOP
    PERFORM public.lp_enqueue(s.org,'commission_payment',s.source);
  END LOOP;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_statement_commissions() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_related_commission AFTER INSERT OR UPDATE OR DELETE ON public.bbva_movimientos
FOR EACH ROW EXECUTE FUNCTION public.lp_statement_commissions();
