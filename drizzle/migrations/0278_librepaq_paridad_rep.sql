-- El factor 1 de una aplicación USD/USD no acredita pesos por dólar.
-- La conciliación demuestra el importe recibido en USD, no una compraventa.
-- Sólo el canje concluido y el mismo abono permiten usar la valuación documental
-- cuando el cobro no traía TC propio. El expediente y las versiones no se editan.
CREATE FUNCTION public.lp_paridad_cobro(p_org uuid,p_pago uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 p public.pagos_factura; s public.sustituciones_rep; c jsonb; banco jsonb;
 cobro numeric; rep numeric; origen text:='sin_soporte'; origen_rep text:='sin_rep';
 pendiente boolean; distinta boolean; estado text;
BEGIN
 SELECT q.* INTO p FROM public.pagos_factura q
 WHERE q.organization_id=p_org AND q.id=p_pago AND q.moneda IN ('USD','EUR')
   AND q.deleted_at IS NULL AND NOT public.pago_rep_anulado(q.estado_rep);
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p.tipo_cambio>1 AND p.tipo_cambio<'Infinity'::numeric THEN
   cobro:=p.tipo_cambio; origen:='pago';
 END IF;
 SELECT EXISTS(SELECT FROM public.sustituciones_rep a
   WHERE a.organization_id=p_org AND a.pago_id=p.id AND a.fase NOT IN ('sin_timbre','finalizada'))
 INTO pendiente;
 IF p.estado_rep='Timbrado' AND p.uuid_rep IS NOT NULL AND NOT pendiente THEN
   SELECT a.* INTO s FROM public.sustituciones_rep a
    WHERE a.organization_id=p_org AND a.pago_id=p.id AND a.fase='finalizada'
      AND a.sustituto::text=lower(p.uuid_rep);
   IF NOT FOUND OR s.fiscal IS NULL THEN
     -- El adaptador confronta este candidato con el TipoCambioP del XML.
     rep:=cobro; origen_rep:=origen;
   ELSE
     origen_rep:='sin_soporte';
     c:=s.fiscal->'calculo';
     IF s.fiscal->'version'='2'::jsonb AND s.original::text=lower(p.rep_cancelado_uuid)
       AND s.proveedor_nuevo=p.facturapi_rep_id AND s.timbrado=p.timbrado_rep_en
       AND s.respaldo_nuevo=p.rep_xml_backup_path
       AND lower(s.respaldo_nuevo)=p_org::text||'/rep/'||s.sustituto::text||'.xml'
       AND lower(s.acuse)=p_org::text||'/rep/'||s.original::text||'-acuse.xml' AND s.cerrado IS NOT NULL
       AND p.moneda='USD' AND p.lote_id IS NULL AND p.monto=p.monto_aplicado_factura
       AND EXISTS(SELECT FROM public.facturas f WHERE f.organization_id=p_org AND f.id=p.factura_id
         AND f.ambiente=p.ambiente AND f.moneda=p.moneda AND f.metodo_pago='PPD' AND f.deleted_at IS NULL)
       AND c->>'fecha'=p.fecha_pago::text AND c->'conciliado'='true'::jsonb
       AND jsonb_typeof(c->'tipoCambio')='number' AND (c->>'tipoCambio')::numeric BETWEEN 5 AND 40
       AND c->'totalMxn'=to_jsonb(round(p.monto*(c->>'tipoCambio')::numeric,2)) THEN
       rep:=(c->>'tipoCambio')::numeric; origen_rep:='rep_sustituto';
       IF cobro IS NULL AND (p.tipo_cambio IS NULL OR p.tipo_cambio=1) THEN
         banco:=public._mcp_rep_banco(p);
         IF banco->'conciliado'='true'::jsonb AND banco->>'versionBanco'=s.fiscal->>'versionBanco'
           AND EXISTS(SELECT FROM public.cuentas_bancarias b WHERE b.organization_id=p_org
             AND b.id=p.cuenta_bancaria_id AND b.deleted_at IS NULL AND b.moneda=p.moneda) THEN
           cobro:=rep; origen:='rep_sustituto';
         END IF;
       END IF;
     END IF;
   END IF;
 ELSIF p.estado_rep='Timbrado' THEN origen_rep:='sin_soporte';
 END IF;
 distinta:=rep IS NOT NULL AND cobro IS NOT NULL AND rep<>cobro;
 estado:=CASE WHEN pendiente THEN 'sustitucion_pendiente'
   WHEN cobro IS NULL OR origen_rep='sin_soporte' THEN 'falta_soporte'
   WHEN distinta THEN 'discrepancia' ELSE 'listo' END;
 RETURN jsonb_build_object('fechaPago',p.fecha_pago,'moneda',p.moneda,'tcCobro',cobro,'tcRep',rep,
   'origenCobro',origen,'origenRep',origen_rep,'estado',estado,'discrepancia',distinta);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_paridad_cobro(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Mantener la validación de paridad propia de Tesorería (0209), los filtros
-- originales y la fecha de timbrado del documento. Cambia únicamente doc_rate.
CREATE OR REPLACE VIEW public.lp_financial_sources WITH (security_invoker=true) AS
SELECT s.organization_id,s.kind,s.id,s.variant,s.day,s.currency,s.amount,
  CASE WHEN s.kind IN ('rep','receipt') AND s.variant='' AND s.state='active' AND s.currency IN ('USD','EUR')
    THEN (public.lp_paridad_cobro(s.organization_id,s.id)->>
      (CASE WHEN s.kind='rep' THEN 'tcRep' ELSE 'tcCobro' END))::numeric
    ELSE s.doc_rate END AS doc_rate,s.reference,
  CASE WHEN c.was_applied IS FALSE THEN 'excluded' ELSE s.state END AS state,
  CASE WHEN c.was_applied THEN s.details||jsonb_build_object('_end',least(c.effective,(s.details->>'_end')::date))
    ELSE s.details END AS details
FROM public.lp_financial_sources_before_dates s
LEFT JOIN public.lp_supplier_credit_ends c ON s.kind='purchase_credit' AND c.org=s.organization_id AND c.note_id=s.id;
--> statement-breakpoint
REVOKE ALL ON public.lp_financial_sources FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Cambiar el cálculo en su origen, también para los históricos. No invocar
-- lp_rate con el día del timbre ni borrar otros avisos después de armar el evento.
DO $paridad$
DECLARE cuerpo text:=pg_get_functiondef('public.lp_source_base(uuid,text,text,date)'::regprocedure);
 ancla text; cambio text;
BEGIN
 ancla:=$a$fx:=public.lp_rate(rowdata.currency,rowdata.doc_rate,rowdata.day);
  IF rowdata.currency$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION '0278 · Revisar el cálculo de paridad de lp_source_base'; END IF;
 cambio:=$b$IF p_kind IN ('rep','receipt') AND v_variant='' AND rowdata.currency IN ('USD','EUR')
     AND tx_state IN ('active','pending') THEN
    fx:=CASE WHEN rowdata.doc_rate>1 AND rowdata.doc_rate<'Infinity'::numeric THEN rowdata.doc_rate END;
    IF fx IS NULL THEN issue:=coalesce(issue,'Falta acreditar el tipo de cambio a la fecha del pago'); END IF;
  ELSE
    fx:=public.lp_rate(rowdata.currency,rowdata.doc_rate,rowdata.day);
  END IF;
  IF rowdata.currency$b$;
 cuerpo:=replace(cuerpo,ancla,cambio);
 ancla:=$a$ext:=ext||jsonb_build_object('applications',public.lp_applications(p_org,p_kind,v_id,v_variant='lot'));$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION '0278 · Revisar las aplicaciones de lp_source_base'; END IF;
 -- Una aplicación directa en la misma divisa conserva los nominales. El
 -- diferencial en MXN usa la valuación a centavos de cada lado (como 0167).
 EXECUTE replace(cuerpo,ancla,ancla||$b$
    IF p_kind='receipt' AND v_variant='' AND tx_state='active' AND rowdata.currency IN ('USD','EUR')
       AND ext#>>'{applications,0,currency}'=rowdata.currency THEN
      IF fx IS NULL THEN ext:=ext-'fx';
      ELSIF NOT (coalesce((ext#>>'{applications,0,rate}')::numeric,0)>1
        AND jsonb_array_length(ext->'applications')=1
        AND ext#>'{applications,0,applied}'=to_jsonb(rowdata.amount)) THEN
        issue:=coalesce(issue,'Verifica la paridad e importe de la factura aplicada');
      ELSE
        ext:=ext||jsonb_build_object('fx',round(rowdata.amount*fx,2)
          -round(rowdata.amount*(ext#>>'{applications,0,rate}')::numeric,2));
      END IF;
    END IF;$b$);
END $paridad$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_base(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
