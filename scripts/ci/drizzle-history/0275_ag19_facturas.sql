-- Archivo suplementario del ERP anterior. El alta sólo se realiza desde la
-- confirmación de un cobro. Nunca se cambia la venta ni se genera cartera.
CREATE TABLE public.ag19_facturas (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations,
 cliente_id uuid NOT NULL REFERENCES public.clientes,
 factura_id uuid UNIQUE REFERENCES public.facturas,
 documento_id uuid NOT NULL UNIQUE REFERENCES public.cliente_documentos,
 uuid_cfdi uuid NOT NULL,
 folio text NOT NULL,
 resumen jsonb NOT NULL,
 autor uuid NOT NULL,
 motivo text NOT NULL,
 creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,uuid_cfdi), UNIQUE(organization_id,folio)
);
ALTER TABLE public.ag19_facturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ag19_facturas FORCE ROW LEVEL SECURITY;
CREATE POLICY ag19_facturas_scope ON public.ag19_facturas AS RESTRICTIVE TO authenticated
 USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON TABLE public.ag19_facturas FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX ag19_facturas_cliente ON public.ag19_facturas(organization_id,cliente_id);
--> statement-breakpoint
-- Distinguir una marca de migración de un cobro con dinero y de un REP.
-- Cualquier otro pago, aunque tenga el mismo importe, requiere aclaración.
CREATE FUNCTION public._ag19_ajuste(f public.facturas)
RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p.id FROM public.pagos_factura p
 WHERE p.organization_id=f.organization_id AND p.factura_id=f.id AND p.deleted_at IS NULL
   AND p.fecha_pago=f.fecha_emision AND p.moneda=f.moneda AND p.monto_aplicado_factura=f.total AND p.monto=f.total
   AND upper(btrim(p.referencia))='AJUSTE-LEGACY'
   AND p.lote_id IS NULL AND p.refacturacion_id IS NULL AND p.cuenta_bancaria_id IS NULL
   AND p.uuid_rep IS NULL AND p.estado_rep='NoAplica'
   AND p.rep_cancelado_en IS NULL AND p.rep_cancellation_status='none'
   AND p.facturapi_rep_id IS NULL AND p.facturapi_rep_claim_at IS NULL AND p.facturapi_rep_pendiente_id IS NULL
   AND NOT EXISTS (SELECT FROM public.pagos_factura otro WHERE otro.factura_id=f.id
      AND otro.id<>p.id AND otro.deleted_at IS NULL)
   AND NOT EXISTS (SELECT FROM public.bbva_movimientos m WHERE m.pago_factura_id=p.id AND m.deleted_at IS NULL)
$$;
REVOKE ALL ON FUNCTION public._ag19_ajuste(public.facturas) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Leer los importes de los comprobantes de ingreso PPD en USD. El lector
-- fiscal compartido vuelve a validar timbre, emisor, receptor, serie y fecha.
CREATE FUNCTION public._ag19_encabezado(p_xml text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE x xml; h record;
BEGIN
 IF coalesce(octet_length(p_xml),0) NOT BETWEEN 100 AND 1048576 OR p_xml ~* '<!(DOCTYPE|ENTITY)'
 THEN RAISE EXCEPTION 'CXCE_XML'; END IF;
 x:=xmlparse(document ltrim(p_xml,chr(65279)));
 SELECT * INTO STRICT h FROM XMLTABLE(
   XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c,'http://www.sat.gob.mx/TimbreFiscalDigital' AS t),
   '/c:Comprobante[@Version="4.0" and @TipoDeComprobante="I" and @MetodoPago="PPD" and @Moneda="USD"]'
   PASSING x COLUMNS folio text PATH '@Folio' NOT NULL, fecha timestamp PATH '@Fecha' NOT NULL,
   uuid uuid PATH 'c:Complemento/t:TimbreFiscalDigital/@UUID' NOT NULL,
   subtotal numeric PATH '@SubTotal' NOT NULL, total numeric PATH '@Total' NOT NULL,
   descuento numeric PATH '@Descuento' DEFAULT 0,
   iva numeric PATH 'c:Impuestos/@TotalImpuestosTrasladados' DEFAULT 0,
   retenciones int PATH 'count(c:Impuestos/c:Retenciones/c:Retencion)',
   otros int PATH 'count(c:Impuestos/c:Traslados/c:Traslado[not(@Impuesto="002")])',
   complementos int PATH 'count(c:Complemento/t:TimbreFiscalDigital)'
 ) AS datos;
 IF h.folio !~ '^[1-9][0-9]{0,2}$' OR length(h.folio)>3 OR h.complementos<>1
   OR h.otros<>0 OR h.retenciones<>0 OR h.descuento<>0 OR h.total NOT BETWEEN 0.01 AND 999999999999.99
   OR h.subtotal<=0 OR h.iva<0 OR h.subtotal+h.iva<>h.total OR round(h.subtotal,2)<>h.subtotal
 THEN RAISE EXCEPTION 'CXCE_CONCEPTO'; END IF;
 RETURN to_jsonb(h);
