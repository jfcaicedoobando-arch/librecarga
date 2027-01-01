-- El abono ya existe. La reserva se conserva incluso si se pierde la respuesta
-- del PAC. Sólo el XML de pago verificado permite liquidar la cartera externa.
CREATE TABLE public.rep_agrupados (
 movimiento uuid PRIMARY KEY REFERENCES public.bbva_movimientos,
 organization_id uuid NOT NULL REFERENCES public.organizations,
 cuenta uuid NOT NULL REFERENCES public.cuentas_bancarias,
 cliente uuid NOT NULL REFERENCES public.clientes,
 actor uuid NOT NULL, acceso uuid REFERENCES public.mcp_accesos,
 fecha date NOT NULL, importe numeric(19,2) NOT NULL CHECK (importe>0),
 version text NOT NULL, revision text NOT NULL UNIQUE CHECK (revision ~ '^[0-9a-f]{64}$'),
 resumen jsonb NOT NULL, huella_xml text NOT NULL, creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 proveedor text UNIQUE, rep uuid UNIQUE, folio text, verificado timestamptz,
 UNIQUE (organization_id,movimiento),
 CHECK (num_nonnulls(rep,folio,verificado) IN (0,3) AND (rep IS NULL OR proveedor IS NOT NULL))
);
ALTER TABLE public.rep_agrupados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rep_agrupados FORCE ROW LEVEL SECURITY;
CREATE POLICY rep_agrupados_scope ON public.rep_agrupados AS RESTRICTIVE TO authenticated
 USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK(false);
REVOKE ALL ON public.rep_agrupados FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Una sola clave para los tres tipos impide reutilizar un CFDI en otro abono.
-- La referencia a una factura eliminada sirve únicamente para inmovilizarla.
CREATE TABLE public.rep_agrupado_documentos (
 organization_id uuid NOT NULL, movimiento uuid NOT NULL,
 FOREIGN KEY(organization_id,movimiento) REFERENCES public.rep_agrupados(organization_id,movimiento),
 uuid_cfdi uuid PRIMARY KEY, tipo text NOT NULL CHECK(tipo IN ('I','E','P')),
 folio text, factura_id uuid UNIQUE REFERENCES public.facturas,
 relacionado uuid REFERENCES public.rep_agrupado_documentos(uuid_cfdi),
 contenido text NOT NULL, importe numeric(19,2) NOT NULL CHECK(importe>0),
 credito numeric(19,2) NOT NULL DEFAULT 0 CHECK(credito>=0 AND credito<importe),
 aplicado numeric(19,2) NOT NULL DEFAULT 0 CHECK(aplicado>=0 AND aplicado<=importe-credito),
 saldo numeric(19,2) GENERATED ALWAYS AS
   (CASE WHEN tipo='I' THEN importe-credito-aplicado END) STORED,
 CHECK ((tipo='E')=(relacionado IS NOT NULL) AND
   (tipo='I' OR (factura_id IS NULL AND credito=0 AND aplicado=0)))
);
CREATE INDEX rep_agrupado_movimiento ON public.rep_agrupado_documentos(movimiento);
CREATE UNIQUE INDEX rep_agrupado_folio ON public.rep_agrupado_documentos(organization_id,folio) WHERE tipo='I';
CREATE UNIQUE INDEX rep_agrupado_timbre ON public.rep_agrupado_documentos(movimiento) WHERE tipo='P';
ALTER TABLE public.rep_agrupado_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rep_agrupado_documentos FORCE ROW LEVEL SECURITY;
CREATE POLICY rep_agrupado_documentos_scope ON public.rep_agrupado_documentos AS RESTRICTIVE TO authenticated
 USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK(false);
