-- Operaciones individuales. El permiso y las solicitudes pertenecen a una sola conexión.
-- Las solicitudes bancarias siguen requiriendo una cuenta y su aprobación habitual.
CREATE TABLE mcp_privado.facultades_embarque (
  acceso uuid PRIMARY KEY REFERENCES public.mcp_accesos(id) ON DELETE CASCADE,
  permisos text[] NOT NULL,
  revision uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TABLE mcp_privado.operaciones_embarque (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acceso uuid NOT NULL REFERENCES public.mcp_accesos(id),
  org uuid NOT NULL REFERENCES public.organizations(id),
  persona uuid NOT NULL,
  clave uuid NOT NULL,
  facultad uuid NOT NULL,
  datos jsonb NOT NULL,
  vista jsonb NOT NULL,
  revision text NOT NULL,
  creada timestamptz NOT NULL DEFAULT clock_timestamp(),
  vence timestamptz NOT NULL,
  acuse jsonb,
  UNIQUE(org,persona,clave)
);
CREATE INDEX operaciones_embarque_propias ON mcp_privado.operaciones_embarque(acceso,creada DESC);
ALTER TABLE mcp_privado.facultades_embarque ENABLE ROW LEVEL SECURITY;
ALTER TABLE mcp_privado.operaciones_embarque ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mcp_privado.facultades_embarque,mcp_privado.operaciones_embarque
  FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint

-- La autorización de preparación nunca concede estas facultades por sí sola.
CREATE FUNCTION mcp_privado.disponibles_embarque(a public.mcp_accesos) RETURNS text[]
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF a.id IS NULL OR NOT a.preparar OR a.revocado IS NOT NULL OR a.vence<=clock_timestamp()
    OR a.perfil->'modular'='true' OR a.perfil->>'rol' NOT IN ('admin','admin_org','contador')
    OR mcp_privado.activa(a) IS NOT TRUE OR a.perfil IS DISTINCT FROM public._mcp_perfil(a.org,a.persona)
 THEN RETURN '{}'; END IF;
 IF a.perfil->>'rol'='contador' THEN RETURN ARRAY['reaprobar','vincular']; END IF;
 RETURN ARRAY['cerrar','reaprobar','vincular'];
EXCEPTION WHEN insufficient_privilege THEN RETURN '{}';
END $$;
REVOKE ALL ON FUNCTION mcp_privado.disponibles_embarque(public.mcp_accesos)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.configurar_operaciones_mcp(p_acceso uuid,p_permisos text[] DEFAULT NULL,p_revision uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=auth.uid(); a public.mcp_accesos; f mcp_privado.facultades_embarque;
 disponibles text[]; elegidos text[];
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR actor IS NULL THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=p_acceso AND k.persona=actor
   AND k.org=public.org_scope() AND public.conciliacion_habilitada(k.org) FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 disponibles:=mcp_privado.disponibles_embarque(a);
 SELECT * INTO f FROM mcp_privado.facultades_embarque WHERE acceso=a.id FOR UPDATE;
 IF p_permisos IS NOT NULL THEN
   elegidos:=ARRAY(SELECT DISTINCT n FROM unnest(p_permisos) n ORDER BY n);
   IF cardinality(disponibles)=0 OR NOT elegidos <@ disponibles OR array_position(elegidos,NULL) IS NOT NULL
      OR cardinality(elegidos)<>cardinality(p_permisos) OR array_ndims(p_permisos)>1
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF p_revision IS DISTINCT FROM f.revision THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   IF coalesce(f.permisos,'{}') IS DISTINCT FROM elegidos THEN
     INSERT INTO mcp_privado.facultades_embarque(acceso,permisos) VALUES(a.id,elegidos)
     ON CONFLICT(acceso) DO UPDATE SET permisos=excluded.permisos,revision=gen_random_uuid()
     RETURNING * INTO f;
     INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
     VALUES(a.org,actor,'mcp_permisos_embarque','configuracion',a.id,'Operaciones de embarque por MCP',
       jsonb_build_object('permisos',elegidos,'revision',f.revision));
   END IF;
 END IF;
 RETURN jsonb_build_object('permisos',ARRAY(SELECT unnest(f.permisos) INTERSECT SELECT unnest(disponibles) ORDER BY 1),
    'disponibles',disponibles,'revision',f.revision);
END $$;
REVOKE ALL ON FUNCTION public.configurar_operaciones_mcp(uuid,text[],uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.configurar_operaciones_mcp(uuid,text[],uuid) TO authenticated;
--> statement-breakpoint

-- Extraer los motores canónicos de 0119 y 0206. Ambos canales usan el mismo cuerpo.
-- En web se siguen leyendo auth.uid(), org_scope() y las reglas de cierre automático.
-- En MCP se inyecta exclusivamente el actor de la conexión verificada, sin sesión ficticia.
DO $extraer$
DECLARE cuerpo text; previo text;
BEGIN
 SELECT prosrc INTO STRICT cuerpo FROM pg_proc WHERE oid=
   'public.aprobar_factura_proveedor(uuid,boolean,text,timestamptz)'::regprocedure;
 IF cardinality(string_to_array(cuerpo,'v_uid uuid := auth.uid();'))<>2 OR
    cardinality(string_to_array(cuerpo,'v_org := public.org_scope();'))<>2
 THEN RAISE EXCEPTION 'MCP_APROBACION_DRIFT'; END IF;
 cuerpo:=replace(cuerpo,'v_uid uuid := auth.uid();','v_uid uuid := p_actor;');
 cuerpo:=replace(cuerpo,'v_org := public.org_scope();','v_org := p_empresa;');
 EXECUTE format('CREATE FUNCTION mcp_privado.aprobar_compra(p_id uuid,p_aprobar boolean,p_motivo text,
    p_expected_updated_at timestamptz,p_actor uuid,p_empresa uuid) RETURNS public.proveedor_facturas
    LANGUAGE plpgsql SET search_path=public,pg_temp AS %L',cuerpo);

 SELECT prosrc INTO STRICT cuerpo FROM pg_proc WHERE oid=
   'public._cerrar_embarque_confirmado(uuid,boolean)'::regprocedure;
 previo:=$antes$NOT public.rls_tenant_scope_ok(v_emb.organization_id)
    OR v_emb.organization_id IS DISTINCT FROM public.org_scope()$antes$;
 IF cardinality(string_to_array(cuerpo,'v_uid uuid := auth.uid();'))<>2
    OR cardinality(string_to_array(cuerpo,'v_automatico boolean := COALESCE('))<>2
    OR cardinality(string_to_array(cuerpo,previo))<>2
 THEN RAISE EXCEPTION 'MCP_CIERRE_DRIFT'; END IF;
 cuerpo:=replace(cuerpo,'v_uid uuid := auth.uid();','v_uid uuid := p_actor;');
 cuerpo:=replace(cuerpo,'v_automatico boolean := COALESCE(',
   'v_automatico boolean := p_org_mcp IS NULL AND COALESCE(');
 cuerpo:=replace(cuerpo,previo,$despues$(p_org_mcp IS NULL AND (NOT public.rls_tenant_scope_ok(v_emb.organization_id)
        OR v_emb.organization_id IS DISTINCT FROM public.org_scope()))
    OR (p_org_mcp IS NOT NULL AND (v_emb.organization_id IS DISTINCT FROM p_org_mcp OR p_forzar))$despues$);
 EXECUTE format('CREATE FUNCTION mcp_privado.cerrar(p_embarque_id uuid,p_forzar boolean,p_actor uuid,p_org_mcp uuid)
    RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS %L',cuerpo);
END $extraer$;
REVOKE ALL ON FUNCTION mcp_privado.aprobar_compra(uuid,boolean,text,timestamptz,uuid,uuid),
 mcp_privado.cerrar(uuid,boolean,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.aprobar_factura_proveedor(p_id uuid,p_aprobar boolean,
 p_motivo text DEFAULT NULL,p_expected_updated_at timestamptz DEFAULT NULL)
RETURNS public.proveedor_facturas LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN mcp_privado.aprobar_compra(p_id,p_aprobar,p_motivo,p_expected_updated_at,auth.uid(),public.org_scope());
END $$;
REVOKE ALL ON FUNCTION public.aprobar_factura_proveedor(uuid,boolean,text,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aprobar_factura_proveedor(uuid,boolean,text,timestamptz) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public._cerrar_embarque_confirmado(p_embarque_id uuid,p_forzar boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN mcp_privado.cerrar(p_embarque_id,p_forzar,auth.uid(),NULL);
END $$;
REVOKE ALL ON FUNCTION public._cerrar_embarque_confirmado(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public._cerrar_embarque_confirmado(uuid,boolean) TO service_role;
--> statement-breakpoint

-- Conservar un único pago ordinario y su movimiento real. Cualquier ajuste, anticipo,
-- pago agrupado u otra forma de compensación requiere revisión específica en Compras.
CREATE FUNCTION mcp_privado.pago_integro(f public.proveedor_facturas) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.pagos_proveedor; m public.bbva_movimientos; saldo numeric;
BEGIN
 SELECT v.saldo INTO saldo FROM public.v_proveedor_facturas_saldo v
   WHERE v.organization_id=f.organization_id AND v.proveedor_factura_id=f.id;
 IF saldo IS DISTINCT FROM 0 OR f.estado<>'Pagada' OR f.total<=0 OR f.subtotal<=0
    OR coalesce(nullif(btrim(f.archivo_pdf_url),''),nullif(btrim(f.archivo_xml_url),'')) IS NULL
    OR EXISTS(SELECT FROM public.proveedor_notas_credito n WHERE n.proveedor_factura_id=f.id
      AND n.estado='Aplicada' AND n.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.anticipos_aplicaciones x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.seguros_embarque x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL)
 THEN RETURN NULL; END IF;
 SELECT * INTO STRICT p FROM public.pagos_proveedor x
   WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL FOR SHARE;
 IF p.organization_id<>f.organization_id OR p.es_ajuste OR p.es_anticipo_aplicado OR p.lote_id IS NOT NULL
    OR p.moneda<>f.moneda OR p.monto<>f.total OR p.monto_en_moneda_factura IS DISTINCT FROM f.total
    OR p.cuenta_bancaria_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO STRICT m FROM public.bbva_movimientos x WHERE x.organization_id=f.organization_id
   AND x.pago_proveedor_id=p.id AND x.deleted_at IS NULL FOR SHARE;
 IF m.cargo<>p.monto OR m.fecha<>p.fecha_pago OR m.cuenta_bancaria_id<>p.cuenta_bancaria_id
    OR m.anticipo_proveedor_id IS NOT NULL OR m.pago_proveedor_lote_id IS NOT NULL
    OR m.estado_conciliacion='Ignorado' THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('pago',p.id,'movimiento',m.id,'fechaPago',p.fecha_pago,'saldo',saldo,
   'selloPago',encode(sha256(convert_to(jsonb_build_array(p,m)::text,'UTF8')),'hex'));
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN NULL;
END $$;

-- Una asignación íntegra no reemplaza las partidas fiscales del comprobante.
CREATE FUNCTION mcp_privado.vista_compra(e public.embarques,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 f public.proveedor_facturas; c public.conceptos_costo; pago jsonb; vinculo uuid;
 costo_id uuid:=(p->>'costo')::uuid; accion text:=p->>'accion'; opciones uuid[]; lineas jsonb;
 cantidad int; base numeric; asignado numeric; impedimentos text[]:='{}'; saldo numeric;
BEGIN
 SELECT * INTO f FROM public.proveedor_facturas x WHERE x.organization_id=e.organization_id
   AND x.id=(p->>'factura')::uuid AND x.embarque_id=e.id AND x.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM r.id FROM public.proveedor_facturas_conceptos r WHERE r.proveedor_factura_id=f.id
   ORDER BY r.id FOR SHARE NOWAIT;
 SELECT array_agg(r.concepto_costo_id ORDER BY r.id) FILTER(WHERE r.concepto_costo_id IS NOT NULL),
   count(*) FILTER(WHERE r.concepto_costo_id IS NULL),
   sum(r.monto*coalesce(nullif(r.cantidad,0),1)) FILTER(WHERE r.concepto_costo_id IS NULL),
   sum(r.monto*coalesce(nullif(r.cantidad,0),1)) FILTER(WHERE r.concepto_costo_id IS NOT NULL),
   jsonb_agg(to_jsonb(r) ORDER BY r.id)
 INTO opciones,cantidad,base,asignado,lineas FROM public.proveedor_facturas_conceptos r
 WHERE r.organization_id=f.organization_id AND r.proveedor_factura_id=f.id;
 IF accion='reaprobar' THEN costo_id:=opciones[1]; END IF;
 SELECT * INTO c FROM public.conceptos_costo x WHERE x.organization_id=e.organization_id
   AND x.id=costo_id AND x.embarque_id=e.id AND x.deleted_at IS NULL FOR UPDATE;
 IF c.id IS NULL AND accion='vincular' THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF c.id IS NULL OR c.proveedor_id IS DISTINCT FROM f.proveedor_id OR c.moneda<>f.moneda
    OR c.monto<>f.subtotal OR c.origen IN ('demoras_auto','ajuste_factura_proveedor')
    OR c.autorizacion_estado<>'no_aplica' OR cantidad=0 OR base IS DISTINCT FROM f.subtotal
    OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.concepto_costo_id=c.id
          AND x.proveedor_factura_id<>f.id)
 THEN impedimentos:=array_append(impedimentos,'vinculo_incompatible'); END IF;
 SELECT r.id INTO vinculo FROM public.proveedor_facturas_conceptos r WHERE r.proveedor_factura_id=f.id
   AND r.organization_id=e.organization_id AND r.concepto_costo_id=c.id ORDER BY r.id LIMIT 1;
 pago:=mcp_privado.pago_integro(f);
 SELECT v.saldo INTO saldo FROM public.v_proveedor_facturas_saldo v
   WHERE v.organization_id=f.organization_id AND v.proveedor_factura_id=f.id;
 IF pago IS NULL THEN impedimentos:=array_append(impedimentos,'revisar_pago_y_soporte'); END IF;
 IF accion='vincular' THEN
   IF vinculo IS NOT NULL AND cardinality(opciones)=1 AND asignado=c.monto THEN
     impedimentos:=array_append(impedimentos,'ya_vinculado');
   ELSIF opciones IS NOT NULL OR c.estado_liquidacion<>'Pendiente' OR f.estado_aprobacion<>'aprobada'
     OR f.aprobada_at IS NULL OR EXISTS(
     SELECT FROM public.conceptos_costo x WHERE x.organization_id=e.organization_id AND x.embarque_id=e.id
       AND x.id<>c.id AND x.proveedor_id=f.proveedor_id AND x.deleted_at IS NULL AND x.moneda=f.moneda
       AND x.monto=f.subtotal AND x.estado_liquidacion='Pendiente'
       AND NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos r WHERE r.concepto_costo_id=x.id))
     OR EXISTS(SELECT FROM public.proveedor_facturas x WHERE x.organization_id=e.organization_id
       AND x.embarque_id=e.id AND x.id<>f.id AND x.deleted_at IS NULL AND x.estado='Pagada'
       AND x.proveedor_id=f.proveedor_id AND x.moneda=f.moneda AND x.subtotal=f.subtotal
       AND NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos r
          WHERE r.proveedor_factura_id=x.id AND r.concepto_costo_id IS NOT NULL))
   THEN impedimentos:=array_append(impedimentos,'asignacion_ambigua'); END IF;
 ELSE
   IF f.estado_aprobacion='aprobada' THEN impedimentos:=array_append(impedimentos,'ya_aprobada');
   ELSIF f.estado_aprobacion<>'pendiente' OR vinculo IS NULL OR cardinality(opciones) IS DISTINCT FROM 1
     OR asignado IS DISTINCT FROM f.subtotal OR c.estado_liquidacion<>'Pagado'
     -- La asignación y su respaldo deben haberse escrito juntos, después del pago.
     OR NOT EXISTS (SELECT FROM public.bitacora_actividad b
       JOIN public.proveedor_facturas_conceptos l ON l.organization_id=b.organization_id
         AND l.proveedor_factura_id=f.id AND l.id=vinculo AND l.xmin=b.xmin
       JOIN public.proveedor_facturas actual ON actual.organization_id=b.organization_id AND actual.id=f.id
       JOIN public.pagos_proveedor pp ON pp.organization_id=b.organization_id
         AND pp.id=(pago->>'pago')::uuid AND pp.proveedor_factura_id=f.id AND pp.created_at<=l.created_at
       WHERE b.organization_id=e.organization_id
       AND b.entidad_id=f.id AND b.accion='vincular_factura_conceptos_costo'
       -- Una edición posterior puede volver a dejar la compra pendiente por otro motivo.
       -- Sólo para vínculos históricos sin versión, exigir la misma transacción en las tres filas.
       AND CASE WHEN b.detalles?'version_factura_utc'
         THEN b.detalles->'version_factura_utc'=to_jsonb(f.updated_at AT TIME ZONE 'UTC')
         ELSE b.fuente_evento IS NULL AND actual.xmin=b.xmin END
       AND b.detalles->>'vinculo_id'=vinculo::text AND b.detalles->>'concepto_costo_id'=c.id::text
       AND b.detalles->>'pago_existente'=pago->>'pago' AND b.detalles->>'aprobada_at_anterior' IS NOT NULL)
   THEN impedimentos:=array_append(impedimentos,'correccion_sin_verificar'); END IF;
   IF cardinality(impedimentos)=0 THEN PERFORM public._cxp_validar_aprobacion(f.id,NULL); END IF;
 END IF;
 IF e.estado IN ('Borrador','Cotización','Cancelado','Cerrado') THEN
   impedimentos:=array_append(impedimentos,'embarque_no_abierto');
 END IF;
 RETURN jsonb_build_object('factura',f.id,'folioInterno',f.folio_interno,'proveedor',f.proveedor_id,
   'aprobacion',f.estado_aprobacion,'moneda',f.moneda,'total',f.total,'subtotal',f.subtotal,'saldo',saldo,
   'costo',c.id,'vinculo',vinculo,'partidas',cantidad,'bloqueos',impedimentos,
   'sello',encode(sha256(convert_to(jsonb_build_array(e,f,c,lineas,pago)::text,'UTF8')),'hex'))
   || coalesce(pago-'selloPago','{}');
END $$;
--> statement-breakpoint

-- Al fijar una comisión los triggers consultan la empresa del cliente de la factura,
-- que puede diferir del cliente del embarque. Las filas se bloquean por id estable.
CREATE FUNCTION mcp_privado.sello_empresas(p_org uuid,p_embarque uuid) RETURNS text
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE clientes uuid[]; brokers uuid[]; empresas jsonb; agentes jsonb;
BEGIN
 SELECT ARRAY(
   SELECT e.cliente_id FROM public.embarques e WHERE e.organization_id=p_org AND e.id=p_embarque
   UNION
   SELECT f.cliente_id FROM public.facturas f WHERE f.organization_id=p_org
     AND (f.embarque_id=p_embarque OR EXISTS(SELECT FROM public.conceptos_factura l
        WHERE l.organization_id=p_org AND l.embarque_id=p_embarque AND l.factura_id=f.id AND l.deleted_at IS NULL)
       OR EXISTS(SELECT FROM public.comisiones_devengadas c
        WHERE c.organization_id=p_org AND c.embarque_id=p_embarque AND c.factura_id=f.id))
 ) INTO clientes;
 SELECT array_agg(x.broker_id),jsonb_agg(to_jsonb(x) ORDER BY x.id) INTO brokers,empresas
 FROM (SELECT id,cliente_id,broker_id,deleted_at,created_at,updated_at,xmin::text tx FROM public.crm_empresas
   WHERE organization_id=p_org AND cliente_id=ANY(clientes) ORDER BY id FOR SHARE NOWAIT) x;
 SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) INTO agentes
 FROM (SELECT id,activo,comision_pct,comision_kam_pct,updated_at,xmin::text tx FROM public.crm_brokers
   WHERE organization_id=p_org AND id=ANY(brokers) ORDER BY id FOR SHARE NOWAIT) x;
 RETURN encode(sha256(convert_to(jsonb_build_array(empresas,agentes)::text,'UTF8')),'hex');
END $$;

-- Bloquear las dependencias del cierre y sellar sus versiones. Sólo se persiste
-- el resumen criptográfico, nunca datos libres de archivos, banco o márgenes.
CREATE FUNCTION mcp_privado.detalle_cierre(e public.embarques) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE compras uuid[]; ventas uuid[]; pagos uuid[]; pendientes int; versionado jsonb:='{}';
        elemento record; ids uuid[]; versiones text; comisiones uuid[]; externos uuid[];
BEGIN
 -- Como en validar_cierre_embarque, la cabecera sólo decide si no existen asignaciones positivas.
 SELECT coalesce(array_agg(f.id),'{}'),count(*) FILTER(WHERE f.estado='Pagada' AND f.estado_aprobacion<>'aprobada')
 INTO compras,pendientes FROM public.proveedor_facturas f
 WHERE f.organization_id=e.organization_id AND f.deleted_at IS NULL AND f.estado<>'Cancelada'
    AND coalesce((SELECT bool_or(c.embarque_id=e.id) FROM public.proveedor_facturas_conceptos l
      JOIN public.conceptos_costo c ON c.id=l.concepto_costo_id AND c.organization_id=e.organization_id
      WHERE c.deleted_at IS NULL AND c.origen<>'ajuste_factura_proveedor'
        AND l.organization_id=e.organization_id AND l.proveedor_factura_id=f.id AND l.monto>0
        AND l.monto*coalesce(nullif(l.cantidad,0),1)>0),f.embarque_id=e.id);
 -- Los totales de cierre también dependen de la cabecera cuando el costo se asignó
 -- a otro expediente. Sellar esas versiones sin sumar pendientes al expediente actual.
 compras:=compras||ARRAY(SELECT f.id FROM public.proveedor_facturas f
   WHERE f.organization_id=e.organization_id AND f.embarque_id=e.id AND f.deleted_at IS NULL
     AND f.estado<>'Cancelada' AND NOT f.id=ANY(compras));
 SELECT coalesce(array_agg(f.id),'{}') INTO ventas FROM public.facturas f
 WHERE f.organization_id=e.organization_id AND f.deleted_at IS NULL AND
    (f.embarque_id=e.id OR EXISTS(SELECT FROM public.conceptos_factura l
      WHERE l.factura_id=f.id AND l.organization_id=e.organization_id AND l.embarque_id=e.id AND l.deleted_at IS NULL));
 -- La comisión externa se identifica por la interna, aunque falte su embarque_id.
 -- Bloquear los padres impide crear otro renglón hijo mientras se decide.
 pagos:=ARRAY(SELECT p.id FROM public.pagos_factura p
   WHERE p.organization_id=e.organization_id AND p.factura_id=ANY(ventas) ORDER BY p.id FOR UPDATE NOWAIT);
 comisiones:=ARRAY(SELECT c.id FROM public.comisiones_devengadas c WHERE c.organization_id=e.organization_id
   AND (c.embarque_id=e.id OR c.pago_factura_id=ANY(pagos)) ORDER BY c.id FOR UPDATE NOWAIT);
 SELECT array_agg(x.broker_id),jsonb_build_object('comisiones_broker',jsonb_agg(to_jsonb(x) ORDER BY x.id))
 INTO externos,versionado FROM (SELECT b.*,b.xmin::text tx FROM public.comisiones_broker b
   WHERE b.organization_id=e.organization_id AND b.comision_devengada_id=ANY(comisiones)
   ORDER BY b.id FOR SHARE NOWAIT) x;
 -- Los nombres de tabla y columna provienen exclusivamente de esta lista fija.
 FOR elemento IN SELECT * FROM (VALUES
    ('clientes','id',ARRAY[e.cliente_id]),('conceptos_costo','embarque_id',ARRAY[e.id]),
    ('conceptos_venta','embarque_id',ARRAY[e.id]),('documentos_embarque','embarque_id',ARRAY[e.id]),
    ('embarque_contenedores','embarque_id',ARRAY[e.id]),('embarque_facturas_entrantes','embarque_id',ARRAY[e.id]),
    ('proformas','embarque_id',ARRAY[e.id]),('seguros_embarque','embarque_id',ARRAY[e.id]),
    ('proveedor_facturas','id',compras),('proveedor_facturas_conceptos','proveedor_factura_id',compras),
    ('pagos_proveedor','proveedor_factura_id',compras),('proveedor_notas_credito','proveedor_factura_id',compras),
    ('anticipos_aplicaciones','proveedor_factura_id',compras),
    ('facturas','id',ventas),('conceptos_factura','factura_id',ventas),('pagos_factura','factura_id',ventas),
    ('factura_notas_credito','factura_id',ventas),('comisiones_devengadas','id',comisiones),
    ('crm_brokers','id',externos),
    ('comisiones_recalculo_pendiente','pago_factura_id',pagos)
 ) x(tabla,campo,claves)
 LOOP
   ids:=elemento.claves;
   EXECUTE format('SELECT string_agg(v.id::text||v.tx||coalesce(v.updated_at::text,''''),'','' ORDER BY v.id) FROM
     (SELECT id,xmin::text tx,updated_at FROM public.%I WHERE organization_id=$1 AND %I=ANY($2)
       ORDER BY id FOR SHARE NOWAIT) v',elemento.tabla,elemento.campo)
   INTO versiones USING e.organization_id,ids;
   versionado:=versionado||jsonb_build_object(elemento.tabla,versiones);
 END LOOP;
 RETURN jsonb_build_object('pendientes',pendientes,'versiones',versionado);
END $$;

CREATE FUNCTION mcp_privado.vista_cierre(e public.embarques) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE impedimentos text[]:='{}'; validacion jsonb; detalle jsonb; saldos jsonb;
BEGIN
 IF e.estado NOT IN ('Por liquidar','EIR','Entregado') THEN
   impedimentos:=ARRAY[CASE WHEN e.estado='Cerrado' THEN 'ya_cerrado' ELSE 'estado_no_admitido' END];
 ELSE
   detalle:=mcp_privado.detalle_cierre(e);
   validacion:=public.validar_cierre_embarque(e.id);
   SELECT ARRAY(SELECT t->>'regla' FROM jsonb_array_elements(validacion->'checks') t
     WHERE t->>'ok' IS DISTINCT FROM 'true' ORDER BY 1) INTO impedimentos;
   IF validacion->>'puede_cerrar' IS DISTINCT FROM 'true' AND cardinality(impedimentos)=0 THEN
     impedimentos:=array_append(impedimentos,'validacion_incompleta');
   END IF;
   IF (detalle->>'pendientes')::int>0 THEN
     impedimentos:=array_append(impedimentos,'reaprobacion_pendiente');
   END IF;
   SELECT jsonb_object_agg(t->>'regla',t#>'{detalle,por_moneda}')
   INTO saldos FROM jsonb_array_elements(validacion->'checks') t WHERE t->>'regla' IN ('cxp_pagada','cxc_cobrada');
 END IF;
 RETURN jsonb_build_object('bloqueos',impedimentos,'saldos',coalesce(saldos,'{}'),
   'bloqueaEdicion',true,'fijaComisiones',true,
   'sello',jsonb_build_object(
     'empresas',mcp_privado.sello_empresas(e.organization_id,e.id),
     'expediente',encode(sha256(convert_to(jsonb_build_array(e,detalle,validacion)::text,'UTF8')),'hex')));
END $$;

CREATE FUNCTION mcp_privado.vista_operacion(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.embarques; obs jsonb; v jsonb; empresa text; accion text:=p->>'accion';
BEGIN
 SELECT * INTO e FROM public.embarques x WHERE x.id=(p->>'embarque')::uuid
   AND x.organization_id=a.org AND x.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT nombre INTO empresa FROM public.organizations WHERE id=a.org;
 v:=CASE WHEN accion='cerrar' THEN mcp_privado.vista_cierre(e)
    ELSE mcp_privado.vista_compra(e,p) END;
 obs:=mcp_privado.observaciones_embarque(a.org,e.id,true);
 RETURN v||jsonb_build_object('accion',accion,'embarque',e.id,'expediente',e.expediente,
   'estadoEmbarque',e.estado,'empresa',empresa,'perfil',a.perfil->>'rol',
   'observaciones',obs->'avisos','contenedores',obs->'contenedores','sinComprobar',obs->'sinComprobar',
   'elegible',coalesce(v->'bloqueos'='[]' AND (accion<>'cerrar' OR obs->'sinComprobar'='[]'),false));
END $$;
--> statement-breakpoint

CREATE FUNCTION mcp_privado.estado_operacion(s mcp_privado.operaciones_embarque,actual uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN s.acuse IS NOT NULL THEN 'registrada'
   WHEN s.facultad IS DISTINCT FROM actual THEN 'desactualizada'
   WHEN s.vence<=statement_timestamp() THEN 'vencida'
   WHEN s.vista->>'elegible' IS DISTINCT FROM 'true' THEN 'devuelta'
   ELSE 'pendiente' END
$$;

CREATE FUNCTION mcp_privado.listar_operaciones(a public.mcp_accesos,p jsonb,rev uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE filas jsonb;
BEGIN
 IF (mcp_privado.contexto(a)->'lecturas' ? 'lc_mis_solicitudes') IS NOT TRUE THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p->>'familia' IS DISTINCT FROM 'operativa' OR
    p-ARRAY['familia','inicio','fin','estado','cursor','embarque','factura']<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF p?'inicio' OR p?'fin' THEN PERFORM mcp_privado.rango(p); END IF;
 WITH propias AS (
   SELECT s.*,mcp_privado.estado_operacion(s,rev) estado FROM mcp_privado.operaciones_embarque s
   WHERE s.acceso=a.id AND s.org=a.org AND s.persona=a.persona
     AND (NOT p?'embarque' OR s.vista->>'embarque'=p->>'embarque')
     AND (NOT p?'factura' OR s.vista->>'factura'=p->>'factura')
     AND (NOT p?'inicio' OR (s.creada AT TIME ZONE 'America/Mexico_City')::date
       BETWEEN (p->>'inicio')::date AND (p->>'fin')::date)
 )
 SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'creada',creada,'vence',vence,
    'familia','operativa','estado',estado,'accion',vista->'accion','embarque',vista->'embarque',
    'expediente',vista->'expediente','factura',vista->'factura','acuse',CASE WHEN acuse IS NOT NULL THEN id END,
    'porVencer',estado='pendiente' AND vence<=statement_timestamp()+interval '10 minutes'))
    ORDER BY (estado='pendiente') DESC,creada DESC,id)
 INTO filas FROM propias WHERE NOT p?'estado' OR estado=p->>'estado';
 RETURN mcp_privado.pagina(a,'lc_mis_solicitudes',p,filas,'{}',50);
END $$;

CREATE FUNCTION mcp_privado.preparar_operacion(a public.mcp_accesos,p jsonb,rev uuid)
RETURNS mcp_privado.operaciones_embarque LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 clave_req uuid:=(p->>'clave')::uuid; accion text:=p->>'accion'; s mcp_privado.operaciones_embarque;
 vista jsonb; version text; ahora timestamptz;
BEGIN
 IF clave_req IS NULL OR NOT p?'embarque' OR jsonb_typeof(p->'motivo') IS DISTINCT FROM 'string'
    OR length(btrim(p->>'motivo')) NOT BETWEEN 20 AND 400
    OR accion IS NULL OR accion NOT IN ('cerrar','vincular','reaprobar')
    OR (p?'factura')<>(accion<>'cerrar') OR (p?'costo')<>(accion='vincular')
    OR p-ARRAY['clave','accion','embarque','factura','costo','motivo']<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('operacion:'||a.persona||clave_req,0));
 SELECT * INTO s FROM mcp_privado.operaciones_embarque x WHERE x.org=a.org AND x.persona=a.persona
   AND x.clave=clave_req FOR SHARE;
 IF FOUND THEN
   IF s.acceso<>a.id OR s.datos IS DISTINCT FROM p THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   RETURN s;
 END IF;
 vista:=mcp_privado.vista_operacion(a,p);
 ahora:=clock_timestamp();
 IF ahora>=a.vence THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 version:=encode(sha256(convert_to(jsonb_build_array(a.id,rev,p,vista)::text,'UTF8')),'hex');
 INSERT INTO mcp_privado.operaciones_embarque(acceso,org,persona,clave,facultad,datos,vista,revision,creada,vence)
 VALUES(a.id,a.org,a.persona,clave_req,rev,p,vista,version,ahora,least(a.vence,ahora+interval '30 minutes'))
 RETURNING * INTO s;
 RETURN s;
END $$;
--> statement-breakpoint

CREATE FUNCTION mcp_privado.aplicar_compra(s mcp_privado.operaciones_embarque) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 anterior public.proveedor_facturas; posterior public.proveedor_facturas;
 asignacion uuid:=(s.vista->>'vinculo')::uuid; cc uuid:=(s.vista->>'costo')::uuid;
 firma jsonb; filas jsonb;
BEGIN
 SELECT * INTO STRICT anterior FROM public.proveedor_facturas x
 WHERE x.id=(s.vista->>'factura')::uuid AND x.organization_id=s.org FOR UPDATE;
 firma:=mcp_privado.pago_integro(anterior);
 SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) INTO filas FROM public.proveedor_facturas_conceptos l
 WHERE l.organization_id=s.org AND l.proveedor_factura_id=anterior.id AND l.concepto_costo_id IS NULL;
 IF s.datos->>'accion'='vincular' THEN
   INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,
     descripcion,cantidad,monto)
   SELECT s.org,anterior.id,c.id,c.concepto,1,c.monto FROM public.conceptos_costo c
     WHERE c.id=cc AND c.organization_id=s.org AND c.embarque_id=anterior.embarque_id
   RETURNING id INTO STRICT asignacion;
   PERFORM public._cxp_validar_aprobacion(anterior.id,NULL);
 ELSE
   PERFORM mcp_privado.aprobar_compra(anterior.id,true,NULL,anterior.updated_at,s.persona,s.org);
 END IF;
 SELECT * INTO STRICT posterior FROM public.proveedor_facturas x
 WHERE x.id=anterior.id AND x.organization_id=s.org;
 IF firma IS NULL OR firma IS DISTINCT FROM mcp_privado.pago_integro(posterior)
    OR posterior.estado_aprobacion::text IS DISTINCT FROM
       (CASE WHEN s.datos->>'accion'='vincular' THEN 'pendiente' ELSE 'aprobada' END)
    OR ROW(posterior.embarque_id,posterior.moneda,posterior.subtotal,posterior.iva,posterior.ieps,
       posterior.retenciones,posterior.total) IS DISTINCT FROM ROW(anterior.embarque_id,anterior.moneda,
       anterior.subtotal,anterior.iva,anterior.ieps,anterior.retenciones,anterior.total)
    OR filas IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM public.proveedor_facturas_conceptos l
       WHERE l.organization_id=s.org AND l.proveedor_factura_id=anterior.id AND l.concepto_costo_id IS NULL)
    OR NOT EXISTS(SELECT FROM public.conceptos_costo c JOIN public.proveedor_facturas_conceptos l
        ON l.concepto_costo_id=c.id AND l.organization_id=s.org AND l.proveedor_factura_id=anterior.id
       WHERE c.organization_id=s.org AND c.id=cc AND c.estado_liquidacion='Pagado' AND l.id=asignacion)
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 IF s.datos->>'accion'='vincular' THEN
   -- El trigger de conceptos ya movió la aprobación a pendiente y versionó la cabecera.
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles,fuente_evento)
   VALUES(s.org,s.persona,'vincular_factura_conceptos_costo','cxp',anterior.id,anterior.folio_interno,
     jsonb_build_object('solicitud',s.id,'vinculo_id',asignacion,'concepto_costo_id',cc,
       'version_factura_utc',posterior.updated_at AT TIME ZONE 'UTC',
       'pago_existente',firma->'pago','aprobada_at_anterior',anterior.aprobada_at,
       'aprobacion_anterior_id',anterior.aprobada_por,'importe',anterior.subtotal,'moneda',anterior.moneda,
       'expediente',s.vista->'expediente','total',anterior.total,'motivo',s.datos->'motivo'),'mcp_operacion_embarque');
 END IF;
 RETURN (firma-'selloPago')||jsonb_build_object('factura',anterior.id,'vinculo',asignacion,'costo',cc,
   'aprobacion',posterior.estado_aprobacion,'pagos',1,'movimientos',1);
END $$;

CREATE FUNCTION mcp_privado.decidir_operacion(a public.mcp_accesos,s mcp_privado.operaciones_embarque,
  accion text,p jsonb,rev uuid) RETURNS mcp_privado.operaciones_embarque
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE recibo jsonb; cierre jsonb; embarque_id uuid:=(s.vista->>'embarque')::uuid; final text;
BEGIN
 IF accion IS DISTINCT FROM s.datos->>'accion' OR p->>'revision' IS DISTINCT FROM s.revision
    OR p-ARRAY['id','revision','autorizacion']<>'{}'
    OR p->>'autorizacion' IS DISTINCT FROM (CASE accion
      WHEN 'vincular' THEN 'VINCULAR COSTO' WHEN 'cerrar' THEN 'CERRAR EMBARQUE'
      WHEN 'reaprobar' THEN 'REAPROBAR FACTURA' END)
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 IF s.acuse IS NOT NULL THEN RETURN s; END IF;
 IF mcp_privado.estado_operacion(s,rev)<>'pendiente' OR s.vista IS DISTINCT FROM mcp_privado.vista_operacion(a,s.datos)
   OR least(a.vence,s.vence)<=clock_timestamp() OR mcp_privado.activa(a) IS NOT TRUE
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 IF accion='cerrar' THEN
   cierre:=mcp_privado.cerrar(embarque_id,false,s.persona,s.org);
   -- Una empresa nueva aún no existía para bloquearla. Si apareció mientras los
   -- triggers fijaban las comisiones, revertir también el cierre y su bitácora.
   IF cierre->>'ok' IS DISTINCT FROM 'true' OR cierre->>'forzado_admin' IS DISTINCT FROM 'false'
     OR mcp_privado.sello_empresas(s.org,embarque_id) IS DISTINCT FROM s.vista#>>'{sello,empresas}'
     OR cierre->>'automatico' IS DISTINCT FROM 'false' OR cierre#>>'{snapshot,cerrado_por}' IS DISTINCT FROM s.persona::text
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   recibo:=jsonb_build_object('comisionesRecalculadas',cierre->'comisiones_recalculadas');
 ELSE
   recibo:=mcp_privado.aplicar_compra(s);
 END IF;
 SELECT x.estado::text INTO STRICT final FROM public.embarques x
 WHERE x.id=embarque_id AND x.organization_id=s.org AND x.deleted_at IS NULL;
 IF (accion='cerrar')<>(final='Cerrado') THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 recibo:=recibo||jsonb_build_object('id',s.id,'accion',accion,'registrada',clock_timestamp(),'canal','mcp',
  'embarque',embarque_id,'expediente',s.vista->'expediente','estadoEmbarque',final,'observaciones',s.vista->'observaciones');
 UPDATE mcp_privado.operaciones_embarque x SET acuse=recibo WHERE x.id=s.id AND x.acuse IS NULL
 RETURNING * INTO STRICT s;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles,fuente_evento)
 VALUES(s.org,s.persona,'mcp_'||accion,'embarques',embarque_id,s.vista->>'expediente',
   jsonb_build_object('acceso',s.acceso,'revision',s.revision,'motivo',s.datos->'motivo',
      'anterior',s.vista-'sello','acuse',recibo),'mcp_operacion_embarque');
 RETURN s;
END $$;
REVOKE ALL ON FUNCTION mcp_privado.sello_empresas(uuid,uuid),mcp_privado.pago_integro(public.proveedor_facturas),
 mcp_privado.vista_compra(public.embarques,jsonb),mcp_privado.detalle_cierre(public.embarques),
 mcp_privado.vista_cierre(public.embarques),mcp_privado.vista_operacion(public.mcp_accesos,jsonb),
 mcp_privado.estado_operacion(mcp_privado.operaciones_embarque,uuid),
 mcp_privado.listar_operaciones(public.mcp_accesos,jsonb,uuid),
 mcp_privado.preparar_operacion(public.mcp_accesos,jsonb,uuid),
 mcp_privado.aplicar_compra(mcp_privado.operaciones_embarque),
 mcp_privado.decidir_operacion(public.mcp_accesos,mcp_privado.operaciones_embarque,text,jsonb,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

-- La Edge sólo admite cuenta de servicio, después de verificar clave u OAuth
-- y el consentimiento del cliente. Ninguna herramienta acepta la identidad como argumento.
CREATE FUNCTION public.mcp_operacion_embarque(p_huella text,p_perfil uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.mcp_accesos; f mcp_privado.facultades_embarque; s mcp_privado.operaciones_embarque;
 habilitadas text[]; disponibles text[]; estado text; cuota jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR num_nonnulls(p_huella,p_perfil)<>1 THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p_perfil IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.modo='clave'
     AND NOT EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=k.id) FOR SHARE;
 ELSE
   SELECT k.* INTO a FROM public.mcp_accesos k JOIN public.mcp_oauth_accesos o ON o.acceso=k.id
     WHERE k.id=p_perfil FOR SHARE OF k,o;
 END IF;
 disponibles:=mcp_privado.disponibles_embarque(a);
 SELECT * INTO f FROM mcp_privado.facultades_embarque WHERE acceso=a.id FOR SHARE;
 habilitadas:=ARRAY(SELECT unnest(f.permisos) INTERSECT SELECT unnest(disponibles) ORDER BY 1);
 IF p_accion='contexto' THEN RETURN jsonb_build_object('permisos',habilitadas); END IF;
 IF cardinality(disponibles)=0 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>4096
    OR jsonb_strip_nulls(p_datos) IS DISTINCT FROM p_datos
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
 IF cuota->>'ok' IS DISTINCT FROM 'true' THEN RETURN '{"error":"MCP_LIMITE"}'; END IF;
 IF p_accion='listado' THEN RETURN mcp_privado.listar_operaciones(a,p_datos,f.revision); END IF;
 IF p_accion='preparar' AND p_datos->>'accion'=ANY(habilitadas) THEN
   s:=mcp_privado.preparar_operacion(a,p_datos,f.revision);
 ELSIF p_accion='estado' OR p_accion=ANY(habilitadas) THEN
   SELECT * INTO s FROM mcp_privado.operaciones_embarque x WHERE x.id=(p_datos->>'id')::uuid
      AND x.acceso=a.id AND x.org=a.org AND x.persona=a.persona FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF p_accion<>'estado' THEN
     s:=mcp_privado.decidir_operacion(a,s,p_accion,p_datos,f.revision);
   ELSIF p_datos-ARRAY['id','familia']<>'{}' OR coalesce(p_datos->>'familia','operativa')<>'operativa' THEN
     RAISE EXCEPTION 'MCP_DATOS';
   END IF;
 ELSE RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 estado:=mcp_privado.estado_operacion(s,f.revision);
 RETURN (s.vista-'sello')||jsonb_strip_nulls(jsonb_build_object('id',s.id,'familia','operativa','estado',estado,
    'elegible',estado='pendiente','creada',s.creada,'vence',s.vence,'revision',s.revision,'acuse',s.acuse));
END $$;
REVOKE ALL ON FUNCTION public.mcp_operacion_embarque(text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_operacion_embarque(text,uuid,text,jsonb) TO service_role;