EXCEPTION WHEN OTHERS THEN
 IF SQLERRM LIKE 'CXCE_%' THEN RAISE; END IF;
 RAISE EXCEPTION 'CXCE_XML';
END $$;
REVOKE ALL ON FUNCTION public._ag19_encabezado(text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_factura(p_org uuid,p_cliente uuid,p_documento uuid,p_xml text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 h jsonb; x jsonb; d public.cliente_documentos; f public.facturas; muestra public.facturas;
 previo public.ag19_facturas; bloqueo text; ajuste uuid; v_huella text; total numeric; base numeric; iva numeric;
 ficha jsonb; clave uuid; ref text; tercero text;
BEGIN
 SELECT cd.* INTO d FROM public.cliente_documentos cd WHERE cd.id=p_documento AND cd.organization_id=p_org
   AND cd.cliente_id=p_cliente AND cd.deleted_at IS NULL AND lower(cd.nombre) LIKE '%.xml'
   AND cd.archivo LIKE 'clientes/'||p_cliente::text||'/%';
 IF d.id IS NULL OR d.tamano_bytes IS DISTINCT FROM octet_length(p_xml) THEN RAISE EXCEPTION 'CXCE_IDENTIDAD'; END IF;
 SELECT upper(btrim(c.rfc)) INTO tercero FROM public.clientes c
   WHERE c.id=p_cliente AND c.organization_id=p_org AND c.deleted_at IS NULL;
 IF nullif(tercero,'') IS NULL THEN RAISE EXCEPTION 'CXCE_IDENTIDAD'; END IF;
 h:=public._ag19_encabezado(p_xml);
 clave:=(h->>'uuid')::uuid; ref:=h->>'folio'; total:=(h->>'total')::numeric;
 base:=(h->>'subtotal')::numeric; iva:=(h->>'iva')::numeric;
 v_huella:=encode(sha256(convert_to(p_xml,'UTF8')),'hex');
 -- Un UUID o folio archivado, sustituido o nativo impide derivar una ficha ausente.
 IF EXISTS(SELECT FROM public.facturas z WHERE z.organization_id=p_org
     AND (upper(btrim(z.uuid_fiscal))=upper(clave::text) OR
      (z.numero=ref AND coalesce(z.serie,'')='' AND (z.deleted_at IS NOT NULL OR z.cliente_id<>p_cliente))))
 THEN RAISE EXCEPTION 'CXCE_DUPLICADO'; END IF;
 SELECT z.* INTO f FROM public.facturas z WHERE z.organization_id=p_org AND z.numero=ref AND coalesce(z.serie,'')='';
 muestra:=f;
 IF f.id IS NULL THEN
   muestra.id:=p_documento; muestra.numero:=ref; muestra.organization_id:=p_org; muestra.cliente_id:=p_cliente;
   muestra.moneda:='USD'; muestra.fecha_emision:=(h->>'fecha')::date; muestra.estado:='Emitida';
 ELSIF f.cliente_id IS DISTINCT FROM p_cliente OR f.moneda<>'USD' OR f.fecha_emision IS DISTINCT FROM (h->>'fecha')::date
   OR f.cancelado_en IS NOT NULL OR f.cancelacion_solicitada_en IS NOT NULL OR f.facturapi_claim_at IS NOT NULL
   OR coalesce(f.metodo_pago,'PPD')<>'PPD' OR f.evaluacion_fiscal IS NOT NULL
 THEN RAISE EXCEPTION 'CXCE_IDENTIDAD'; END IF;
 -- Sólo la copia en memoria recibe el importe original. Jamás se relaja
 -- el cotejo de ag09_fiscal ni se actualiza la fila operativa.
 muestra.total:=total;
 x:=public._ag09_xml(muestra,NULL,p_xml);
 IF abs((SELECT sum((v->>'importe')::numeric) FROM jsonb_array_elements(x->'conceptos') v)-base)>=0.005
    OR coalesce((SELECT round(sum((v->>'iva')::numeric),2) FROM jsonb_array_elements(x->'conceptos') v),0)<>iva
    OR EXISTS(SELECT FROM jsonb_array_elements(x->'conceptos') v WHERE (v->>'descuento')::numeric<>0
       OR (v->>'retenciones')::int<>0 OR (v->>'importe')::numeric NOT BETWEEN 0 AND 999999999999.99
       OR ((v->>'traslados')::int>0 AND v->>'impuesto' IS DISTINCT FROM '002'))
 THEN RAISE EXCEPTION 'CXCE_CONCEPTO'; END IF;
 IF EXISTS(SELECT FROM public.cxc_cfdi_externo e WHERE e.organization_id=p_org
    AND (e.uuid_cfdi=clave OR (e.factura_id=f.id AND e.tipo='I'))
    AND (e.factura_id IS DISTINCT FROM f.id OR e.uuid_cfdi<>clave OR e.tipo<>'I' OR e.huella<>v_huella))
 THEN RAISE EXCEPTION 'CXCE_DUPLICADO'; END IF;
 SELECT a.* INTO previo FROM public.ag19_facturas a WHERE a.organization_id=p_org
   AND (a.uuid_cfdi=clave OR a.documento_id=p_documento OR a.folio=ref);
 IF previo.id IS NOT NULL THEN
   IF previo.uuid_cfdi<>clave OR previo.cliente_id<>p_cliente OR previo.resumen->>'huella' IS DISTINCT FROM v_huella
   THEN RAISE EXCEPTION 'CXCE_DUPLICADO'; END IF;
   bloqueo:='El comprobante ya se aplicó a un cobro histórico.';
 ELSIF f.id IS NOT NULL THEN
   ajuste:=public._ag19_ajuste(f);
   IF EXISTS(SELECT FROM public.cxc_cfdi_externo e WHERE e.factura_id=f.id AND (e.tipo<>'I'
       OR (SELECT ce.pendientes FROM public.cxc_cotejo_externo ce WHERE ce.documento=e.id
            ORDER BY ce.creado DESC,ce.id DESC LIMIT 1)))
      OR EXISTS(SELECT FROM public.factura_notas_credito nc WHERE nc.factura_id=f.id
         AND nc.deleted_at IS NULL AND nc.estado<>'Cancelada')
   THEN bloqueo:='Revisa el REP o la nota de crédito vinculada antes de aplicar.';
   ELSIF f.total<>total AND (f.total<>base OR iva<=0)
   THEN bloqueo:='La diferencia supera el cotejo de subtotal e IVA. Revisa el ERP anterior.';
   ELSIF ajuste IS NULL OR f.estado<>'Pagada' OR public._saldo_factura_calc(f.id) IS DISTINCT FROM 0
   THEN bloqueo:='Revisa el pago o el saldo de la factura. Se requiere un único ajuste de migración sin vínculo bancario.';
   END IF;
 END IF;
 ficha:=jsonb_build_object('id',previo.id,'cliente',p_cliente,'documento',p_documento,'factura',f.id,'folio',ref,
  'uuid',clave,'fecha',muestra.fecha_emision,'moneda','USD','subtotal',base,'iva',iva,'total',total,'tc',x->'tc',
  'subtotalMigrado',f.subtotal,'ivaMigrado',f.iva,'totalMigrado',f.total,'tcMigrado',f.tipo_cambio,'diferencia',total-f.total,
  'estado',CASE WHEN f.id IS NULL THEN 'ausente' WHEN f.total<>total THEN 'incompleta' ELSE 'coincide' END,
  'huella',v_huella,'ajuste',ajuste,'bloqueo',bloqueo);
 RETURN ficha||jsonb_build_object('revision',encode(sha256(convert_to(jsonb_build_array(ficha,d.archivo,d.updated_at,
   f.updated_at,public.fecha_negocio_mx())::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public._ag19_factura(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Llamada interna al final de la validación humana, en la misma
-- transacción que el abono. Ninguna API puede insertar una ficha aislada.
CREATE FUNCTION public._ag19_guardar_factura(p_org uuid,p_actor uuid,p_cliente uuid,p_documento uuid,
 p_xml text,p_revision text,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE ficha jsonb; id_ficha uuid; h jsonb;
BEGIN
 IF p_actor IS NULL OR p_actor IS DISTINCT FROM auth.uid() OR p_org IS DISTINCT FROM public.org_scope()
    OR public.rls_tenant_scope_ok(p_org) IS NOT TRUE
    OR public.has_any_role_in_org_exact(p_actor,ARRAY['admin','admin_org','contador','super_admin']::public.app_role[],p_org) IS NOT TRUE
    OR coalesce(length(btrim(p_motivo)),0) NOT BETWEEN 10 AND 500
 THEN RAISE EXCEPTION 'CXCE_ACCESO' USING ERRCODE='42501'; END IF;
 h:=public._ag19_encabezado(p_xml);
 PERFORM 1 FROM public.clientes c WHERE c.organization_id=p_org AND c.id=p_cliente FOR SHARE;
 PERFORM 1 FROM public.cliente_documentos d WHERE d.organization_id=p_org AND d.id=p_documento FOR UPDATE;
 PERFORM 1 FROM public.facturas f WHERE f.organization_id=p_org AND f.numero=h->>'folio' AND coalesce(f.serie,'')='' FOR UPDATE;
 PERFORM 1 FROM public.pagos_factura p JOIN public.facturas f ON f.id=p.factura_id
   WHERE f.organization_id=p_org AND f.numero=h->>'folio' AND coalesce(f.serie,'')='' ORDER BY p.id FOR UPDATE OF p;
 ficha:=public._ag19_factura(p_org,p_cliente,p_documento,p_xml);
 IF p_revision IS NULL OR ficha->>'revision' IS DISTINCT FROM p_revision OR ficha->>'bloqueo' IS NOT NULL
 THEN RAISE EXCEPTION 'CXCE_REVISION'; END IF;
 id_ficha:=gen_random_uuid();
 ficha:=ficha||jsonb_build_object('id',id_ficha);
 INSERT INTO public.ag19_facturas(id,organization_id,cliente_id,factura_id,documento_id,uuid_cfdi,folio,resumen,autor,motivo)
 VALUES(id_ficha,p_org,p_cliente,(ficha->>'factura')::uuid,p_documento,(ficha->>'uuid')::uuid,ficha->>'folio',ficha,p_actor,btrim(p_motivo));
 RETURN ficha;
END $$;
REVOKE ALL ON FUNCTION public._ag19_guardar_factura(uuid,uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_consultar_facturas(p_org uuid,p_cliente uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg((a.resumen-'revision')||jsonb_build_object('creado',a.creado)
   ORDER BY a.folio::int),'[]'::jsonb)
 FROM public.ag19_facturas a
 JOIN public.clientes c ON c.id=a.cliente_id AND c.organization_id=a.organization_id AND c.deleted_at IS NULL
 WHERE a.organization_id=p_org AND a.cliente_id=p_cliente
$$;
REVOKE ALL ON FUNCTION public._ag19_consultar_facturas(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.ag19_consultar_facturas(p_cliente uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid:=public.org_scope(); actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR org IS NULL OR public.rls_tenant_scope_ok(org) IS NOT TRUE
    OR public.has_any_role_in_org_exact(actor,ARRAY['admin','admin_org','contador','super_admin','tesorero',
       'auxiliar_contable','ejecutivo_cobranza']::public.app_role[],org) IS NOT TRUE
 THEN RETURN '[]'::jsonb; END IF;
 RETURN public._ag19_consultar_facturas(org,p_cliente);
END $$;
REVOKE ALL ON FUNCTION public.ag19_consultar_facturas(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag19_consultar_facturas(uuid) TO authenticated;