REVOKE ALL ON public.rep_agrupado_documentos FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El permiso previo se concedió sólo para sustituir. La emisión agrupada
-- requiere otra decisión de la persona, también después de renovar el acceso.
ALTER TABLE public.mcp_accesos ADD COLUMN rep_agrupado boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.mcp_permiso_rep_agrupado(p_org uuid,p_acceso uuid DEFAULT NULL,p_habilitado boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE usuario uuid:=auth.uid(); vigente jsonb; a public.mcp_accesos;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR usuario IS NULL OR p_org IS DISTINCT FROM public.org_scope()
   OR public.conciliacion_habilitada(p_org) IS NOT TRUE OR num_nonnulls(p_acceso,p_habilitado)=1
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 vigente:=public._mcp_perfil(p_org,usuario);
 IF coalesce(vigente->>'rol','') NOT IN ('admin','admin_org','contador')
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_acceso IS NOT NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=p_acceso AND k.org=p_org AND k.persona=usuario
     AND k.perfil=vigente AND k.preparar AND k.revocado IS NULL AND k.vence>clock_timestamp() FOR NO KEY UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF a.rep_agrupado IS DISTINCT FROM p_habilitado THEN
     UPDATE public.mcp_accesos SET rep_agrupado=p_habilitado WHERE id=a.id;
     INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
       VALUES(p_org,usuario,'mcp_permiso_rep_agrupado','configuracion',a.id,'Emisión de REP agrupado por MCP',
         jsonb_build_object('habilitado',p_habilitado));
   END IF;
 END IF;
 RETURN jsonb_build_object('accesos',coalesce((SELECT jsonb_agg(k.id ORDER BY k.id)
   FROM public.mcp_accesos k WHERE k.org=p_org AND k.persona=usuario AND k.perfil=vigente
     AND k.preparar AND k.rep_agrupado AND k.revocado IS NULL AND k.vence>clock_timestamp()),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.mcp_permiso_rep_agrupado(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_permiso_rep_agrupado(uuid,uuid,boolean) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public._rep_agrupado_habilitado(a public.mcp_accesos)
RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 RETURN a.preparar AND a.rep_agrupado AND a.revocado IS NULL AND a.vence>clock_timestamp()
   AND a.perfil->>'rol' IN ('admin','admin_org','contador')
   AND a.perfil=public._mcp_perfil(a.org,a.persona);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_habilitado(public.mcp_accesos) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La identidad OAuth sólo se acepta si corresponde a un acceso OAuth. Una
-- clave de preparación, incluso renovada, no adquiere el permiso fiscal.
CREATE FUNCTION public.rep_agrupado_mcp(p_huella text,p_perfil text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.mcp_accesos;
BEGIN
 IF num_nonnulls(p_huella,p_perfil)<>1 THEN RETURN NULL; END IF;
 IF p_perfil IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.modo='clave'
     AND NOT EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=k.id) FOR SHARE;
 ELSE
   SELECT k.* INTO a FROM public.mcp_accesos k JOIN public.mcp_oauth_accesos o ON o.acceso=k.id
     WHERE k.id::text=lower(p_perfil) AND k.modo='oauth' FOR SHARE OF k,o;
 END IF;
 IF NOT FOUND OR public._rep_agrupado_habilitado(a) IS NOT TRUE THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('org',a.org,'actor',a.persona,'acceso',a.id);
END $$;
REVOKE ALL ON FUNCTION public.rep_agrupado_mcp(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rep_agrupado_mcp(text,text) TO service_role;
--> statement-breakpoint
CREATE FUNCTION public._rep_agrupado_acceso(empresa uuid,usuario uuid,conexion uuid)
RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a public.mcp_accesos; emisor text;
BEGIN
 IF conexion IS NOT NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k
    WHERE k.id=conexion AND k.org=empresa AND k.persona=usuario FOR SHARE;
   IF NOT FOUND OR public._rep_agrupado_habilitado(a) IS NOT TRUE THEN
     RAISE EXCEPTION 'REP_AGRUPADO_ACCESO' USING ERRCODE='42501';
   END IF;
 END IF;
 -- En la web no se requiere conexión contable. Sólo el rol de plataforma
 -- super_admin se reconoce sin membresía fiscal propia de la empresa.
 SELECT upper(btrim(c.valor #>> '{}')) INTO emisor FROM public.organizations o
 JOIN public.configuracion c ON c.organization_id=o.id AND c.categoria='empresa' AND c.clave='rfc'
 JOIN auth.users u ON u.id=usuario AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
 WHERE o.id=empresa AND o.activo FOR SHARE OF o,c,u;
 IF coalesce(emisor,'') !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'
   OR (conexion IS NOT NULL AND a.perfil->>'rfc' IS DISTINCT FROM emisor)
   OR NOT (EXISTS(SELECT FROM public.organization_members m WHERE m.organization_id=empresa AND m.user_id=usuario
     AND m.role::text IN ('admin','admin_org','contador') FOR SHARE)
     OR EXISTS(SELECT FROM public.user_roles rol WHERE rol.user_id=usuario AND rol.role='super_admin' FOR SHARE))
 THEN RAISE EXCEPTION 'REP_AGRUPADO_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN emisor;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_acceso(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Se incluyen vínculos históricos, incluso si luego se revirtieron.
CREATE FUNCTION public._rep_agrupado_abono(m public.bbva_movimientos,cuenta public.cuentas_bancarias)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 -- El auxiliar admite también una captura manual identificada. En ambos
 -- casos la evidencia del extracto se concilia por separado.
 IF m.organization_id IS DISTINCT FROM cuenta.organization_id OR m.cuenta_bancaria_id IS DISTINCT FROM cuenta.id
   OR cuenta.moneda IS DISTINCT FROM 'MXN' OR m.fecha<cuenta.fecha_saldo_inicial
   OR m.origen IS DISTINCT FROM 'estado_cuenta' OR m.hash_dedupe IS NULL OR NOT (m.hash_dedupe ~ '^(bbva-v2-)?[0-9a-f]{40}$'
     OR (m.hash_dedupe ~* '^manual-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND coalesce(btrim(m.referencia),'')<>''))
   OR m.importado_por IS NULL OR m.deleted_at IS NOT NULL OR m.estado_conciliacion<>'Pendiente'
   OR m.motivo_ignorar<>'' OR m.cargo<>0 OR m.abono<=0 OR m.abono<>round(m.abono,2)
   OR m.fecha>public.fecha_negocio_mx() OR m.fecha<=public.cierre_periodo_fecha(m.organization_id)
   OR num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,m.pago_proveedor_id,m.pago_proveedor_lote_id,
     m.anticipo_proveedor_id,m.traspaso_id,m.conciliado_por,m.conciliado_at)>0
   OR EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.organization_id=m.organization_id
     AND b.cuenta_bancaria_id=m.cuenta_bancaria_id AND b.fecha=m.fecha AND b.abono=m.abono
     AND b.id<>m.id AND b.deleted_at IS NULL)
   OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id)
   OR EXISTS(SELECT FROM public.banco_correcciones_lote c WHERE c.movimiento=m.id)
   OR EXISTS(SELECT FROM public.fx_traspasos t WHERE m.id IN (t.abono,t.cargo))
   OR EXISTS(SELECT FROM public.banco_expedientes_cobro h WHERE h.organization_id=m.organization_id
     AND (h.partidas||h.desglose) @> jsonb_build_array(jsonb_build_object('movimiento',m.id)))
   OR EXISTS(SELECT FROM public.ag19_depositos d WHERE d.organization_id=m.organization_id
     AND m.id::text IN (d.acuse->>'movimiento',d.resumen->>'movimiento'))
   OR EXISTS(SELECT FROM public.bitacora_actividad b WHERE b.organization_id=m.organization_id AND b.entidad_id=m.id
     AND b.modulo='tesoreria' AND b.accion ~* '(concili|desvincular|reversar)')
 THEN RAISE EXCEPTION 'REP_AGRUPADO_MOVIMIENTO'; END IF;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_abono(public.bbva_movimientos,public.cuentas_bancarias) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Primera validación independiente del resumen de Edge. El corte de folios
-- de AG09 no se extiende aquí ni se modifica la serie de facturación nativa.
CREATE FUNCTION public._rep_agrupado_xml(contenido text,emisor text,receptor text,dia date)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE x xml; h record;
BEGIN
 IF coalesce(octet_length(contenido),0) NOT BETWEEN 100 AND 262144 OR contenido ~* '<!(DOCTYPE|ENTITY)'
 THEN RAISE EXCEPTION 'REP_AGRUPADO_XML'; END IF;
 x:=xmlparse(document ltrim(contenido,chr(65279)));
 SELECT * INTO STRICT h FROM XMLTABLE(
   XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c,'http://www.sat.gob.mx/TimbreFiscalDigital' AS t),
   '/c:Comprobante[@Version="4.0" and @Moneda="MXN" and @Sello!=""]' PASSING x COLUMNS
    tipo text PATH '@TipoDeComprobante' NOT NULL, folio text PATH '@Folio', serie text PATH '@Serie',
    fecha timestamp PATH '@Fecha' NOT NULL, metodo text PATH '@MetodoPago' NOT NULL, forma text PATH '@FormaPago',
    origen text PATH 'c:Emisor/@Rfc' NOT NULL, destino text PATH 'c:Receptor/@Rfc' NOT NULL,
    uso text PATH 'c:Receptor/@UsoCFDI' NOT NULL,
    base numeric PATH '@SubTotal' NOT NULL, descuento numeric PATH '@Descuento' DEFAULT 0,
    tc numeric PATH '@TipoCambio' DEFAULT 1, total numeric PATH '@Total' NOT NULL,
    iva numeric PATH 'c:Impuestos/@TotalImpuestosTrasladados' NOT NULL,
    base_iva numeric PATH 'c:Impuestos/c:Traslados/c:Traslado[@Impuesto="002" and @TipoFactor="Tasa" and @TasaOCuota=0.16]/@Base' NOT NULL,
    traslado numeric PATH 'c:Impuestos/c:Traslados/c:Traslado/@Importe' NOT NULL,
    retenciones int PATH 'count(.//c:Retencion)', relaciones int PATH 'count(c:CfdiRelacionados/c:CfdiRelacionado)',
    relacionado uuid PATH 'c:CfdiRelacionados[@TipoRelacion="01"]/c:CfdiRelacionado/@UUID',
    uuid uuid PATH 'c:Complemento/t:TimbreFiscalDigital[@Version="1.1" and @SelloSAT!="" and @SelloCFD=../../@Sello]/@UUID' NOT NULL,
    timbre timestamp PATH 'c:Complemento/t:TimbreFiscalDigital/@FechaTimbrado' NOT NULL
 ) AS datos;
 IF h.origen IS DISTINCT FROM emisor OR h.destino IS DISTINCT FROM receptor
    OR h.fecha::date>dia OR h.timbre::date>public.fecha_negocio_mx() OR h.tc<>1
    OR h.tipo NOT IN ('I','E') OR h.descuento<>0 OR h.retenciones<>0 OR h.uuid='00000000-0000-0000-0000-000000000000'
    OR h.total NOT BETWEEN 0.01 AND 999999999999.99 OR h.base<=0 OR h.base<>round(h.base,2)
    OR h.base<>h.base_iva OR h.iva<>h.traslado OR h.iva<>round(h.base*0.16,2) OR h.base+h.iva<>h.total
    OR (h.tipo='I' AND (coalesce(h.serie,'')<>'' OR coalesce(h.folio,'') !~ '^[1-9][0-9]{0,8}$'
       OR h.metodo<>'PPD' OR h.forma IS DISTINCT FROM '99' OR h.relaciones<>0))
    OR (h.tipo='E' AND (h.relaciones<>1 OR h.relacionado IS NULL OR h.metodo<>'PUE' OR h.uso<>'G02'))
 THEN RAISE EXCEPTION 'REP_AGRUPADO_XML'; END IF;
 RETURN jsonb_build_object('uuid',h.uuid,'tipo',h.tipo,'fecha',h.fecha::date,'folio',h.folio,
   'base',h.base,'iva',h.iva,'total',h.total,'relacionado',h.relacionado);
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'REP_AGRUPADO_XML';
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_xml(text,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Las búsquedas de antecedentes incluyen bajas y cancelaciones. Un reintento
-- de un expediente existente nunca pasa de nuevo por el alta de documentos.
CREATE FUNCTION public._rep_agrupado_previo(empresa uuid,claves uuid[],proveedor text)
RETURNS boolean LANGUAGE sql SET search_path='' AS $$
 WITH ids AS (SELECT unnest(claves)::text AS id)
 SELECT EXISTS(SELECT FROM public.rep_agrupado_documentos d WHERE d.uuid_cfdi=ANY(claves))
   OR EXISTS(SELECT FROM public.facturas f WHERE f.organization_id=empresa AND lower(trim(f.uuid_fiscal)) IN (TABLE ids))
   OR EXISTS(SELECT FROM public.factura_notas_credito n WHERE n.organization_id=empresa AND lower(trim(n.uuid_fiscal)) IN (TABLE ids))
   OR EXISTS(SELECT FROM public.pagos_factura p WHERE p.organization_id=empresa AND
     (lower(trim(p.uuid_rep)) IN (TABLE ids) OR lower(trim(p.rep_cancelado_uuid)) IN (TABLE ids)
      OR proveedor IN (p.facturapi_rep_id,p.rep_cancelado_facturapi_id,p.facturapi_rep_pendiente_id)))
   OR EXISTS(SELECT FROM public.sustituciones_rep s WHERE s.organization_id=empresa AND
     (s.original=ANY(claves) OR s.sustituto=ANY(claves) OR proveedor IN (s.proveedor_original,s.proveedor_nuevo)))
   OR EXISTS(SELECT FROM public.intentos_rep_isr i WHERE i.organization_id=empresa AND
     (lower(trim(i.uuid_fiscal)) IN (TABLE ids) OR i.facturapi_id=proveedor))
   OR EXISTS(SELECT FROM public.intentos_nota_credito_isr i WHERE i.organization_id=empresa AND lower(trim(i.uuid_fiscal)) IN (TABLE ids))
   OR EXISTS(SELECT FROM public.intentos_timbrado_isr i WHERE i.organization_id=empresa AND lower(trim(i.uuid_fiscal)) IN (TABLE ids))
   OR EXISTS(SELECT FROM public.ag19_facturas a WHERE a.organization_id=empresa AND a.uuid_cfdi=ANY(claves))
   OR EXISTS(SELECT FROM public.cxc_cfdi_externo c WHERE c.organization_id=empresa AND
     (c.uuid_cfdi=ANY(claves) OR lower(c.resumen#>>'{aplicacion,documento}') IN (TABLE ids)
      OR (c.tipo IN ('P','E') AND EXISTS(SELECT FROM ids WHERE strpos(lower(c.contenido),ids.id)>0))))
$$;
REVOKE ALL ON FUNCTION public._rep_agrupado_previo(uuid,uuid[],text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._rep_agrupado_originales(m public.bbva_movimientos,emisor text,resumen jsonb,xmls jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 cliente uuid:=(resumen->>'cliente')::uuid; receptor text; doc jsonb; docs jsonb:='[]'; claves uuid[];
 f public.facturas; nota jsonb; credito numeric; importe numeric:=0; archivo record;
 facturas jsonb:='[]'; notas jsonb:='[]'; esperado jsonb;
BEGIN
 IF jsonb_typeof(xmls) IS DISTINCT FROM 'array' OR jsonb_array_length(xmls) NOT BETWEEN 2 AND 12
    OR (SELECT sum(octet_length(value)) FROM jsonb_array_elements_text(xmls))>1048576
    OR jsonb_typeof(resumen->'facturas') IS DISTINCT FROM 'array'
    OR jsonb_typeof(resumen->'notas') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'REP_AGRUPADO_DATOS'; END IF;
 SELECT upper(trim(c.rfc)) INTO receptor FROM public.clientes c
 WHERE c.id=cliente AND c.organization_id=m.organization_id AND c.deleted_at IS NULL FOR SHARE;
 IF nullif(receptor,'') IS NULL OR receptor=emisor OR EXISTS(SELECT FROM public.clientes c
    WHERE c.id<>cliente AND c.organization_id=m.organization_id AND c.deleted_at IS NULL AND upper(trim(c.rfc))=receptor)
 THEN RAISE EXCEPTION 'REP_AGRUPADO_CLIENTE'; END IF;
 FOR archivo IN SELECT * FROM jsonb_array_elements_text(xmls) WITH ORDINALITY LOOP
   doc:=public._rep_agrupado_xml(archivo.value,emisor,receptor,m.fecha);
   IF EXISTS(SELECT FROM jsonb_array_elements(docs) z WHERE z->>'uuid'=doc->>'uuid'
     OR (z->>'tipo'=doc->>'tipo' AND (CASE doc->>'tipo' WHEN 'I' THEN z->>'folio'=doc->>'folio'
       ELSE z->>'relacionado'=doc->>'relacionado' END)))
   THEN RAISE EXCEPTION 'REP_AGRUPADO_DUPLICADO'; END IF;
   docs:=docs||jsonb_build_array(doc||jsonb_build_object('indice',archivo.ordinality-1));
 END LOOP;
 SELECT array_agg((x->>'uuid')::uuid) INTO claves FROM jsonb_array_elements(docs) x;
 IF public._rep_agrupado_previo(m.organization_id,claves,NULL) THEN RAISE EXCEPTION 'REP_AGRUPADO_DUPLICADO'; END IF;
 FOR doc IN SELECT x FROM jsonb_array_elements(docs) x WHERE x->>'tipo'='I' LOOP
   -- Se admite una ficha archivada sin operaciones sólo si identifica la
   -- misma venta. F957 y 957 pertenecen a series diferentes.
   SELECT * INTO f FROM public.facturas t WHERE t.organization_id=m.organization_id
     AND t.numero=doc->>'folio' AND coalesce(t.serie,'')='' FOR SHARE;
   IF FOUND THEN
     IF f.deleted_at IS NULL OR f.cliente_id<>cliente OR f.moneda<>'MXN' OR f.fecha_emision<>(doc->>'fecha')::date
       OR f.total<>(doc->>'total')::numeric OR coalesce(nullif(upper(trim(f.rfc_cliente)),''),receptor)<>receptor
       OR coalesce(nullif(f.metodo_pago,''),'PPD')<>'PPD' OR coalesce(f.uuid_fiscal,'')<>''
       OR num_nonnulls(f.facturapi_id,f.facturapi_pendiente_id,f.facturapi_claim_at,f.timbrado_en,
         f.cancelado_en,f.cancelacion_solicitada_en,f.sustituida_por,f.sustituye_a)>0
       OR EXISTS(SELECT FROM public.facturas t WHERE t.organization_id=m.organization_id
         AND t.numero=f.numero AND coalesce(t.serie,'')='' AND t.id<>f.id)
       OR EXISTS(SELECT FROM public.pagos_factura p WHERE p.factura_id=f.id)
       OR EXISTS(SELECT FROM public.factura_notas_credito n WHERE n.factura_id=f.id)
       OR EXISTS(SELECT FROM public.cxc_cfdi_externo c WHERE c.factura_id=f.id)
       OR EXISTS(SELECT FROM public.intentos_timbrado_isr i WHERE i.factura_id=f.id)
       OR EXISTS(SELECT FROM public.intentos_rep_isr i WHERE i.factura_id=f.id)
     THEN RAISE EXCEPTION 'REP_AGRUPADO_ANTECEDENTE'; END IF;
     docs:=jsonb_set(docs,ARRAY[doc->>'indice','factura_id'],to_jsonb(f.id));
   END IF;
   IF EXISTS(SELECT FROM public.ag19_facturas a WHERE a.organization_id=m.organization_id AND a.folio=doc->>'folio')
     OR EXISTS(SELECT FROM public.rep_agrupado_documentos d WHERE d.organization_id=m.organization_id
       AND d.tipo='I' AND d.folio=doc->>'folio')
   THEN RAISE EXCEPTION 'REP_AGRUPADO_DUPLICADO'; END IF;
   SELECT x INTO nota FROM jsonb_array_elements(docs) x WHERE x->>'relacionado'=doc->>'uuid';
   credito:=coalesce((nota->>'total')::numeric,0);
   IF nota IS NOT NULL THEN
     IF nota->>'fecha'<doc->>'fecha' OR credito>=(doc->>'total')::numeric THEN RAISE EXCEPTION 'REP_AGRUPADO_NOTA'; END IF;
     notas:=notas||jsonb_build_array(jsonb_build_object('uuid',nota->>'uuid','factura',doc->>'uuid',
       'importe',credito,'fecha',nota->>'fecha'));
   END IF;
   importe:=importe+(doc->>'total')::numeric-credito;
   facturas:=facturas||jsonb_build_array(jsonb_build_object('uuid',doc->>'uuid','folio',doc->>'folio',
     'fecha',doc->>'fecha','original',doc->'total','credito',credito,'aplicado',(doc->>'total')::numeric-credito,
     'base',(doc->>'base')::numeric-coalesce((nota->>'base')::numeric,0),
     'iva',(doc->>'iva')::numeric-coalesce((nota->>'iva')::numeric,0),'saldo',0));
 END LOOP;
 esperado:=jsonb_build_object('movimiento',m.id,'fecha',m.fecha,'importe',m.abono,'moneda','MXN',
   'cliente',cliente,'emisor',emisor,'receptor',receptor);
 IF jsonb_array_length(facturas) NOT BETWEEN 2 AND 10 OR importe<>m.abono
   OR jsonb_array_length(facturas)+jsonb_array_length(notas)<>jsonb_array_length(docs)
   OR (resumen-ARRAY['facturas','notas']) IS DISTINCT FROM esperado
   OR jsonb_array_length(resumen->'facturas')<>jsonb_array_length(facturas)
   OR jsonb_array_length(resumen->'notas')<>jsonb_array_length(notas)
   OR EXISTS((SELECT value FROM jsonb_array_elements(facturas))
     EXCEPT ALL (SELECT value FROM jsonb_array_elements(resumen->'facturas')))
   OR EXISTS((SELECT value FROM jsonb_array_elements(notas))
     EXCEPT ALL (SELECT value FROM jsonb_array_elements(resumen->'notas')))
 THEN RAISE EXCEPTION 'REP_AGRUPADO_RESUMEN'; END IF;
 RETURN docs;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_originales(public.bbva_movimientos,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Se coteja el pago contra lo reservado, nunca contra un desglose nuevo
-- enviado en la confirmación. EXCEPT ALL detecta faltantes y UUID repetidos.
CREATE FUNCTION public._rep_agrupado_timbre(r public.rep_agrupados,datos jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE contenido text:=datos->>'xml'; x xml; p record; cantidad int; comprobantes jsonb:=r.resumen->'facturas';
BEGIN
 IF coalesce(octet_length(contenido),0) NOT BETWEEN 100 AND 1048576 OR contenido ~* '<!(DOCTYPE|ENTITY)'
 THEN RAISE EXCEPTION 'REP_AGRUPADO_TIMBRE'; END IF;
 x:=xmlparse(document ltrim(contenido,chr(65279)));
 SELECT * INTO STRICT p FROM XMLTABLE(
   XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c,'http://www.sat.gob.mx/TimbreFiscalDigital' AS t,
     'http://www.sat.gob.mx/Pagos20' AS pago),
   '/c:Comprobante[@Version="4.0" and @TipoDeComprobante="P" and @Moneda="XXX" and @Total=0 and @Sello!=""]'
   PASSING x COLUMNS
    serie text PATH '@Serie',folio text PATH '@Folio' NOT NULL,
    emisor text PATH 'c:Emisor/@Rfc' NOT NULL, receptor text PATH 'c:Receptor[@UsoCFDI="CP01"]/@Rfc' NOT NULL,
    uuid uuid PATH 'c:Complemento/t:TimbreFiscalDigital[@Version="1.1" and @SelloSAT!="" and @SelloCFD=../../@Sello]/@UUID' NOT NULL,
    timbre timestamp PATH 'c:Complemento/t:TimbreFiscalDigital/@FechaTimbrado' NOT NULL,
    pagos int PATH 'count(c:Complemento/pago:Pagos/pago:Pago)',
    total numeric PATH 'c:Complemento/pago:Pagos[@Version="2.0"]/pago:Totales/@MontoTotalPagos' NOT NULL,
    fecha timestamp PATH 'c:Complemento/pago:Pagos/pago:Pago[@MonedaP="MXN" and @FormaDePagoP="03"]/@FechaPago' NOT NULL,
    importe numeric PATH 'c:Complemento/pago:Pagos/pago:Pago/@Monto' NOT NULL,
    tc numeric PATH 'c:Complemento/pago:Pagos/pago:Pago/@TipoCambioP' DEFAULT 1,
    documentos int PATH 'count(c:Complemento/pago:Pagos/pago:Pago/pago:DoctoRelacionado)'
 ) AS pago;
 cantidad:=jsonb_array_length(comprobantes);
 IF p.uuid IS DISTINCT FROM (datos->>'rep')::uuid OR p.emisor IS DISTINCT FROM r.resumen->>'emisor'
    OR p.receptor IS DISTINCT FROM r.resumen->>'receptor' OR p.fecha::date<>r.fecha
    OR p.timbre::date NOT BETWEEN r.fecha AND public.fecha_negocio_mx() OR p.pagos<>1
    OR p.total<>r.importe OR p.importe<>r.importe OR p.tc<>1 OR p.documentos<>cantidad
    OR p.serie IS DISTINCT FROM 'P' OR (p.serie||p.folio) IS DISTINCT FROM datos->>'folio'
    OR p.uuid='00000000-0000-0000-0000-000000000000'
    OR EXISTS(
      (SELECT f.uuid,f.aplicado,f.base,f.iva
       FROM jsonb_to_recordset(comprobantes) f(uuid uuid,aplicado numeric,base numeric,iva numeric))
      EXCEPT ALL
      (SELECT d.uuid,d.pagado,d.base,d.iva FROM XMLTABLE(
       XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c,'http://www.sat.gob.mx/Pagos20' AS p),
       '/c:Comprobante/c:Complemento/p:Pagos/p:Pago/p:DoctoRelacionado[@MonedaDR="MXN" and @ObjetoImpDR="02"]'
       PASSING x COLUMNS
        uuid uuid PATH '@IdDocumento' NOT NULL, parcialidad int PATH '@NumParcialidad' NOT NULL,
        anterior numeric PATH '@ImpSaldoAnt' NOT NULL, pagado numeric PATH '@ImpPagado' NOT NULL,
        saldo numeric PATH '@ImpSaldoInsoluto' NOT NULL, equivalencia numeric PATH '@EquivalenciaDR' DEFAULT 1,
        base numeric PATH 'p:ImpuestosDR/p:TrasladosDR/p:TrasladoDR[@ImpuestoDR="002" and @TipoFactorDR="Tasa" and @TasaOCuotaDR=0.16]/@BaseDR' NOT NULL,
        iva numeric PATH 'p:ImpuestosDR/p:TrasladosDR/p:TrasladoDR/@ImporteDR' NOT NULL
      ) AS d WHERE d.parcialidad=1 AND d.saldo=0 AND d.anterior=d.pagado AND d.equivalencia=1))
 THEN RAISE EXCEPTION 'REP_AGRUPADO_TIMBRE'; END IF;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'REP_AGRUPADO_TIMBRE';
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_timbre(public.rep_agrupados,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo este servidor puede reservar. El bloqueo de cuenta y de movimiento
-- sigue el orden de Tesorería. El bloqueo por empresa se comparte con los
-- escritores ordinarios de CFDI, incluso si no había ninguna fila que trabar.
CREATE FUNCTION public.rep_agrupado(p_org uuid,p_actor uuid,p_acceso uuid,p_movimiento uuid,p_paso text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE
 emisor text; c public.cuentas_bancarias; m public.bbva_movimientos; r public.rep_agrupados;
 version_actual text; huella text; resumen jsonb:=p_datos->'resumen'; xmls jsonb:=p_datos->'xmls';
 revision_ text:=p_datos->>'revision'; proveedor_ text:=p_datos->>'proveedor'; docs jsonb;
 nuevo boolean:=false; accion text; verificado_ timestamptz;
BEGIN
 IF p_paso IS NULL OR p_paso NOT IN ('contexto','validar','reservar','registrar','finalizar')
    OR (p_paso<>'contexto' AND jsonb_typeof(p_datos) IS DISTINCT FROM 'object')
 THEN RAISE EXCEPTION 'REP_AGRUPADO_DATOS'; END IF;
 emisor:=public._rep_agrupado_acceso(p_org,p_actor,p_acceso);
 SELECT b.* INTO c FROM public.cuentas_bancarias b JOIN public.bbva_movimientos x
   ON x.cuenta_bancaria_id=b.id AND x.organization_id=b.organization_id
   WHERE b.organization_id=p_org AND x.id=p_movimiento AND b.moneda='MXN'
    AND b.activa AND b.deleted_at IS NULL AND x.fecha>=b.fecha_saldo_inicial FOR UPDATE OF b;
 IF NOT FOUND THEN RAISE EXCEPTION 'REP_AGRUPADO_MOVIMIENTO'; END IF;
 SELECT * INTO m FROM public.bbva_movimientos x WHERE x.id=p_movimiento AND x.organization_id=p_org
   AND x.cuenta_bancaria_id=c.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REP_AGRUPADO_MOVIMIENTO'; END IF;
 SELECT * INTO r FROM public.rep_agrupados x WHERE x.movimiento=m.id AND x.organization_id=p_org FOR UPDATE;
 IF r.movimiento IS NOT NULL AND (r.actor<>p_actor OR (p_paso='reservar' AND r.acceso IS DISTINCT FROM p_acceso))
 THEN RAISE EXCEPTION 'REP_AGRUPADO_ACCESO' USING ERRCODE='42501'; END IF;
 version_actual:=encode(sha256(convert_to(jsonb_build_array(m,c.moneda,c.numero_cuenta,c.banco,c.clabe,
   c.fecha_saldo_inicial,emisor)::text,'UTF8')),'hex');
 IF r.movimiento IS NULL THEN
   PERFORM public._rep_agrupado_abono(m,c);
 ELSIF r.version<>version_actual THEN RAISE EXCEPTION 'REP_AGRUPADO_CAMBIO';
 END IF;
 IF p_paso<>'contexto' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('rep-agrupado:'||p_org,0));
 END IF;
 IF p_paso IN ('validar','reservar') THEN
   IF version_actual IS DISTINCT FROM p_datos->>'version'
     OR (p_paso='reservar' AND coalesce(revision_,'') !~ '^[0-9a-f]{64}$')
   THEN RAISE EXCEPTION 'REP_AGRUPADO_REVISION'; END IF;
   huella:=encode(sha256(convert_to(xmls::text,'UTF8')),'hex');
   IF r.movimiento IS NOT NULL THEN
     IF r.resumen IS DISTINCT FROM resumen OR r.huella_xml IS DISTINCT FROM huella
       OR (p_paso='reservar' AND r.revision IS DISTINCT FROM revision_)
     THEN RAISE EXCEPTION 'REP_AGRUPADO_REVISION'; END IF;
   ELSE
     docs:=public._rep_agrupado_originales(m,emisor,resumen,xmls);
     IF p_paso='reservar' THEN
       PERFORM public._rep_agrupado_acceso(p_org,p_actor,p_acceso);
       INSERT INTO public.rep_agrupados(organization_id,movimiento,cuenta,cliente,actor,acceso,
         fecha,importe,version,revision,resumen,huella_xml)
       VALUES(p_org,m.id,c.id,(resumen->>'cliente')::uuid,p_actor,p_acceso,m.fecha,m.abono,
         version_actual,revision_,resumen,huella) RETURNING * INTO r;
       INSERT INTO public.rep_agrupado_documentos(organization_id,movimiento,uuid_cfdi,tipo,folio,
         factura_id,relacionado,contenido,importe,credito)
       SELECT p_org,m.id,d.uuid,d.tipo,d.folio,d.factura_id,d.relacionado,xmls->>d.indice,d.total,coalesce(f.credito,0)
       FROM jsonb_to_recordset(docs) d(uuid uuid,tipo text,folio text,factura_id uuid,relacionado uuid,indice int,total numeric)
       LEFT JOIN jsonb_to_recordset(resumen->'facturas') f(uuid uuid,credito numeric) ON f.uuid=d.uuid;
       nuevo:=true;
       accion:='reservar';
     END IF;
   END IF;
 ELSIF p_paso IN ('registrar','finalizar') THEN
   IF r.movimiento IS NULL OR revision_ IS DISTINCT FROM r.revision
     OR coalesce(proveedor_,'') !~ '^[a-zA-Z0-9_-]{1,128}$'
     OR (r.proveedor IS NOT NULL AND r.proveedor<>proveedor_)
   THEN RAISE EXCEPTION 'REP_AGRUPADO_REVISION'; END IF;
   IF r.proveedor IS NULL THEN
     IF public._rep_agrupado_previo(p_org,'{}',proveedor_)
     THEN RAISE EXCEPTION 'REP_AGRUPADO_DUPLICADO'; END IF;
     UPDATE public.rep_agrupados SET proveedor=proveedor_ WHERE movimiento=m.id RETURNING * INTO r;
     accion:='registrar';
   END IF;
   IF p_paso='finalizar' THEN
     IF r.rep IS NOT NULL THEN
       IF r.rep IS DISTINCT FROM (p_datos->>'rep')::uuid OR r.folio IS DISTINCT FROM p_datos->>'folio'
         OR NOT EXISTS(SELECT FROM public.rep_agrupado_documentos d WHERE d.movimiento=m.id
           AND d.uuid_cfdi=r.rep AND d.tipo='P' AND d.contenido=p_datos->>'xml')
       THEN RAISE EXCEPTION 'REP_AGRUPADO_REVISION'; END IF;
     ELSE
       verificado_:=(p_datos->>'verificado')::timestamptz;
       IF verificado_ IS NULL OR verificado_ NOT BETWEEN r.creado-interval '5 minutes' AND clock_timestamp()+interval '5 minutes'
         OR coalesce(length(p_datos->>'folio'),0) NOT BETWEEN 1 AND 80
       THEN RAISE EXCEPTION 'REP_AGRUPADO_TIMBRE'; END IF;
       PERFORM public._rep_agrupado_timbre(r,p_datos);
       IF public._rep_agrupado_previo(p_org,ARRAY[(p_datos->>'rep')::uuid],proveedor_)
       THEN RAISE EXCEPTION 'REP_AGRUPADO_DUPLICADO'; END IF;
       INSERT INTO public.rep_agrupado_documentos(organization_id,movimiento,uuid_cfdi,tipo,folio,contenido,importe)
       VALUES(p_org,m.id,(p_datos->>'rep')::uuid,'P',p_datos->>'folio',p_datos->>'xml',m.abono);
       UPDATE public.rep_agrupado_documentos SET aplicado=importe-credito WHERE movimiento=m.id AND tipo='I';
       UPDATE public.rep_agrupados SET rep=(p_datos->>'rep')::uuid,folio=p_datos->>'folio',verificado=verificado_
       WHERE movimiento=m.id RETURNING * INTO r;
       accion:='finalizar';
     END IF;
   END IF;
 END IF;
 IF accion IS NOT NULL THEN
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
   VALUES(p_org,p_actor,'rep_agrupado_'||accion,'cobranza',m.id,'REP agrupado de cartera anterior',
     jsonb_build_object('revision',r.revision,'cuenta',c.id,'cliente',r.cliente,'importe',m.abono,
       'acceso',p_acceso,'canal',CASE WHEN p_acceso IS NULL THEN 'web' ELSE 'mcp' END,
       'rep',r.rep,'folio',r.folio,'verificado',r.verificado));
 END IF;
 RETURN jsonb_strip_nulls(jsonb_build_object('movimiento',m.id,'cuenta',c.id,'fecha',m.fecha,
   'importe',m.abono,'emisor',emisor,'version',version_actual,'nuevo',nuevo,
   'estado',CASE WHEN r.rep IS NOT NULL THEN 'aplicado' WHEN r.proveedor IS NOT NULL THEN 'emitido'
     WHEN r.movimiento IS NOT NULL THEN 'reservado' ELSE 'disponible' END,
   'revision',r.revision,'resumen',r.resumen,'proveedor',r.proveedor,'rep',r.rep,'folio',r.folio,'verificado',r.verificado));
END $$;
REVOKE ALL ON FUNCTION public.rep_agrupado(uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rep_agrupado(uuid,uuid,uuid,uuid,text,jsonb) TO service_role;
--> statement-breakpoint
-- Los flujos existentes siguen escribiendo sus propias filas. Rechazar
-- únicamente una colisión real de UUID, folio sin serie o ficha archivada.
CREATE FUNCTION public._rep_agrupado_proteger_cfdi() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE fiscal text[]; proveedores text[]; numero text; factura uuid;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('rep-agrupado:'||NEW.organization_id,0));
 CASE TG_TABLE_NAME
   WHEN 'facturas' THEN
     factura:=NEW.id;
     IF coalesce(NEW.serie,'')='' THEN numero:=NEW.numero; END IF;
     fiscal:=ARRAY[lower(trim(NEW.uuid_fiscal))];
   WHEN 'factura_notas_credito' THEN
     factura:=NEW.factura_id;
     fiscal:=ARRAY[lower(trim(NEW.uuid_fiscal))];
   WHEN 'pagos_factura' THEN
     factura:=NEW.factura_id;
     fiscal:=ARRAY[lower(trim(NEW.uuid_rep)),lower(trim(NEW.rep_cancelado_uuid))];
     proveedores:=ARRAY[NEW.facturapi_rep_id,NEW.rep_cancelado_facturapi_id,NEW.facturapi_rep_pendiente_id];
   WHEN 'sustituciones_rep' THEN
     fiscal:=ARRAY[NEW.original::text,NEW.sustituto::text];
     proveedores:=ARRAY[NEW.proveedor_original,NEW.proveedor_nuevo];
   WHEN 'ag19_facturas' THEN
     factura:=NEW.factura_id;
     numero:=NEW.folio;
     fiscal:=ARRAY[NEW.uuid_cfdi::text];
   WHEN 'cxc_cfdi_externo' THEN
     factura:=NEW.factura_id;
     fiscal:=ARRAY[NEW.uuid_cfdi::text,lower(NEW.resumen#>>'{aplicacion,documento}')];
     IF NEW.tipo IN ('P','E') THEN
       fiscal:=fiscal||ARRAY(SELECT t[1] FROM regexp_matches(lower(NEW.contenido),
        '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}','g') t);
     END IF;
   WHEN 'intentos_timbrado_isr','intentos_rep_isr' THEN
     factura:=NEW.factura_id;
     fiscal:=ARRAY[lower(trim(NEW.uuid_fiscal))];
     proveedores:=ARRAY[NEW.facturapi_id];
   WHEN 'intentos_nota_credito_isr' THEN
     fiscal:=ARRAY[lower(trim(NEW.uuid_fiscal))];
 END CASE;
 IF EXISTS(SELECT FROM public.rep_agrupado_documentos d WHERE d.organization_id=NEW.organization_id
     AND (d.factura_id=factura OR d.uuid_cfdi::text=ANY(fiscal) OR (d.tipo='I' AND d.folio=numero)))
   OR EXISTS(SELECT FROM public.rep_agrupados r WHERE r.organization_id=NEW.organization_id AND r.proveedor=ANY(proveedores))
 THEN RAISE EXCEPTION 'REP_AGRUPADO_DUPLICADO' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_proteger_cfdi() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER rep_agrupado_factura AFTER INSERT OR UPDATE ON public.facturas
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_nota AFTER INSERT OR UPDATE ON public.factura_notas_credito
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_cobro AFTER INSERT OR UPDATE ON public.pagos_factura
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_sustitucion AFTER INSERT OR UPDATE ON public.sustituciones_rep
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_ag19 AFTER INSERT OR UPDATE ON public.ag19_facturas
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_externo AFTER INSERT OR UPDATE ON public.cxc_cfdi_externo
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_intento_factura AFTER INSERT OR UPDATE ON public.intentos_timbrado_isr
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_intento_nota AFTER INSERT OR UPDATE ON public.intentos_nota_credito_isr
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
CREATE TRIGGER rep_agrupado_intento_cobro AFTER INSERT OR UPDATE ON public.intentos_rep_isr
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_cfdi();
--> statement-breakpoint
-- El abono no pasa a Conciliado por timbrar. Se mantiene disponible para
-- el cotejo posterior con la línea íntegra del extracto bancario verificado.
CREATE FUNCTION public._rep_agrupado_proteger_banco() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.rep_agrupados;
BEGIN
 -- Mientras falta recuperar el timbre no permitir que una edición invalide
 -- la identidad fiscal ni la cuenta que autorizó la persona.
 IF TG_TABLE_NAME='clientes' THEN
   IF (OLD.organization_id,OLD.rfc,OLD.deleted_at) IS DISTINCT FROM (NEW.organization_id,NEW.rfc,NEW.deleted_at)
     AND EXISTS(SELECT FROM public.rep_agrupados a WHERE a.cliente=OLD.id AND a.rep IS NULL)
   THEN RAISE EXCEPTION 'REP_AGRUPADO_CLIENTE' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='cuentas_bancarias' THEN
   IF (OLD.organization_id,OLD.numero_cuenta,OLD.banco,OLD.clabe,OLD.moneda,OLD.fecha_saldo_inicial,OLD.activa,OLD.deleted_at)
     IS DISTINCT FROM
     (NEW.organization_id,NEW.numero_cuenta,NEW.banco,NEW.clabe,NEW.moneda,NEW.fecha_saldo_inicial,NEW.activa,NEW.deleted_at)
     AND EXISTS(SELECT FROM public.rep_agrupados a WHERE a.cuenta=OLD.id AND a.rep IS NULL)
   THEN RAISE EXCEPTION 'REP_AGRUPADO_MOVIMIENTO' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='bbva_movimientos' THEN
   IF EXISTS(SELECT FROM public.rep_agrupados a WHERE a.movimiento=OLD.id)
    AND (TG_OP='DELETE' OR OLD IS DISTINCT FROM NEW)
   THEN RAISE EXCEPTION 'REP_AGRUPADO_MOVIMIENTO' USING ERRCODE='23514'; END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
   RETURN NEW;
 END IF;
 -- Orden idéntico al de la reserva para que ninguna aplicación concurrente
 -- pueda aparecer entre la comprobación del abono y el alta del expediente.
 PERFORM FROM public.bbva_movimientos b WHERE b.id=NEW.movimiento_id FOR UPDATE;
 SELECT * INTO r FROM public.rep_agrupados a WHERE a.movimiento=NEW.movimiento_id;
 IF NOT FOUND OR NEW.reverso IS NOT NULL THEN RETURN NEW; END IF;
 IF r.rep IS NULL OR NEW.importe<>r.importe
   OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=r.movimiento
      AND a.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones t WHERE t.reverso=a.id))
   OR NOT EXISTS(SELECT FROM public.banco_evidencias e
     JOIN public.banco_estados d ON d.organization_id=e.organization_id AND d.cuenta_id=e.cuenta_id
       AND d.digest=e.origen AND d.moneda=e.moneda AND d.motivo_retiro IS NULL
     JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
     LEFT JOIN LATERAL (SELECT * FROM public.banco_revision rev WHERE rev.evidencia_id=e.id ORDER BY id DESC LIMIT 1) u ON true
     WHERE e.id=NEW.evidencia_id AND e.organization_id=r.organization_id AND e.cuenta_id=r.cuenta
       AND d.rfc=r.resumen->>'emisor' AND u.contraparte IS NULL AND NOT coalesce(u.historica OR u.aclaracion,false)
       AND coalesce(u.naturaleza,'Por identificar') IN ('Cobro','Por identificar')
       AND e.moneda='MXN' AND e.importe=r.importe AND e.fecha=r.fecha AND e.fecha BETWEEN d.desde AND d.hasta
       AND EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') l(id uuid,date date,amount numeric)
         WHERE l.id=e.id AND l.date=e.fecha AND l.amount=e.importe) FOR SHARE OF e,d,v)
 THEN RAISE EXCEPTION 'REP_AGRUPADO_EXTRACTO' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_proteger_banco() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER rep_agrupado_cliente BEFORE UPDATE OF organization_id,rfc,deleted_at ON public.clientes
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_banco();
CREATE TRIGGER rep_agrupado_cuenta BEFORE UPDATE OF organization_id,numero_cuenta,banco,clabe,moneda,fecha_saldo_inicial,activa,deleted_at ON public.cuentas_bancarias
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_banco();
CREATE TRIGGER rep_agrupado_banco BEFORE UPDATE OR DELETE ON public.bbva_movimientos
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_banco();
CREATE TRIGGER rep_agrupado_conciliacion BEFORE INSERT ON public.banco_aplicaciones
 FOR EACH ROW EXECUTE FUNCTION public._rep_agrupado_proteger_banco();
