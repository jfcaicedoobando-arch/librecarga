-- El XML se recibe por el canal privado de Contabilidad. No hay claves ni escrituras en la Bóveda.
CREATE TABLE public.cxc_cfdi_externo (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES public.organizations,
 factura_id uuid NOT NULL REFERENCES public.facturas, pago_id uuid REFERENCES public.pagos_factura,
 uuid_cfdi uuid NOT NULL, tipo text NOT NULL CHECK(tipo IN ('I','P','E')),
 contenido text NOT NULL, huella text NOT NULL, resumen jsonb NOT NULL,
 fuente text NOT NULL, autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id), UNIQUE(organization_id,factura_id,uuid_cfdi)
);
CREATE UNIQUE INDEX cxc_externo_ingreso ON public.cxc_cfdi_externo(organization_id,factura_id) WHERE tipo='I';
CREATE UNIQUE INDEX cxc_externo_unico ON public.cxc_cfdi_externo(organization_id,uuid_cfdi) WHERE tipo IN ('I','E');
CREATE UNIQUE INDEX cxc_externo_pago ON public.cxc_cfdi_externo(organization_id,pago_id) WHERE tipo='P';
ALTER TABLE public.cxc_cfdi_externo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cxc_cfdi_externo FORCE ROW LEVEL SECURITY;
CREATE POLICY cxc_cfdi_externo_scope ON public.cxc_cfdi_externo AS RESTRICTIVE TO authenticated USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON public.cxc_cfdi_externo FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TABLE public.cxc_cotejo_externo (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES public.organizations,
 documento uuid NOT NULL, FOREIGN KEY(organization_id,documento) REFERENCES public.cxc_cfdi_externo(organization_id,id),
 revision text NOT NULL, desde date NOT NULL, corte date NOT NULL CHECK(corte>=desde),
 completo boolean NOT NULL CHECK(completo), pendientes boolean NOT NULL,
 soporte text NOT NULL, autor uuid NOT NULL,
 creado timestamptz NOT NULL DEFAULT clock_timestamp(), nota uuid UNIQUE REFERENCES public.factura_notas_credito,
 UNIQUE(documento,revision)
);
ALTER TABLE public.cxc_cotejo_externo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cxc_cotejo_externo FORCE ROW LEVEL SECURITY;
CREATE POLICY cxc_cotejo_externo_scope ON public.cxc_cotejo_externo AS RESTRICTIVE TO authenticated USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON public.cxc_cotejo_externo FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El corte se limita a la serie histórica sin prefijo del piloto. Las demás empresas no heredan esta regla.
CREATE FUNCTION public._ag09_emisor(f public.facturas,organizacion uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT l.rfc FROM public.lp_connections l
 JOIN public.organizations o ON o.id=l.org AND o.activo AND lower(btrim(o.nombre))='elogistix'
 JOIN public.configuracion c ON c.organization_id=l.org AND c.categoria='empresa' AND c.clave='rfc'
   AND upper(btrim(c.valor #>> '{}'))=l.rfc
 WHERE l.org=organizacion AND l.org=f.organization_id AND l.conciliacion_2027 AND coalesce(f.serie,'')=''
   AND f.numero ~ '^[1-9][0-9]{0,2}$' AND CASE WHEN f.numero ~ '^[1-9][0-9]{0,2}$' THEN f.numero::int<950 ELSE false END
   AND coalesce(f.uuid_fiscal,'')='' AND f.facturapi_id IS NULL AND f.facturapi_pendiente_id IS NULL
   AND f.deleted_at IS NULL AND f.sustituida_por IS NULL AND f.sustituye_a IS NULL
   AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
$$;
REVOKE ALL ON FUNCTION public._ag09_emisor(public.facturas,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag09_factura_cotejada(p_factura uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS (
   SELECT FROM public.facturas f WHERE f.id=p_factura AND f.deleted_at IS NULL AND
   ((nullif(trim(f.uuid_fiscal),'') IS NOT NULL AND f.metodo_pago='PPD') OR
     (EXISTS (SELECT FROM public.cxc_cfdi_externo d JOIN LATERAL
        (SELECT * FROM public.cxc_cotejo_externo ce WHERE ce.documento=d.id ORDER BY ce.creado DESC LIMIT 1) r ON true
       JOIN public.clientes c ON c.id=f.cliente_id AND c.organization_id=f.organization_id AND c.deleted_at IS NULL
       WHERE d.factura_id=f.id AND d.organization_id=f.organization_id AND d.tipo='I'
         AND d.resumen->>'metodo'='PPD' AND d.resumen->>'folio'=f.numero AND d.resumen->>'moneda'=f.moneda::text
         AND (d.resumen->>'total')::numeric=f.total AND (d.resumen->>'fecha')::date=f.fecha_emision
         AND d.resumen->>'emisor'=public._ag09_emisor(f,f.organization_id) AND d.resumen->>'receptor'=upper(trim(c.rfc))
         AND coalesce(nullif(upper(trim(f.rfc_cliente)),''),upper(trim(c.rfc)))=d.resumen->>'receptor'
         AND (f.moneda<>'USD' OR (d.resumen->>'tc')::numeric>1)
         AND r.desde=f.fecha_emision AND NOT r.pendientes AND r.completo AND r.corte=public.fecha_negocio_mx())
      AND NOT EXISTS (SELECT FROM public.cxc_cfdi_externo d WHERE d.factura_id=f.id AND d.tipo<>'I')))
 )
$$;
REVOKE ALL ON FUNCTION public._ag09_factura_cotejada(uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo XML CFDI 4.0 con timbre 1.1. Los datos proceden del original, nunca de un resumen del cliente.
CREATE FUNCTION public._ag09_xml(f public.facturas, original uuid, contenido text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE x xml; h record; rfc text; conceptos jsonb; p record; vinculados xml[];
BEGIN
 IF coalesce(octet_length(contenido),0) NOT BETWEEN 100 AND 1048576 OR contenido ~* '<!(DOCTYPE|ENTITY)'
   THEN RAISE EXCEPTION 'CXCE_XML'; END IF;
 x:=xmlparse(document ltrim(contenido,chr(65279)));
 SELECT * INTO STRICT h FROM XMLTABLE(
   XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c,'http://www.sat.gob.mx/TimbreFiscalDigital' AS t),
   '/c:Comprobante[@Version="4.0"]' PASSING x COLUMNS
   tipo text PATH '@TipoDeComprobante' NOT NULL, folio text PATH '@Folio', serie text PATH '@Serie',
   fecha timestamp PATH '@Fecha' NOT NULL, total numeric PATH '@Total' NOT NULL,
   moneda text PATH '@Moneda' NOT NULL, tc numeric PATH '@TipoCambio', metodo text PATH '@MetodoPago',
   forma text PATH '@FormaPago', emisor text PATH 'c:Emisor/@Rfc' NOT NULL,
   receptor text PATH 'c:Receptor/@Rfc' NOT NULL, uso text PATH 'c:Receptor/@UsoCFDI' NOT NULL,
   uuid uuid PATH 'c:Complemento/t:TimbreFiscalDigital[@Version="1.1" and @SelloSAT!="" and @SelloCFD=../../@Sello]/@UUID' NOT NULL,
   timbre timestamp PATH 'c:Complemento/t:TimbreFiscalDigital/@FechaTimbrado' NOT NULL
 ) AS datos;
 SELECT upper(trim(c.rfc)) INTO rfc FROM public.clientes c
 WHERE c.id=f.cliente_id AND c.organization_id=f.organization_id AND c.deleted_at IS NULL;
 IF nullif(rfc,'') IS NULL OR h.emisor IS DISTINCT FROM public._ag09_emisor(f,f.organization_id) OR h.receptor<>rfc
   OR coalesce(nullif(upper(trim(f.rfc_cliente)),''),rfc)<>rfc OR h.fecha::date>public.fecha_negocio_mx()
   OR h.timbre::date>public.fecha_negocio_mx() OR h.fecha::date<f.fecha_emision
   OR h.tipo NOT IN ('I','P','E') OR h.total::text IN ('NaN','Infinity','-Infinity')
   OR (h.tipo<>'P' AND (h.moneda<>f.moneda::text OR h.total<=0 OR round(h.total,2)<>h.total))
   OR (h.tipo<>'I' AND (original IS NULL OR h.uuid=original)) THEN RAISE EXCEPTION 'CXCE_IDENTIDAD'; END IF;
 IF h.tipo='I' AND (coalesce(h.serie,'')<>'' OR h.folio IS DISTINCT FROM f.numero OR h.fecha::date<>f.fecha_emision
     OR h.total<>f.total OR (h.moneda='USD' AND (coalesce(h.tc,0)<=1 OR h.tc::text IN ('NaN','Infinity'))) OR coalesce(h.metodo,'') NOT IN ('PPD','PUE') OR (original IS NOT NULL AND original<>h.uuid)
     OR EXISTS (SELECT FROM public.facturas z WHERE z.organization_id=f.organization_id AND z.id<>f.id AND z.deleted_at IS NULL
       AND (upper(z.uuid_fiscal)=upper(h.uuid::text) OR (z.numero=f.numero AND coalesce(z.serie,'')='')))
     OR cardinality(xpath('/*/*[local-name()="CfdiRelacionados" and @TipoRelacion="04"]',x))>0)
   THEN RAISE EXCEPTION 'CXCE_ORIGINAL'; END IF;
 IF h.tipo='P' THEN
   SELECT * INTO STRICT p FROM XMLTABLE(
     XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c,'http://www.sat.gob.mx/Pagos20' AS p),
     '/c:Comprobante/c:Complemento/p:Pagos/p:Pago/p:DoctoRelacionado' PASSING x COLUMNS
      documento uuid PATH '@IdDocumento' NOT NULL, importe numeric PATH '@ImpPagado' NOT NULL,
      moneda text PATH '@MonedaDR' NOT NULL, fecha timestamp PATH '../@FechaPago' NOT NULL,
      parcialidad int PATH '@NumParcialidad' NOT NULL, anterior numeric PATH '@ImpSaldoAnt' NOT NULL,
      insoluto numeric PATH '@ImpSaldoInsoluto' NOT NULL
   ) AS rel WHERE rel.documento=original;
   IF h.total<>0 OR h.moneda<>'XXX' OR h.uso<>'CP01' OR p.moneda<>f.moneda::text OR p.parcialidad<1
     OR p.importe<=0 OR p.anterior>f.total OR p.insoluto<0 OR p.importe<>round(p.importe,2)
     OR p.importe::text IN ('NaN','Infinity') OR p.anterior::text IN ('NaN','Infinity')
     OR p.anterior-p.importe<>p.insoluto OR p.fecha::date NOT BETWEEN f.fecha_emision AND public.fecha_negocio_mx()
     THEN RAISE EXCEPTION 'CXCE_REP'; END IF;
   RETURN to_jsonb(h)||jsonb_build_object('aplicacion',to_jsonb(p));
 END IF;
 IF h.tipo='E' THEN
  vinculados:=xpath('/c:Comprobante/c:CfdiRelacionados[@TipoRelacion="01"]/c:CfdiRelacionado/@UUID',x,
    ARRAY[ARRAY['c','http://www.sat.gob.mx/cfd/4']]);
  IF cardinality(vinculados)<>1 OR (vinculados[1]::text)::uuid<>original
    OR cardinality(xpath('/*/*[local-name()="CfdiRelacionados"]/*',x))<>1
    OR h.total>f.total OR h.uso<>'G02' OR h.metodo IS DISTINCT FROM 'PUE'
    OR (h.moneda<>'MXN' AND (coalesce(h.tc,0)<=1 OR h.tc::text IN ('NaN','Infinity')))
    THEN RAISE EXCEPTION 'CXCE_NC'; END IF;
 END IF;
 SELECT jsonb_agg(to_jsonb(a)) INTO conceptos FROM XMLTABLE(
   XMLNAMESPACES('http://www.sat.gob.mx/cfd/4' AS c),'/c:Comprobante/c:Conceptos/c:Concepto'
   PASSING x COLUMNS linea FOR ORDINALITY, descripcion text PATH '@Descripcion' NOT NULL,
    importe numeric PATH '@Importe' NOT NULL, objeto text PATH '@ObjetoImp' NOT NULL,
    descuento numeric PATH '@Descuento' DEFAULT 0,
    retenciones int PATH 'count(c:Impuestos/c:Retenciones/c:Retencion)',
    traslados int PATH 'count(c:Impuestos/c:Traslados/c:Traslado)',
    tasa numeric PATH 'c:Impuestos/c:Traslados/c:Traslado/@TasaOCuota',
    factor text PATH 'c:Impuestos/c:Traslados/c:Traslado/@TipoFactor',
    impuesto text PATH 'c:Impuestos/c:Traslados/c:Traslado/@Impuesto',
    iva numeric PATH 'c:Impuestos/c:Traslados/c:Traslado/@Importe'
 ) AS a;
 IF conceptos IS NULL THEN RAISE EXCEPTION 'CXCE_CONCEPTOS'; END IF;
 RETURN to_jsonb(h)||jsonb_build_object('conceptos',conceptos);
EXCEPTION WHEN OTHERS THEN
 IF SQLERRM LIKE 'CXCE_%' THEN RAISE; END IF;
 RAISE EXCEPTION 'CXCE_XML';
END $$;
REVOKE ALL ON FUNCTION public._ag09_xml(public.facturas,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Aplicar un egreso ya emitido es una operación explícita. Se conservan todos los
-- triggers de periodo, saldo, moneda, linaje y comisiones del circuito de NC.
CREATE FUNCTION public._ag09_aplicar_nc(f public.facturas, ingreso public.cxc_cfdi_externo,
 d public.cxc_cfdi_externo, linea int, soporte text) RETURNS uuid
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 n uuid; a jsonb:=ingreso.resumen->'conceptos'->(linea-1); b jsonb:=d.resumen->'conceptos'->0;
 importe numeric:=(d.resumen->>'total')::numeric; base numeric; tipo text; tasa numeric;
BEGIN
 IF d.tipo<>'E' OR ingreso.tipo<>'I' OR ingreso.factura_id<>f.id OR d.factura_id<>f.id OR
    public.saldo_factura_bruto(f.id)<importe OR importe<=0 OR f.evaluacion_fiscal IS NOT NULL
    OR EXISTS (SELECT FROM public.factura_notas_credito nc WHERE nc.organization_id=f.organization_id
      AND ((nc.factura_id=f.id AND nc.deleted_at IS NULL AND nc.estado<>'Cancelada') OR upper(nc.uuid_fiscal)=upper(d.uuid_cfdi::text)))
    OR EXISTS (SELECT FROM public.cxc_cfdi_externo e WHERE e.factura_id=f.id AND e.tipo='E' AND e.id<>d.id)
    OR NOT EXISTS (SELECT FROM (SELECT ce.* FROM public.cxc_cotejo_externo ce WHERE ce.documento=ingreso.id
          ORDER BY ce.creado DESC LIMIT 1) c WHERE NOT c.pendientes AND c.desde=f.fecha_emision AND c.corte=public.fecha_negocio_mx())
    OR NOT EXISTS (SELECT FROM public.cxc_cotejo_externo ce WHERE ce.documento=d.id AND ce.corte=public.fecha_negocio_mx())
    OR (ingreso.resumen->>'total')::numeric<>f.total OR ingreso.resumen->>'moneda'<>f.moneda::text
    OR ingreso.resumen->>'folio'<>f.numero OR (ingreso.resumen->>'fecha')::date<>f.fecha_emision
    OR NOT EXISTS (SELECT FROM public.clientes c WHERE c.id=f.cliente_id AND c.organization_id=f.organization_id
         AND c.deleted_at IS NULL AND upper(trim(c.rfc))=d.resumen->>'receptor' AND d.resumen->>'receptor'=ingreso.resumen->>'receptor'
         AND coalesce(nullif(upper(trim(f.rfc_cliente)),''),upper(trim(c.rfc)))=d.resumen->>'receptor')
    OR d.resumen->>'emisor' IS DISTINCT FROM public._ag09_emisor(f,f.organization_id) OR d.resumen->>'emisor'<>ingreso.resumen->>'emisor'
 THEN RAISE EXCEPTION 'CXCE_SALDO'; END IF;
 IF a IS NULL OR linea<1 OR jsonb_array_length(d.resumen->'conceptos')<>1 OR b->>'objeto'<>a->>'objeto'
    OR (b->>'descuento')::numeric<>0 OR (b->>'importe')::numeric>(a->>'importe')::numeric-(a->>'descuento')::numeric
    OR (b->>'retenciones')::numeric<>0 OR (a->>'retenciones')::numeric<>0
 THEN RAISE EXCEPTION 'CXCE_CONCEPTO'; END IF;
 base:=(b->>'importe')::numeric;
 IF b->>'objeto'='01' AND (b->>'traslados')::int=0 AND (a->>'traslados')::int=0 THEN
   tipo:='no_objeto'; tasa:=0;
 ELSIF b->>'objeto'='02' AND (b->>'traslados')::int=1 AND (a->>'traslados')::int=1 AND
     b->>'impuesto'='002' AND a->>'impuesto'='002' AND b->>'factor'=a->>'factor'
     AND (b->>'tasa')::numeric IS NOT DISTINCT FROM (a->>'tasa')::numeric THEN
   tasa:=coalesce((b->>'tasa')::numeric,0);
   tipo:=CASE WHEN b->>'factor'='Exento' AND tasa=0 THEN 'exento'
     WHEN b->>'factor'='Tasa' AND b->>'tasa' IS NOT NULL THEN
       CASE tasa WHEN 0.16 THEN 'gravado_16' WHEN 0.08 THEN 'gravado_8' WHEN 0 THEN 'tasa_0' END END;
 END IF;
 IF tipo IS NULL OR base<=0 OR round(base,2)<>base OR round(base*(1+tasa),2)<>importe OR
   round(coalesce((b->>'iva')::numeric,0),2)<>importe-base THEN RAISE EXCEPTION 'CXCE_CONCEPTO'; END IF;
 INSERT INTO public.factura_notas_credito(organization_id,factura_id,folio,motivo,descripcion,monto,moneda,tipo_cambio,estado,
   fecha_emision,aprobada_por,aprobada_at,created_by,uuid_fiscal,uso_cfdi,forma_pago,conceptos,timbrado_en)
 VALUES (f.organization_id,f.id,'EXT-'||coalesce(d.resumen->>'serie','')||coalesce(d.resumen->>'folio',d.uuid_cfdi::text),
    'Bonificacion',soporte,importe,f.moneda,CASE WHEN f.moneda='MXN' THEN 1 ELSE (d.resumen->>'tc')::numeric END,
    'Aplicada',(d.resumen->>'fecha')::date,auth.uid(),now(),auth.uid(),upper(d.uuid_cfdi::text),'G02',d.resumen->>'forma',
    jsonb_build_array(jsonb_build_object('descripcion',b->>'descripcion','cantidad',1,'precio_unitario',base,
    'tipo_iva',tipo,'tasa_iva',tasa,'linea_xml_original',linea)),(d.resumen->>'timbre')::timestamp AT TIME ZONE 'America/Mexico_City')
 RETURNING id INTO n;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public._ag09_aplicar_nc(public.facturas,public.cxc_cfdi_externo,public.cxc_cfdi_externo,int,text)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.ag09_fiscal(p_factura uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 org uuid:=public.org_scope(); actor uuid:=auth.uid(); f public.facturas;
 ingreso public.cxc_cfdi_externo; d public.cxc_cfdi_externo; listado jsonb;
 xml_texto text:=p_datos->>'xml'; soporte text:=trim(p_datos->>'soporte'); fuente text:=p_datos->>'fuente';
 resultado jsonb; propuesta jsonb; huella text; revision text; editable boolean; nota uuid; pago uuid; linea int; corte date:=public.fecha_negocio_mx();
BEGIN
 IF actor IS NULL OR org IS NULL OR NOT public.rls_tenant_scope_ok(org) OR p_accion IS NULL
    OR p_accion NOT IN ('leer','vista','vincular','aplicar') THEN RAISE EXCEPTION 'CXCE_ACCESO' USING ERRCODE='42501'; END IF;
 editable:=public.has_any_role_in_org_exact(actor,ARRAY['admin','admin_org','contador','super_admin']::public.app_role[],org);
 IF p_accion<>'leer' AND editable IS NOT TRUE THEN RAISE EXCEPTION 'CXCE_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion='leer' AND editable IS NOT TRUE AND NOT public.has_any_role_in_org_exact(actor,ARRAY['tesorero','auxiliar_contable','ejecutivo_cobranza']::public.app_role[],org)
   THEN RETURN NULL; END IF;
 IF p_accion IN ('vincular','aplicar') THEN
  SELECT * INTO f FROM public.facturas WHERE id=p_factura AND organization_id=org AND deleted_at IS NULL FOR UPDATE;
 ELSE
  SELECT * INTO f FROM public.facturas WHERE id=p_factura AND organization_id=org AND deleted_at IS NULL;
 END IF;
 IF f.id IS NULL OR public._ag09_emisor(f,f.organization_id) IS NULL THEN
   IF p_accion='leer' THEN RETURN NULL; END IF;
   RAISE EXCEPTION 'CXCE_ACCESO' USING ERRCODE='42501';
 END IF;
 SELECT * INTO ingreso FROM public.cxc_cfdi_externo WHERE factura_id=f.id AND organization_id=org AND tipo='I';
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'fuente',x.fuente,'pago',x.pago_id,'resumen',x.resumen,
    'desde',c.desde,'pendientes',c.pendientes,'corte',c.corte,'nota',c.nota,'creado',c.creado) ORDER BY x.creado,x.id),'[]') INTO listado
 FROM public.cxc_cfdi_externo x JOIN LATERAL (
   SELECT ce.desde,ce.pendientes,ce.corte,ce.nota,ce.creado FROM public.cxc_cotejo_externo ce WHERE ce.documento=x.id ORDER BY ce.creado DESC LIMIT 1
 ) c ON true WHERE x.organization_id=org AND x.factura_id=f.id;
 IF to_regprocedure('public._ag09_propuesta_nc(uuid)') IS NOT NULL THEN
   propuesta:=public._ag09_propuesta_nc(f.id);
 END IF;
 revision:=encode(sha256(convert_to(jsonb_build_array(propuesta,f.id,f.updated_at,f.total,f.moneda,f.numero,f.cliente_id,
   public.saldo_factura_bruto(f.id),listado,corte)::text,'UTF8')),'hex');
 IF p_accion='leer' THEN
  RETURN jsonb_build_object('documentos',listado,'propuesta',propuesta,'editable',editable,'revision',revision,'hoy',corte);
 END IF;
 IF p_accion='aplicar' THEN
  SELECT * INTO d FROM public.cxc_cfdi_externo WHERE id=(p_datos->>'id')::uuid AND organization_id=org AND factura_id=f.id AND tipo='E';
  IF d.id IS NULL OR ingreso.id IS NULL OR p_datos->>'revision' IS DISTINCT FROM revision OR
    coalesce(length(soporte),0) NOT BETWEEN 10 AND 500 OR p_datos->'autorizar' IS DISTINCT FROM 'true'::jsonb
    OR coalesce(p_datos->>'linea','') !~ '^[1-9][0-9]{0,4}$' THEN RAISE EXCEPTION 'CXCE_REVISION'; END IF;
  IF propuesta IS NOT NULL AND ((propuesta->>'diferencia')::numeric IS DISTINCT FROM (d.resumen->>'total')::numeric
    OR propuesta->>'moneda' IS DISTINCT FROM d.resumen->>'moneda') THEN RAISE EXCEPTION 'CXCE_SALDO'; END IF;
  linea:=(p_datos->>'linea')::int;
  nota:=public._ag09_aplicar_nc(f,ingreso,d,linea,soporte);
 ELSE
  resultado:=public._ag09_xml(f,ingreso.uuid_cfdi,xml_texto);
  huella:=encode(sha256(convert_to(xml_texto,'UTF8')),'hex');
  SELECT * INTO d FROM public.cxc_cfdi_externo x WHERE x.organization_id=org AND x.factura_id=f.id AND x.uuid_cfdi=(resultado->>'uuid')::uuid;
  IF d.id IS NOT NULL AND (d.huella<>huella OR d.tipo<>resultado->>'tipo' OR EXISTS (
      SELECT FROM public.cxc_cotejo_externo ce WHERE ce.documento=d.id AND ce.nota IS NOT NULL))
    THEN RAISE EXCEPTION 'CXCE_DUPLICADO'; END IF;
  IF resultado->>'tipo'='P' THEN
   SELECT pf.id INTO STRICT pago FROM public.pagos_factura pf
    WHERE pf.organization_id=org AND pf.factura_id=f.id AND pf.deleted_at IS NULL AND pf.uuid_rep IS NULL
     AND pf.estado_rep='NoAplica' AND pf.monto_aplicado_factura=(resultado#>>'{aplicacion,importe}')::numeric
     AND pf.fecha_pago=(resultado#>>'{aplicacion,fecha}')::date AND ingreso.resumen->>'metodo'='PPD'
     AND pf.facturapi_rep_id IS NULL AND pf.facturapi_rep_pendiente_id IS NULL AND pf.facturapi_rep_claim_at IS NULL
     AND pf.rep_cancelado_en IS NULL AND pf.rep_cancellation_status='none' FOR SHARE NOWAIT;
   IF (d.id IS NOT NULL AND d.pago_id IS DISTINCT FROM pago)
      OR EXISTS(SELECT FROM public.cxc_cfdi_externo otro WHERE otro.organization_id=org AND otro.factura_id=f.id
        AND otro.tipo='P' AND otro.id IS DISTINCT FROM d.id AND (otro.pago_id=pago
          OR otro.resumen#>>'{aplicacion,parcialidad}'=resultado#>>'{aplicacion,parcialidad}'))
      OR ((resultado#>>'{aplicacion,parcialidad}')::int>1 AND NOT EXISTS (
        SELECT FROM public.cxc_cfdi_externo previo WHERE previo.organization_id=org AND previo.factura_id=f.id
          AND previo.tipo='P' AND (previo.resumen#>>'{aplicacion,parcialidad}')::int=(resultado#>>'{aplicacion,parcialidad}')::int-1
          AND (previo.resumen#>>'{aplicacion,fecha}')::timestamp<=(resultado#>>'{aplicacion,fecha}')::timestamp
          AND (previo.resumen#>>'{aplicacion,insoluto}')::numeric=(resultado#>>'{aplicacion,anterior}')::numeric))
    THEN RAISE EXCEPTION 'CXCE_REP'; END IF;
  END IF;
  IF coalesce(fuente,'') NOT IN ('Bóveda de LibrePaq','SAT','ERP anterior') THEN RAISE EXCEPTION 'CXCE_FUENTE'; END IF;
  revision:=encode(sha256(convert_to(jsonb_build_array(revision,huella,pago,fuente)::text,'UTF8')),'hex');
  IF p_accion='vista' THEN
    RETURN jsonb_build_object('resumen',resultado,'revision',revision,'huella',huella,'actualizar',d.id IS NOT NULL,'hoy',corte);
  END IF;
  IF p_datos->>'revision' IS DISTINCT FROM revision OR coalesce(length(soporte),0) NOT BETWEEN 10 AND 500
      OR p_datos->'vigente' IS DISTINCT FROM 'true'::jsonb OR p_datos->'completo' IS DISTINCT FROM 'true'::jsonb
      OR jsonb_typeof(p_datos->'pendientes') IS DISTINCT FROM 'boolean'
      OR (resultado->>'tipo'<>'I' AND p_datos->>'pendientes'='true')
      OR p_datos->>'corte' IS DISTINCT FROM corte::text THEN RAISE EXCEPTION 'CXCE_REVISION'; END IF;
  IF d.id IS NULL THEN
    INSERT INTO public.cxc_cfdi_externo (organization_id,factura_id,pago_id,uuid_cfdi,tipo,contenido,huella,resumen,fuente,autor)
    VALUES (org,f.id,pago,(resultado->>'uuid')::uuid,resultado->>'tipo',xml_texto,huella,resultado,fuente,actor) RETURNING * INTO d;
  END IF;
 END IF;
 INSERT INTO public.cxc_cotejo_externo(organization_id,documento,revision,desde,corte,completo,pendientes,soporte,autor,nota)
 VALUES (org,d.id,revision,f.fecha_emision,corte,true,coalesce((p_datos->>'pendientes')::boolean,false),soporte,actor,nota);
 RETURN jsonb_build_object('documento',d.id,'nota',nota);
EXCEPTION WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN RAISE EXCEPTION 'CXCE_REP';
 WHEN UNIQUE_VIOLATION THEN RAISE EXCEPTION 'CXCE_DUPLICADO';
END $$;
REVOKE ALL ON FUNCTION public.ag09_fiscal(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag09_fiscal(uuid,text,jsonb) TO authenticated;

--> statement-breakpoint
-- Para un egreso externo sin otras NC en la MISMA moneda, el límite se compara
-- valuando ambos lados al TC documentado del egreso. El asiento conserva el TC
-- del XML. No se infiere ni se modifica el TC histórico de la factura.
DO $ajuste$
BEGIN
  IF (SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc
      WHERE oid='public.assert_nc_no_excede_saldo()'::regprocedure)
      IS DISTINCT FROM '53a60124410c5f417dd7de4d14f15bef430eb474e83b0fa503fa600a022854f5'
  THEN RAISE EXCEPTION 'AG09 Revisar el control de saldo de notas de crédito antes de instalar'; END IF;
END $ajuste$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.assert_nc_no_excede_saldo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fac record;
  v_saldo_doc numeric;
  v_saldo_mxn numeric;
  v_ncs_previas_mxn numeric;
  v_nc_nueva_mxn numeric;
  v_total_ncs_mxn numeric;
  v_tol_mxn numeric;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.estado::text NOT IN ('Timbrada','Aplicada') THEN
    RETURN NEW;
  END IF;
  SELECT f.moneda::text AS moneda, f.tipo_cambio, f.fecha_emision
    INTO v_fac
  FROM public.facturas f
  WHERE f.id = NEW.factura_id
    AND f.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF TG_OP='INSERT' AND NEW.folio LIKE 'EXT-%' AND NEW.uuid_fiscal IS NOT NULL
     AND NEW.estado='Aplicada' AND NEW.moneda::text=v_fac.moneda AND NEW.tipo_cambio>1
     AND current_user=pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='public.ag09_fiscal(uuid,text,jsonb)'::regprocedure))
  THEN
    IF EXISTS (SELECT FROM public.cxc_cfdi_externo d
      WHERE d.organization_id=NEW.organization_id AND d.factura_id=NEW.factura_id AND d.tipo='E'
        AND d.uuid_cfdi::text=lower(NEW.uuid_fiscal) AND (d.resumen->>'tc')::numeric=NEW.tipo_cambio
        AND (d.resumen->>'total')::numeric=NEW.monto AND d.resumen->>'moneda'=v_fac.moneda)
      AND NOT EXISTS (SELECT FROM public.factura_notas_credito n WHERE n.factura_id=NEW.factura_id
        AND n.deleted_at IS NULL AND n.estado<>'Cancelada')
    THEN
      v_fac.tipo_cambio:=NEW.tipo_cambio;
    END IF;
  END IF;
  v_saldo_doc := public.saldo_factura_bruto(NEW.factura_id);
  v_saldo_mxn := public.a_mxn_doc(v_saldo_doc, v_fac.moneda, v_fac.fecha_emision, v_fac.tipo_cambio, NULL);
  v_nc_nueva_mxn := public.a_mxn_doc(
    COALESCE(NEW.monto, 0),
    COALESCE(NEW.moneda::text, v_fac.moneda),
    COALESCE(NEW.fecha_emision, v_fac.fecha_emision),
    NEW.tipo_cambio,
    v_fac.tipo_cambio
  );
  IF v_saldo_mxn IS NULL OR v_nc_nueva_mxn IS NULL THEN
    RAISE EXCEPTION 'LC_NC_SIN_TC: no hay tipo de cambio para validar la nota de crédito contra el saldo de la factura'
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object(
              'moneda_factura', v_fac.moneda,
              'moneda_nota_credito', COALESCE(NEW.moneda::text, v_fac.moneda),
              'fecha_nota_credito', COALESCE(NEW.fecha_emision, v_fac.fecha_emision)
            )::text;
  END IF;
  SELECT COALESCE(SUM(
           public.a_mxn_doc(
             nc.monto,
             COALESCE(nc.moneda::text, v_fac.moneda),
             COALESCE(nc.fecha_emision, v_fac.fecha_emision),
             nc.tipo_cambio,
             v_fac.tipo_cambio
           )
         ), 0)
    INTO v_ncs_previas_mxn
  FROM public.factura_notas_credito nc
  WHERE nc.factura_id = NEW.factura_id
    AND nc.deleted_at IS NULL
    AND nc.estado::text IN ('Timbrada','Aplicada')
    AND nc.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);
  -- AUD-ANALISIS-7b: devolver al saldo las NC ya descontadas (incluida la fila actual guardada).
  v_saldo_mxn := v_saldo_mxn + v_ncs_previas_mxn + COALESCE((
    SELECT public.a_mxn_doc(nc.monto, COALESCE(nc.moneda::text, v_fac.moneda),
             COALESCE(nc.fecha_emision, v_fac.fecha_emision), nc.tipo_cambio, v_fac.tipo_cambio)
    FROM public.factura_notas_credito nc
    WHERE nc.id = NEW.id AND nc.deleted_at IS NULL
      AND nc.estado::text IN ('Timbrada','Aplicada')), 0);
  v_total_ncs_mxn := v_ncs_previas_mxn + v_nc_nueva_mxn;
  v_tol_mxn := GREATEST(
    0.01,
    COALESCE(public.a_mxn_doc(0.01, v_fac.moneda, v_fac.fecha_emision, v_fac.tipo_cambio, NULL), 0.01)
  );
  IF v_total_ncs_mxn > v_saldo_mxn + v_tol_mxn THEN
    RAISE EXCEPTION 'LC_NC_EXCEDE_SALDO: la nota de crédito excede el saldo pendiente'
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object(
              'moneda_factura', v_fac.moneda,
              'saldo_disponible_mxn', round(v_saldo_mxn - v_ncs_previas_mxn, 2),
              'monto_intentado_mxn', round(v_nc_nueva_mxn, 2),
              'monto_intentado', NEW.monto,
              'moneda_nota_credito', COALESCE(NEW.moneda::text, v_fac.moneda)
            )::text;
  END IF;
  RETURN NEW;
END;
$function$;

--> statement-breakpoint
-- El UUID de un REP externo se conserva aparte. Los flujos de baja y sustitución
-- nativos también deben proteger su pago, incluso si el cliente no abrió la ficha.
CREATE FUNCTION public._ag09_proteger_rep() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM public.cxc_cfdi_externo d WHERE d.organization_id=OLD.organization_id
     AND d.tipo='P' AND d.pago_id=OLD.id) THEN
   RAISE EXCEPTION 'CXCE_REP' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._ag09_proteger_rep() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ag09_proteger_rep BEFORE DELETE OR UPDATE OF deleted_at,organization_id,factura_id,lote_id,
 monto,moneda,tipo_cambio,monto_aplicado_factura,fecha_pago,forma_pago,uuid_rep,estado_rep,
 facturapi_rep_id,facturapi_rep_claim_at,facturapi_rep_pendiente_id,rep_cancelado_en,refacturacion_id
 ON public.pagos_factura FOR EACH ROW EXECUTE FUNCTION public._ag09_proteger_rep();
--> statement-breakpoint
-- Un aviso en PDF por versión del reparto. Archivos privados como los originales bancarios.
-- La línea puede retirarse al sustituir el estado. El expediente conserva su fotografía.
CREATE TABLE public.banco_expedientes_cobro (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES public.organizations,
 cuenta_id uuid NOT NULL REFERENCES public.cuentas_bancarias, linea uuid NOT NULL, estado_id uuid NOT NULL,
 version integer NOT NULL, referencia text NOT NULL, partidas jsonb NOT NULL, desglose jsonb NOT NULL,
 motivo text NOT NULL, contenido bytea NOT NULL, huella text NOT NULL, autor uuid NOT NULL,
 creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(estado_id,version) REFERENCES public.banco_versiones(estado_id,version)
);
CREATE INDEX banco_expediente_linea ON public.banco_expedientes_cobro(linea,estado_id,version,creado DESC);
ALTER TABLE public.banco_expedientes_cobro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banco_expedientes_cobro FORCE ROW LEVEL SECURITY;
CREATE POLICY banco_expedientes_cobro_scope ON public.banco_expedientes_cobro AS RESTRICTIVE TO authenticated USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON public.banco_expedientes_cobro FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag09_desglose(p_cuenta uuid,p_org uuid,p_movimientos uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_agg(jsonb_build_object('movimiento',m.id,'lote',m.pago_factura_lote_id,'pago',p.id,
   'factura',f.id,'folio',f.numero,'cliente',f.cliente_id,'monto',p.monto,'moneda',p.moneda,
   'fecha',p.fecha_pago,'uuid',coalesce(nullif(f.uuid_fiscal,''),x.uuid_cfdi::text),
   'rep',coalesce(nullif(p.uuid_rep,''),r.uuid_cfdi::text),'estadoRep',p.estado_rep,'dia',m.fecha,
   'abono',m.abono,'referencia',m.referencia) ORDER BY m.id,p.id)
 FROM public.bbva_movimientos m JOIN public.pagos_factura p ON p.organization_id=p_org AND p.deleted_at IS NULL
   AND (p.id=m.pago_factura_id OR p.lote_id=m.pago_factura_lote_id)
 JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p_org AND f.deleted_at IS NULL
 LEFT JOIN public.cxc_cfdi_externo x ON x.organization_id=p_org AND x.factura_id=f.id AND x.tipo='I'
 LEFT JOIN public.cxc_cfdi_externo r ON r.organization_id=p_org AND r.factura_id=f.id AND r.pago_id=p.id AND r.tipo='P'
 WHERE m.id=ANY(p_movimientos) AND m.organization_id=p_org AND m.cuenta_bancaria_id=p_cuenta
   AND m.deleted_at IS NULL AND m.abono>0 AND m.cargo=0
$$;
REVOKE ALL ON FUNCTION public._ag09_desglose(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag09_soporte(p_linea uuid,p_movimientos uuid[]) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS (
  SELECT FROM public.banco_evidencias e
  JOIN public.banco_estados d ON d.cuenta_id=e.cuenta_id AND d.digest=e.origen AND d.organization_id=e.organization_id
  JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
  JOIN LATERAL (SELECT * FROM public.banco_expedientes_cobro h WHERE h.linea=e.id
    AND h.organization_id=e.organization_id AND h.estado_id=d.id AND h.version=d.version
    ORDER BY h.creado DESC,h.id DESC LIMIT 1) h ON true
  WHERE e.id=p_linea AND e.organization_id=public.org_scope() AND e.importe>0
    AND (SELECT array_agg((j->>'movimiento')::uuid ORDER BY (j->>'movimiento')::uuid)
      FROM jsonb_array_elements(h.partidas) j)=(SELECT array_agg(m ORDER BY m) FROM unnest(p_movimientos) m)
    AND h.desglose=public._ag09_desglose(e.cuenta_id,e.organization_id,p_movimientos)
 )
$$;
REVOKE ALL ON FUNCTION public._ag09_soporte(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.banco_expediente_cobro(p_linea uuid,p_accion text,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); e public.banco_evidencias;
 d public.banco_estados; v public.banco_versiones; original bytea; nota text; seleccion jsonb;
 movs uuid[]; detalle jsonb; resultado jsonb; firma text; n int; cuenta public.cuentas_bancarias;
BEGIN
 IF actor IS NULL OR empresa IS NULL OR public.conciliacion_habilitada(empresa) IS NOT TRUE OR public.rls_tenant_scope_ok(empresa) IS NOT TRUE
   OR NOT EXISTS (SELECT FROM public.organization_members om WHERE om.user_id=actor AND om.organization_id=empresa
      AND om.role::text IN ('admin','admin_org','contador','tesorero'))
 THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 SELECT c.* INTO cuenta FROM public.cuentas_bancarias c JOIN public.banco_evidencias b ON b.cuenta_id=c.id
   AND b.organization_id=c.organization_id WHERE c.organization_id=empresa AND b.id=p_linea AND b.importe>0
   AND c.activa AND c.deleted_at IS NULL AND c.moneda::text=b.moneda FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 SELECT * INTO STRICT e FROM public.banco_evidencias WHERE id=p_linea AND cuenta_id=cuenta.id AND organization_id=empresa;
 SELECT * INTO d FROM public.banco_estados WHERE cuenta_id=e.cuenta_id AND organization_id=empresa AND digest=e.origen FOR SHARE;
 SELECT * INTO v FROM public.banco_versiones WHERE estado_id=d.id AND version=d.version AND estado='verified';
 IF p_accion='consultar' THEN
   SELECT coalesce(jsonb_agg(t.info ORDER BY t.info->>'retirada',t.creado DESC),'[]'::jsonb) INTO resultado FROM (
    SELECT h.creado,jsonb_build_object('id',h.id,'retirada',h.linea<>p_linea,'version',h.version,'creado',h.creado,'autor',h.autor,
      'referencia',h.referencia,'motivo',h.motivo,'partidas',h.partidas,'desglose',h.desglose) info
    FROM public.banco_expedientes_cobro h WHERE h.organization_id=empresa AND h.estado_id=d.id
      AND h.cuenta_id=cuenta.id AND (h.linea=p_linea OR (h.version<d.version
        AND NOT EXISTS (SELECT FROM public.banco_evidencias b WHERE b.id=h.linea)))
      ORDER BY (h.linea=p_linea) DESC,h.creado DESC,h.id DESC LIMIT 50
   ) t;
   SELECT array_agg((j->>'movimiento')::uuid) INTO movs FROM jsonb_array_elements(resultado#>'{0,partidas}') j;
   RETURN jsonb_build_object('version',v.version,'vigente',public._ag09_soporte(e.id,movs),'historial',resultado,'correcciones',public._ag09_historial_lote(e.id));
 ELSIF p_accion='descargar' THEN
   SELECT contenido INTO STRICT original FROM public.banco_expedientes_cobro h
    WHERE h.organization_id=empresa AND h.cuenta_id=cuenta.id AND h.estado_id=d.id
     AND (h.linea=p_linea OR (h.version<d.version AND NOT EXISTS (SELECT FROM public.banco_evidencias b WHERE b.id=h.linea)))
     AND h.id=(p_datos->>'id')::uuid;
   RETURN to_jsonb(encode(original,'base64'));
 END IF;
 IF v.version IS NULL OR e.fecha<=public.cierre_periodo_fecha(empresa) OR e.fecha<cuenta.fecha_saldo_inicial
   OR NOT EXISTS (SELECT FROM jsonb_to_recordset(v.lectura->'lines') a(id uuid,date date,amount numeric)
      WHERE a.id=p_linea AND a.date=e.fecha AND a.amount=e.importe)
   OR jsonb_typeof(p_datos->'partidas') IS DISTINCT FROM 'array'
   OR jsonb_array_length(p_datos->'partidas') NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
 SELECT array_agg(r.movimiento ORDER BY r.movimiento),count(DISTINCT r.movimiento),
   jsonb_agg(jsonb_build_object('movimiento',r.movimiento,'importe',r.importe) ORDER BY r.movimiento)
 INTO movs,n,seleccion FROM jsonb_to_recordset(p_datos->'partidas') r(movimiento uuid,importe numeric)
 WHERE r.movimiento IS NOT NULL AND r.importe>0 AND r.importe=round(r.importe,2) AND r.importe<=e.importe;
 IF n<>jsonb_array_length(p_datos->'partidas') THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
 PERFORM m.id FROM public.bbva_movimientos m WHERE m.id=ANY(movs) AND m.organization_id=empresa
   AND m.cuenta_bancaria_id=cuenta.id AND m.deleted_at IS NULL ORDER BY m.id FOR UPDATE;
 PERFORM p.id FROM public.bbva_movimientos m JOIN public.pagos_factura p ON
   (m.pago_factura_id=p.id OR m.pago_factura_lote_id=p.lote_id) AND p.organization_id=empresa
   JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=empresa
   WHERE m.id=ANY(movs) AND m.organization_id=empresa AND m.cuenta_bancaria_id=cuenta.id
     AND m.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY f.id,p.id FOR SHARE OF p,f;
 detalle:=public._ag09_desglose(cuenta.id,empresa,movs);
 IF (SELECT count(DISTINCT r.movimiento) FROM jsonb_to_recordset(detalle) r(movimiento uuid))<>n
   OR EXISTS(SELECT FROM jsonb_to_recordset(seleccion) r(movimiento uuid,importe numeric)
     JOIN public.bbva_movimientos m ON m.id=r.movimiento WHERE r.importe>m.abono)
   OR (SELECT sum(r.importe) FROM jsonb_to_recordset(seleccion) r(importe numeric))>e.importe
 THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
 IF p_accion='confirmar' THEN
   IF NOT public._ag09_soporte(e.id,movs) OR p_datos->>'modo' IS DISTINCT FROM 'remesa'
     OR (SELECT count(DISTINCT j->>'cliente') FROM jsonb_array_elements(detalle) j)<>1
     OR EXISTS (SELECT FROM jsonb_array_elements(detalle) j WHERE j->>'cliente' IS NULL
       OR j->>'moneda' IS DISTINCT FROM e.moneda OR (j->>'fecha')::date IS DISTINCT FROM e.fecha
       OR (j->>'dia')::date IS DISTINCT FROM e.fecha OR public.pago_rep_anulado(j->>'estadoRep') OR (j->>'monto')::numeric<=0)
     OR EXISTS (SELECT FROM jsonb_to_recordset(detalle) a(movimiento uuid,monto numeric,abono numeric)
         GROUP BY a.movimiento HAVING sum(a.monto)<>max(a.abono))
     OR EXISTS (SELECT FROM jsonb_array_elements(p_datos->'partidas') j WHERE j->>'linea' IS DISTINCT FROM p_linea::text
        OR nullif(j->>'versionLinea','') IS NULL OR nullif(j->>'versionSaldo','') IS NULL)
     OR (SELECT sum(r.importe) FROM jsonb_to_recordset(seleccion) r(importe numeric)) IS DISTINCT FROM
        e.importe-(SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
          FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id AND a.solicitud IS DISTINCT FROM (p_datos->>'solicitud')::uuid)
     OR jsonb_build_array(seleccion,p_datos->>'avisoId') IS DISTINCT FROM (SELECT jsonb_build_array(h.partidas,h.id) FROM public.banco_expedientes_cobro h
      WHERE h.linea=e.id AND h.estado_id=d.id AND h.version=d.version AND h.organization_id=empresa
      ORDER BY h.creado DESC,h.id DESC LIMIT 1)
   THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
   RETURN public.banco_operar(cuenta.id,'confirmar',p_datos);
 END IF;
 nota:=btrim(p_datos->>'motivo');
 IF p_accion IS DISTINCT FROM 'guardar' OR v.version IS DISTINCT FROM (p_datos->>'version')::int
   OR public.banco_version_linea(e) IS DISTINCT FROM p_datos->>'versionLinea'
   OR coalesce(length(nota),0) NOT BETWEEN 8 AND 500 OR coalesce(length(p_datos->>'archivo'),0) NOT BETWEEN 1 AND 5592408
 THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
 original:=decode(p_datos->>'archivo','base64');
 IF octet_length(original) NOT BETWEEN 14 AND 4194304 OR substring(original FROM 1 FOR 5)<>convert_to('%PDF-','UTF8')
   OR position(convert_to('%%EOF','UTF8') IN substring(original FROM greatest(octet_length(original)-1024,1)))=0
 THEN RAISE EXCEPTION 'LC_BANCO_ARCHIVO'; END IF;
 firma:=encode(sha256(original),'hex');
 INSERT INTO public.banco_expedientes_cobro(organization_id,cuenta_id,linea,estado_id,version,referencia,
   partidas,desglose,motivo,contenido,huella,autor)
 SELECT empresa,cuenta.id,e.id,d.id,v.version,e.referencia,seleccion,detalle,nota,original,firma,actor
 WHERE NOT coalesce((SELECT h.huella=firma AND h.partidas=seleccion AND h.desglose=detalle AND h.motivo=nota AND h.autor=actor
   FROM public.banco_expedientes_cobro h WHERE h.linea=e.id AND h.estado_id=d.id AND h.version=d.version
    AND h.organization_id=empresa ORDER BY h.creado DESC,h.id DESC LIMIT 1),false);
 RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.banco_expediente_cobro(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_expediente_cobro(uuid,text,jsonb) TO authenticated;
--> statement-breakpoint
-- Corrección acotada a un lote mayor que un único abono. El intento y su
-- resultado son inseparables. La propuesta de bonificación nunca crea una NC.
CREATE TABLE public.banco_correcciones_lote (
  transaccion xid8 NOT NULL DEFAULT pg_current_xact_id(),
  organization_id uuid NOT NULL, solicitud uuid NOT NULL, linea uuid NOT NULL, movimiento uuid NOT NULL,
  factura_id uuid NOT NULL, tratamiento text NOT NULL CHECK (tratamiento IN ('saldo','nc')),
  diferencia numeric NOT NULL CHECK (diferencia>0), creado timestamptz NOT NULL DEFAULT clock_timestamp(),
  autor uuid NOT NULL, motivo text NOT NULL, intento jsonb NOT NULL, originales jsonb NOT NULL, resumen jsonb NOT NULL,
  PRIMARY KEY(organization_id,solicitud), UNIQUE(organization_id,movimiento)
);
ALTER TABLE public.banco_correcciones_lote ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banco_correcciones_lote FORCE ROW LEVEL SECURITY;
CREATE POLICY banco_correcciones_lote_scope ON public.banco_correcciones_lote AS RESTRICTIVE TO authenticated USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON public.banco_correcciones_lote FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.banco_corregir_lote(p_linea uuid,p_movimiento uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); perfil text;
  cuenta public.cuentas_bancarias; ev public.banco_evidencias; rev public.banco_revision;
  mov public.bbva_movimientos; ajuste public.bbva_movimientos; lote public.pagos_factura_lote;
  previo public.banco_correcciones_lote; cobro public.pagos_factura; fac public.facturas;
  pedido uuid:=(p_datos->>'solicitud')::uuid; pago uuid:=(p_datos->>'pago')::uuid;
  nota text:=btrim(p_datos->>'motivo'); opcion text:=p_datos->>'tratamiento';
  propuesta boolean:=p_datos->>'accion'='previsualizar'; objetivo uuid; facturas uuid[]:='{}';
  tc_emision numeric; tc_objetivo numeric; aplicado numeric;
  suma numeric:=0; diferencia numeric; cartera numeric; saldo numeric; historico numeric; variacion numeric;
  detalle jsonb:='[]'; datos jsonb:='[]'; originales jsonb; resultado jsonb; firma text;
  cotejada boolean; verificado boolean:=true; soporte boolean; expediente uuid; fuentes text[]; estado_embarque text;
BEGIN
  SELECT om.role::text INTO perfil FROM public.organization_members om
    WHERE om.organization_id=empresa AND om.user_id=actor
      AND om.role::text IN ('admin','admin_org','contador','tesorero') FOR SHARE;
  IF actor IS NULL OR empresa IS NULL OR perfil IS NULL OR public.rls_tenant_scope_ok(empresa) IS NOT TRUE
    THEN RAISE EXCEPTION 'AG09_PERMISO' USING ERRCODE='42501'; END IF;
  IF propuesta IS NULL OR (NOT propuesta AND (p_datos->>'accion'<>'confirmar' OR pedido IS NULL))
    OR opcion IS NULL OR opcion NOT IN ('nc','saldo') OR coalesce(length(nota),0) NOT BETWEEN 10 AND 500
    THEN RAISE EXCEPTION 'AG09_SOLICITUD'; END IF;
  PERFORM 1 FROM public.lp_connections c WHERE c.org=empresa AND c.conciliacion_2027
    AND c.state='paused' AND c.history_month IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG09_PAUSA'; END IF;
  SELECT * INTO cuenta FROM public.cuentas_bancarias c WHERE c.id=(p_datos->>'cuenta')::uuid
    AND c.organization_id=empresa AND c.activa AND c.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG09_CUENTA'; END IF;
  IF NOT propuesta THEN
    SELECT * INTO previo FROM public.banco_correcciones_lote c WHERE c.organization_id=empresa AND c.solicitud=pedido;
    IF FOUND THEN
      IF previo.linea IS DISTINCT FROM p_linea OR previo.movimiento IS DISTINCT FROM p_movimiento
        OR previo.autor<>actor OR previo.intento<>p_datos THEN RAISE EXCEPTION 'AG09_SOLICITUD'; END IF;
      RETURN previo.resumen;
    END IF;
  END IF;
  SELECT * INTO ev FROM public.banco_evidencias e WHERE e.id=p_linea AND e.organization_id=empresa
    AND e.cuenta_id=cuenta.id AND e.moneda=cuenta.moneda::text AND e.importe>0 AND round(e.importe,2)=e.importe FOR UPDATE;
  IF NOT FOUND OR ev.fecha<cuenta.fecha_saldo_inicial OR ev.fecha>public.fecha_negocio_mx()
    OR ev.fecha<=public.cierre_periodo_fecha(empresa) THEN RAISE EXCEPTION 'AG09_PERIODO'; END IF;
  SELECT * INTO rev FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1;
  IF rev.aclaracion OR rev.historica OR rev.contraparte IS NOT NULL OR rev.naturaleza NOT IN ('Por identificar','Cobro')
    THEN RAISE EXCEPTION 'AG09_CLASIFICACION'; END IF;
  SELECT * INTO mov FROM public.bbva_movimientos m WHERE m.id=p_movimiento AND m.organization_id=empresa
    AND m.cuenta_bancaria_id=cuenta.id AND m.origen='sistema' AND m.fecha=ev.fecha AND m.deleted_at IS NULL
    AND m.estado_conciliacion='Conciliado' AND m.cargo=0 AND m.abono>ev.importe AND m.saldo IS NULL
    AND m.hash_dedupe='cobro-lote-'||m.pago_factura_lote_id::text
    AND num_nonnulls(m.pago_factura_id,m.pago_proveedor_id,m.pago_proveedor_lote_id,m.traspaso_id,m.anticipo_proveedor_id)=0 FOR UPDATE;
  IF NOT FOUND OR EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.organization_id=empresa
    AND b.pago_factura_lote_id=mov.pago_factura_lote_id AND b.id<>mov.id AND b.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.banco_correcciones_lote c WHERE c.organization_id=empresa AND c.movimiento=mov.id)
    THEN RAISE EXCEPTION 'AG09_LOTE'; END IF;
  diferencia:=mov.abono-ev.importe;
  -- Un cargo coincidente no prueba por sí solo que sea un ajuste. Solo puede
  -- neutralizarse el indicado expresamente, ignorado y sin vínculos ni línea PDF.
  IF p_datos->>'ajuste' IS NOT NULL THEN
    SELECT * INTO ajuste FROM public.bbva_movimientos m WHERE m.id=(p_datos->>'ajuste')::uuid
      AND m.organization_id=empresa AND m.cuenta_bancaria_id=cuenta.id AND m.fecha=ev.fecha
      AND m.deleted_at IS NULL AND m.cargo=diferencia AND m.abono=0 AND m.estado_conciliacion='Ignorado'
      AND m.origen='estado_cuenta' AND num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,
        m.pago_proveedor_id,m.pago_proveedor_lote_id,m.anticipo_proveedor_id,m.traspaso_id)=0 FOR UPDATE;
    IF NOT FOUND OR EXISTS(SELECT FROM public.banco_evidencias e WHERE e.organization_id=empresa
      AND e.cuenta_id=cuenta.id AND e.fecha=ev.fecha AND e.importe=-diferencia)
      THEN RAISE EXCEPTION 'AG09_AJUSTE'; END IF;
  ELSIF EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.organization_id=empresa
      AND m.cuenta_bancaria_id=cuenta.id AND m.fecha=ev.fecha AND m.cargo=diferencia
      AND m.estado_conciliacion='Ignorado' AND m.deleted_at IS NULL)
    THEN RAISE EXCEPTION 'AG09_AJUSTE'; END IF;
  IF EXISTS(SELECT FROM public.banco_aplicaciones a WHERE (a.movimiento_id IN (mov.id,ajuste.id)
    OR a.evidencia_id=ev.id) AND a.reverso IS NULL AND NOT EXISTS(
      SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id)) THEN RAISE EXCEPTION 'AG09_APLICADO'; END IF;
  SELECT * INTO lote FROM public.pagos_factura_lote l WHERE l.id=mov.pago_factura_lote_id AND l.organization_id=empresa
    AND l.fecha_pago=ev.fecha AND l.moneda=cuenta.moneda AND l.cuenta_bancaria_id=cuenta.id
    AND l.monto_total=mov.abono AND l.deleted_at IS NULL AND lower(trim(l.forma_pago)) NOT IN ('01','efectivo') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG09_LOTE'; END IF;
  SELECT h.id INTO expediente FROM public.banco_expedientes_cobro h
    JOIN public.banco_estados d ON d.id=h.estado_id AND d.version=h.version AND d.digest=ev.origen
    WHERE h.organization_id=empresa AND h.linea=ev.id ORDER BY h.creado DESC,h.id DESC LIMIT 1;
  soporte:=public._ag09_soporte(ev.id,ARRAY[mov.id]) IS TRUE AND EXISTS(
    SELECT FROM public.banco_expedientes_cobro h WHERE h.id=expediente
      AND h.partidas=jsonb_build_array(jsonb_build_object('movimiento',mov.id,'importe',ev.importe)));
  fuentes:=ARRAY['lot:'||lote.id,'bank:'||mov.id,'bank:'||ajuste.id];
  FOR cobro IN SELECT * FROM public.pagos_factura p WHERE p.lote_id=lote.id ORDER BY p.factura_id,p.id FOR UPDATE LOOP
    IF cobro.organization_id<>empresa OR cobro.deleted_at IS NOT NULL OR cobro.factura_id=ANY(facturas)
      OR cobro.fecha_pago<>ev.fecha OR cobro.moneda<>lote.moneda OR cobro.monto<>cobro.monto_aplicado_factura
      OR cobro.monto<>round(cobro.monto,2) OR cobro.cuenta_bancaria_id<>cuenta.id
      OR cobro.ret_isr<>0 OR cobro.ret_iva<>0 OR cobro.forma_pago<>lote.forma_pago
      OR EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.pago_factura_id=cobro.id AND b.deleted_at IS NULL)
      THEN RAISE EXCEPTION 'AG09_LOTE'; END IF;
    SELECT * INTO fac FROM public.facturas f WHERE f.id=cobro.factura_id AND f.organization_id=empresa
      AND f.cliente_id=lote.cliente_id AND f.moneda=lote.moneda AND f.fecha_emision<=ev.fecha AND f.deleted_at IS NULL
      AND f.estado NOT IN ('Cancelada','Sustituida','Borrador','Por timbrar') FOR UPDATE;
    IF NOT FOUND OR (lote.moneda::text='USD' AND (coalesce(lote.tipo_cambio_usd,0) NOT BETWEEN 5 AND 40
       OR cobro.tipo_cambio NOT IN (1,lote.tipo_cambio_usd))) THEN RAISE EXCEPTION 'AG09_MONEDA'; END IF;
    IF cobro.estado_rep NOT IN ('NoAplica','Pendiente') OR cobro.rep_cancellation_status<>'none'
      OR num_nonnulls(cobro.uuid_rep,cobro.facturapi_rep_id,cobro.facturapi_rep_claim_at,cobro.facturapi_rep_pendiente_id,
        cobro.rep_cancelado_en,cobro.timbrado_rep_en,cobro.refacturacion_id)>0
      OR EXISTS(SELECT FROM public.factura_notas_credito n WHERE n.factura_id=fac.id
        AND n.deleted_at IS NULL AND n.estado<>'Cancelada')
      OR EXISTS(SELECT FROM public.pagos_factura p WHERE p.factura_id=fac.id AND p.id<>cobro.id AND p.deleted_at IS NULL
        AND p.fecha_pago>=ev.fecha AND NOT public.pago_rep_anulado(p.estado_rep))
      THEN RAISE EXCEPTION 'AG09_FISCAL'; END IF;
    cotejada:=public._ag09_factura_cotejada(fac.id) IS TRUE;
    tc_emision:=fac.tipo_cambio;
    IF lote.moneda::text='USD' THEN
      IF nullif(trim(fac.uuid_fiscal),'') IS NULL THEN
        SELECT (d.resumen->>'tc')::numeric INTO tc_emision FROM public.cxc_cfdi_externo d
          WHERE d.organization_id=empresa AND d.factura_id=fac.id AND d.tipo='I';
        IF fac.tipo_cambio>1 AND tc_emision IS DISTINCT FROM fac.tipo_cambio THEN cotejada:=false; END IF;
      END IF;
      cotejada:=cotejada AND coalesce(tc_emision,0) BETWEEN 5 AND 40;
    END IF;
    verificado:=verificado AND cotejada;
    fuentes:=fuentes||ARRAY[cobro.id::text,fac.id::text];
    suma:=suma+cobro.monto;
    facturas:=array_append(facturas,fac.id);
    IF pago=cobro.id THEN
      objetivo:=fac.id; tc_objetivo:=tc_emision; aplicado:=cobro.monto;
      cartera:=public._saldo_factura_calc(fac.id);
      IF cobro.monto<=diferencia OR cartera<0 THEN RAISE EXCEPTION 'AG09_REPARTO'; END IF;
      SELECT e.estado::text INTO estado_embarque FROM public.embarques e WHERE e.id=fac.embarque_id AND e.organization_id=empresa FOR SHARE;
      PERFORM 1 FROM public.comisiones_devengadas WHERE pago_factura_id=pago FOR UPDATE;
      PERFORM 1 FROM public.comisiones_broker WHERE pago_factura_id=pago FOR UPDATE;
      IF estado_embarque IN ('Cerrado','Por liquidar') OR EXISTS(SELECT FROM public.comisiones_devengadas c
        WHERE c.pago_factura_id=pago AND (c.definitiva OR c.liquidacion_id IS NOT NULL OR c.estado::text IN ('Liquidada','Por recuperar')))
        OR EXISTS(SELECT FROM public.comisiones_broker c WHERE c.pago_factura_id=pago
          AND (c.liquidacion_id IS NOT NULL OR c.estado::text IN ('Liquidada','Por recuperar')))
        THEN RAISE EXCEPTION 'AG09_DEPENDENCIAS'; END IF;
    END IF;
    datos:=datos||jsonb_build_array(jsonb_build_object('pago',cobro,'factura',fac.id,'estado',fac.estado,'actualizada',fac.updated_at));
    detalle:=detalle||jsonb_build_object('id',fac.id,'folio',fac.numero,'antes',cobro.monto,'cotejada',cotejada,'metodo',fac.metodo_pago,
      'despues',cobro.monto-CASE WHEN cobro.id=pago THEN diferencia ELSE 0 END);
  END LOOP;
  IF objetivo IS NULL OR cardinality(facturas)<2 OR suma<>lote.monto_total THEN RAISE EXCEPTION 'AG09_REPARTO'; END IF;
  IF EXISTS(SELECT FROM public.lp_outbox q WHERE q.org=empresa AND q.source=ANY(fuentes)
    AND (q.attempts<>0 OR q.status<>'queued' OR q.poliza_id IS NOT NULL OR q.payload IS NOT NULL))
    THEN RAISE EXCEPTION 'AG09_DEPENDENCIAS'; END IF;
  originales:=jsonb_build_object('movimiento',mov,'ajuste',ajuste,'lote',lote,'pagos',datos,'cartera',cartera,
    'tcFactura',tc_objetivo,'aplicado',aplicado,'expediente',expediente,'linea',public.banco_version_linea(ev),'perfil',perfil,'soporte',soporte,'facturas',detalle);
  firma:=encode(sha256(convert_to(jsonb_build_array(empresa,actor,originales,pago,nota,opcion)::text,'UTF8')),'hex');
  resultado:=jsonb_build_object('estado','propuesta','version',firma,'fecha',ev.fecha,'moneda',ev.moneda,
    'antes',mov.abono,'despues',ev.importe,'ajuste',coalesce(ajuste.cargo,0),'cartera',cartera,
    'diferencia',diferencia,'tc',lote.tipo_cambio_usd,'forma',lote.forma_pago,'factura',objetivo,'facturas',detalle,'soporte',soporte,'verificado',verificado);
  IF propuesta THEN RETURN resultado; END IF;
  IF firma IS DISTINCT FROM p_datos->>'version' THEN RAISE EXCEPTION 'AG09_VERSION'; END IF;
  IF NOT soporte OR NOT verificado THEN RAISE EXCEPTION 'AG09_SOPORTE'; END IF;
  IF ajuste.id IS NOT NULL AND p_datos->'autorizarAjuste' IS DISTINCT FROM 'true'::jsonb
    THEN RAISE EXCEPTION 'AG09_AJUSTE'; END IF;
  resultado:=resultado||jsonb_build_object('estado','registrado');
  INSERT INTO public.banco_correcciones_lote(organization_id,solicitud,linea,movimiento,factura_id,tratamiento,
    diferencia,autor,motivo,intento,originales,resumen)
    VALUES(empresa,pedido,ev.id,mov.id,objetivo,opcion,diferencia,actor,nota,p_datos,originales,resultado);
  saldo:=public.saldo_cuenta_bancaria(cuenta.id);
  historico:=public.lp_bank_at(empresa,cuenta.id,ev.fecha);
  variacion:=coalesce(ajuste.cargo,0)-diferencia;
  UPDATE public.pagos_factura SET monto=monto-diferencia,monto_aplicado_factura=monto_aplicado_factura-diferencia
    WHERE id=pago AND organization_id=empresa;
  UPDATE public.pagos_factura_lote SET monto_total=ev.importe WHERE id=lote.id AND organization_id=empresa;
  UPDATE public.bbva_movimientos SET abono=ev.importe WHERE id=mov.id AND organization_id=empresa;
  IF ajuste.id IS NOT NULL THEN
    -- La baja surte efecto en el mismo día que la corrección en lp_bank_at.
    -- La auditoría registra el instante real y conserva el cargo completo.
    UPDATE public.bbva_movimientos SET deleted_at=ev.fecha::timestamp AT TIME ZONE 'America/Mexico_City',deleted_by=actor
      WHERE id=ajuste.id AND organization_id=empresa;
  END IF;
  IF public._saldo_factura_calc(objetivo) IS DISTINCT FROM cartera+diferencia
    OR public.saldo_cuenta_bancaria(cuenta.id) IS DISTINCT FROM saldo+variacion
    OR public.lp_bank_at(empresa,cuenta.id,ev.fecha) IS DISTINCT FROM historico+variacion
    OR (SELECT sum(p.monto) FROM public.pagos_factura p WHERE p.lote_id=lote.id AND p.deleted_at IS NULL) IS DISTINCT FROM ev.importe
    THEN RAISE EXCEPTION 'AG09_CUADRE'; END IF;
  PERFORM public.banco_operar(cuenta.id,'confirmar',jsonb_build_object('modo','remesa','solicitud',pedido,
    'partidas',jsonb_build_array(jsonb_build_object('linea',ev.id,'movimiento',mov.id,'importe',ev.importe,
      'motivo',nota,'version',(SELECT m.xmin::text FROM public.bbva_movimientos m WHERE m.id=mov.id)))));
  INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
    VALUES(empresa,actor,'corregir_lote_cobro','tesoreria',lote.id,'Corrección de lote',
      resultado||jsonb_build_object('linea',ev.id,'movimiento',mov.id,'ajusteId',ajuste.id,'pago',pago,
        'tratamiento',opcion,'motivo',nota,'solicitud',pedido));
  RETURN resultado;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.banco_corregir_lote(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_corregir_lote(uuid,uuid,jsonb) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public._ag09_historial_lote(p_linea uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('antes',c.resumen->'antes','despues',c.resumen->'despues',
    'ajuste',c.resumen->'ajuste','diferencia',c.diferencia,'tratamiento',c.tratamiento,'fecha',c.creado,
    'moneda',c.resumen->'moneda','motivo',c.motivo,'autor',c.autor,'factura',c.factura_id,'folio',f->>'folio') ORDER BY c.creado DESC),'[]'::jsonb)
  FROM public.banco_correcciones_lote c CROSS JOIN LATERAL jsonb_array_elements(c.resumen->'facturas') f
  WHERE c.linea=p_linea AND c.organization_id=public.org_scope() AND f->>'id'=c.factura_id::text
$$;
REVOKE ALL ON FUNCTION public._ag09_historial_lote(uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag09_propuesta_nc(p_factura uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('moneda',c.resumen->'moneda','diferencia',c.diferencia,'motivo',c.motivo,'fecha',c.creado)
  FROM public.banco_correcciones_lote c WHERE c.organization_id=public.org_scope()
    AND c.factura_id=p_factura AND c.tratamiento='nc' AND public._saldo_factura_calc(c.factura_id)>=c.diferencia
    AND NOT EXISTS(SELECT FROM public.factura_notas_credito n WHERE n.factura_id=c.factura_id
      AND n.deleted_at IS NULL AND n.estado<>'Cancelada')
  ORDER BY c.creado DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public._ag09_propuesta_nc(uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La función de valuación preexistente comprueba permisos fiscales y documentos.
-- Reemplazarla sin modificar propietario ni ACL, solo si el cuerpo sigue siendo el revisado.
DO $$
BEGIN
  IF (SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc
      WHERE oid='public.tg_pagos_factura_monto_convertido()'::regprocedure)
    IS DISTINCT FROM '383538096c2f000dc583a3eff026e22e84954053d13363774f3a3e9d2515eedc'
    THEN RAISE EXCEPTION 'AG09_VALUACION_CAMBIO'; END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.tg_pagos_factura_monto_convertido() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_fact_moneda public.moneda;
  v_fact_tc numeric;
  v_tc_pago numeric;
  v_tc_lote numeric;
  v_tc_emision numeric;
  v_metodo text;
  v_forma text;
  v_dinero_cambia boolean := true;
  v_fiscal_cambia boolean;
BEGIN
  -- DELETE y baja lógica también pueden invalidar un REP enviado sin UUID aún.
  IF TG_OP = 'DELETE' THEN
    IF OLD.facturapi_rep_id LIKE 'PENDING:%' THEN
      RAISE EXCEPTION 'LC_PAGO_REP_EN_PROCESO: no se puede eliminar un cobro mientras se timbra el REP'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_dinero_cambia := NEW.factura_id IS DISTINCT FROM OLD.factura_id
      OR NEW.monto IS DISTINCT FROM OLD.monto
      OR NEW.moneda IS DISTINCT FROM OLD.moneda
      OR NEW.tipo_cambio IS DISTINCT FROM OLD.tipo_cambio
      OR NEW.monto_aplicado_factura IS DISTINCT FROM OLD.monto_aplicado_factura
      OR NEW.diferencia_cambiaria_mxn IS DISTINCT FROM OLD.diferencia_cambiaria_mxn
      OR OLD.deleted_at IS NOT NULL;
    v_fiscal_cambia := v_dinero_cambia
      OR NEW.forma_pago IS DISTINCT FROM OLD.forma_pago
      OR NEW.fecha_pago IS DISTINCT FROM OLD.fecha_pago
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.referencia IS DISTINCT FROM OLD.referencia
      OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at;
    IF v_fiscal_cambia AND OLD.facturapi_rep_id LIKE 'PENDING:%' THEN
      RAISE EXCEPTION 'LC_PAGO_REP_EN_PROCESO: no se pueden editar los datos fiscales o eliminar el cobro mientras se timbra el REP'
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_fiscal_cambia AND OLD.uuid_rep IS NOT NULL AND OLD.estado_rep = 'Timbrado' THEN
      RAISE EXCEPTION 'LC_PAGO_CON_REP_VIVO: cancela el REP antes de editar los datos fiscales del cobro'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT v_dinero_cambia AND NEW.forma_pago IS NOT DISTINCT FROM OLD.forma_pago THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  -- Serializa con el resto de cobros/NC antes de leer la valuación documental.
  SELECT moneda, tipo_cambio, metodo_pago INTO v_fact_moneda, v_fact_tc, v_metodo
  FROM public.facturas WHERE id = NEW.factura_id FOR UPDATE;
  IF v_fact_moneda IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_ENCONTRADA: factura % no existe', NEW.factura_id USING ERRCODE = 'P0002';
  END IF;
  v_forma := lower(btrim(COALESCE(NEW.forma_pago, '')));
  IF v_metodo = 'PPD' AND NOT (v_forma = ANY(ARRAY[
    '01','02','03','04','05','06','08','12','13','14','15','17','23','24','25','26','27','28','29','30','31',
    'transferencia','transfer','cheque','efectivo','tarjeta','tarjeta de crédito','tarjeta de credito','tarjeta de débito','tarjeta de debito'
  ])) THEN
    RAISE EXCEPTION 'LC_PAGO_FORMA_REP_INVALIDA: capture la forma efectiva del cobro PPD; 99 (Por definir) no es válida para REP'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT v_dinero_cambia THEN RETURN NEW; END IF;
  IF NEW.monto IS NULL OR NEW.monto <= 0 OR NEW.monto::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'LC_PAGO_MONTO_INVALIDO: el importe recibido debe ser finito y mayor a cero'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Solo una corrección de un lote USD documentada por el RPC, con el importe
  -- exacto y dentro de su misma transacción, puede usar la valuación del lote.
  -- El factor histórico de aplicación entre monedas iguales permanece intacto.
  v_tc_pago := NEW.tipo_cambio;
  IF TG_OP='UPDATE' AND NEW.lote_id IS NOT NULL AND NEW.moneda='USD' AND v_fact_moneda='USD'
    AND NEW.lote_id=OLD.lote_id AND NEW.factura_id=OLD.factura_id AND NEW.organization_id=OLD.organization_id
    AND NEW.tipo_cambio=OLD.tipo_cambio AND NEW.monto<OLD.monto AND NEW.id=OLD.id THEN
    SELECT (c.resumen->>'tc')::numeric,(c.originales->>'tcFactura')::numeric
    INTO v_tc_lote,v_tc_emision
    FROM public.banco_correcciones_lote c
    WHERE c.organization_id=NEW.organization_id AND c.factura_id=NEW.factura_id
      AND c.autor=auth.uid() AND c.transaccion=pg_current_xact_id_if_assigned()
      AND c.intento->>'pago'=NEW.id::text AND c.originales#>>'{lote,id}'=NEW.lote_id::text
      AND (c.originales->>'aplicado')::numeric=OLD.monto AND OLD.monto-c.diferencia=NEW.monto;
    IF FOUND THEN
      v_tc_pago := v_tc_lote;
      v_fact_tc := v_tc_emision;
    END IF;
  END IF;
  -- Mismo USD/USD conserva factor de aplicación 1, pero NO valuación MXN 1.
  IF (NEW.moneda <> 'MXN' OR v_fact_moneda <> 'MXN')
     AND (v_tc_pago IS NULL OR v_tc_pago NOT BETWEEN 5 AND 40
          OR v_tc_pago::text IN ('NaN', 'Infinity', '-Infinity')) THEN
    RAISE EXCEPTION 'LC_PAGO_TC_NO_VERIFICABLE: capture la valuación del cobro (5 a 40 MXN por divisa), incluso si la factura está en la misma moneda'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.monto_aplicado_factura := public.convertir_monto_pago_a_factura(
    NEW.monto, NEW.moneda, v_tc_pago, v_fact_moneda, v_fact_tc);
  -- MXN recibido menos la baja del activo al TC de emisión, a cuatro decimales.
  -- La entrada del cliente nunca es autoridad sobre este cálculo.
  IF v_fact_moneda <> 'MXN' THEN
    IF v_fact_tc IS NULL OR v_fact_tc <= 1 OR v_fact_tc::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'LC_PAGO_TC_FACTURA_NO_VERIFICABLE: la factura necesita su valuación de emisión para calcular la diferencia realizada'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.diferencia_cambiaria_mxn := round(
      NEW.monto * CASE WHEN NEW.moneda = 'MXN' THEN 1 ELSE v_tc_pago END
      - NEW.monto_aplicado_factura * v_fact_tc, 4);
  ELSE
    NEW.diferencia_cambiaria_mxn := 0;
  END IF;
  RETURN NEW;
END;
$$;
