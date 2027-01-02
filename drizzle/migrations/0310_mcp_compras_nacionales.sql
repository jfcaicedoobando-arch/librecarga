-- Una compra nacional manual con un costo existente. La inferencia remite
-- al BL del expediente y nunca se presenta como factura fiscal ni adjunto.
CREATE FUNCTION mcp_privado.vista_captura(e public.embarques,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 accion text:=p->>'accion'; base text[]:=ARRAY['accion','clave','embarque','motivo'];
 campos text[]:=ARRAY['proveedor','categoria','costo','moneda','fecha','tipoCambio','referencia','cantidad','unitario','soporte','origen'];
 captura mcp_privado.operaciones_embarque; f public.proveedor_facturas; l public.proveedor_facturas_conceptos;
 prov public.proveedores; c public.conceptos_costo; cat public.presupuesto_categorias;
 datos jsonb; detalle jsonb; soporte text; huella text; fecha date; importe numeric; saldo_actual numeric; bloqueos text[]:='{}';
BEGIN
 IF accion IS NULL OR accion NOT IN ('capturar_nacional','aprobar_inicial') OR NOT p ?& base
    OR jsonb_typeof(p->'motivo') IS DISTINCT FROM 'string' OR length(btrim(p->>'motivo')) NOT BETWEEN 20 AND 400
    OR (p->>'clave')::uuid IS NULL OR jsonb_strip_nulls(p) IS DISTINCT FROM p
    OR (p->>'embarque')::uuid IS DISTINCT FROM e.id OR e.deleted_at IS NOT NULL
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF accion='capturar_nacional' THEN
   IF NOT p ?& campos OR p-base-campos<>'{}'
     OR EXISTS(SELECT FROM jsonb_each(p-'cantidad') x WHERE jsonb_typeof(x.value)<>'string')
     OR jsonb_typeof(p->'cantidad')<>'number' OR p->>'cantidad'!~'^[1-9][0-9]{0,8}$'
     OR p->>'unitario'!~'^(0|[1-9][0-9]{0,9})([.][0-9]{1,2})?$'
     OR p->>'tipoCambio'!~'^(0|[1-9][0-9]{0,3})([.][0-9]{1,4})?$'
     OR p->>'fecha'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR p->>'moneda' NOT IN ('USD','MXN')
     OR p->>'referencia'!~'^[A-Za-z0-9_./#-]{1,64}$' OR p->>'referencia' LIKE '%//%'
     OR p->>'origen' NOT IN ('inferencia','documento') OR p->>'soporte'!~'^[A-Za-z0-9_./#-]{1,64}$'
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   datos:=p;
 ELSE
   IF NOT p?'factura' OR p-base-'factura'<>'{}' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT * INTO f FROM public.proveedor_facturas x WHERE x.organization_id=e.organization_id
      AND x.id=(p->>'factura')::uuid AND x.embarque_id=e.id AND x.deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   -- La revisión inicial sólo corresponde al alta exacta de este flujo.
   SELECT * INTO captura FROM mcp_privado.operaciones_embarque x WHERE x.org=e.organization_id
     AND x.datos->>'accion'='capturar_nacional' AND x.datos->>'embarque'=e.id::text
     AND x.acuse->>'factura'=f.id::text AND x.acuse->>'aprobacion'='pendiente' FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   datos:=captura.datos;
   -- Si la compra ya cambió, mostrar su saldo real también en la vista bloqueada.
   SELECT x.saldo INTO saldo_actual FROM public.v_proveedor_facturas_saldo x
     WHERE x.organization_id=e.organization_id AND x.proveedor_factura_id=f.id;
   SELECT * INTO l FROM public.proveedor_facturas_conceptos x WHERE x.id=(captura.acuse->>'vinculo')::uuid
     AND x.proveedor_factura_id=f.id AND x.organization_id=e.organization_id FOR UPDATE;
   IF NOT FOUND OR f.estado_aprobacion<>'pendiente' OR f.estado<>'Vigente'
      OR f.aprobada_at IS NOT NULL OR f.aprobada_por IS NOT NULL OR f.aprobacion_heredada
      OR f.uuid_fiscal IS NOT NULL OR f.archivo_xml_url IS NOT NULL OR f.origen_carga<>'manual'
      OR captura.acuse->>'versionCaptura' IS DISTINCT FROM encode(sha256(convert_to(jsonb_build_array(f,l)::text,'UTF8')),'hex')
      OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.proveedor_factura_id=f.id AND x.id<>l.id)
      OR EXISTS(SELECT FROM public.pagos_proveedor x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL)
      OR EXISTS(SELECT FROM public.proveedor_notas_credito x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL)
      OR EXISTS(SELECT FROM public.anticipos_aplicaciones x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL)
      OR saldo_actual IS DISTINCT FROM f.total
   THEN bloqueos:=array_append(bloqueos,'captura_modificada'); END IF;
 END IF;
 SELECT * INTO prov FROM public.proveedores x WHERE x.organization_id=e.organization_id
    AND x.id=(datos->>'proveedor')::uuid AND x.deleted_at IS NULL FOR SHARE;
 SELECT * INTO cat FROM public.presupuesto_categorias x WHERE x.organization_id=e.organization_id
    AND x.id=(datos->>'categoria')::uuid FOR SHARE;
 SELECT * INTO c FROM public.conceptos_costo x WHERE x.organization_id=e.organization_id AND x.embarque_id=e.id
    AND x.id=(datos->>'costo')::uuid AND x.deleted_at IS NULL FOR UPDATE;
 IF prov.id IS NULL OR cat.id IS NULL OR c.id IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF prov.estado_alta IS DISTINCT FROM 'aprobado' OR prov.origen_proveedor IS DISTINCT FROM 'Nacional'
 THEN bloqueos:=array_append(bloqueos,'proveedor_incompatible'); END IF;
 IF cat.activa IS NOT TRUE THEN bloqueos:=array_append(bloqueos,'categoria_inactiva'); END IF;
 IF e.estado IN ('Borrador','Cotización','Cancelado','Cerrado') THEN bloqueos:=array_append(bloqueos,'embarque_no_abierto'); END IF;
 fecha:=(datos->>'fecha')::date;
 IF fecha<=public.cierre_periodo_fecha(e.organization_id) THEN bloqueos:=array_append(bloqueos,'periodo_cerrado'); END IF;
 IF fecha>public.fecha_negocio_mx() THEN bloqueos:=array_append(bloqueos,'fecha_futura'); END IF;
 PERFORM 1 FROM public.lp_connections x WHERE x.org=e.organization_id AND x.state='paused'
    AND x.conciliacion_2027 AND x.history_month IS NULL AND NOT x.suspended AND NOT x.remote_suspended FOR SHARE NOWAIT;
 IF NOT FOUND THEN bloqueos:=array_append(bloqueos,'pausa_requerida'); END IF;
 importe:=(datos->>'cantidad')::int*(datos->>'unitario')::numeric;
 IF importe<=0 OR importe<>c.monto OR c.moneda::text IS DISTINCT FROM datos->>'moneda'
    OR (datos->>'tipoCambio')::numeric<=0 OR (datos->>'moneda'='MXN' AND (datos->>'tipoCambio')::numeric<>1)
    OR c.proveedor_id IS DISTINCT FROM prov.id OR c.estado_liquidacion<>'Pendiente'
    OR c.origen IN ('demoras_auto','ajuste_factura_proveedor') OR c.autorizacion_estado<>'no_aplica'
    OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.concepto_costo_id=c.id AND x.id IS DISTINCT FROM l.id)
 THEN bloqueos:=array_append(bloqueos,'costo_incompatible'); END IF;
 IF EXISTS(SELECT FROM public.proveedor_facturas x WHERE x.organization_id=e.organization_id
     AND x.proveedor_id=prov.id AND x.id IS DISTINCT FROM f.id AND x.deleted_at IS NULL AND x.estado<>'Cancelada'
     AND (upper(btrim(x.folio_proveedor))=upper(datos->>'referencia')
       OR (x.embarque_id=e.id AND x.moneda=c.moneda AND x.fecha_emision=fecha AND x.total=importe)))
 THEN bloqueos:=array_append(bloqueos,'posible_duplicado'); END IF;
 IF EXISTS(SELECT FROM public.embarque_facturas_entrantes x WHERE x.organization_id=e.organization_id
    AND x.embarque_id=e.id AND x.proveedor_id=prov.id AND x.deleted_at IS NULL AND x.estado='por_capturar'
    AND (upper(btrim(coalesce(x.folio_serie,x.folio_detectado)))=upper(datos->>'referencia')
      OR (x.total_detectado=importe AND x.moneda_detectada=datos->>'moneda')
      OR (x.monto_declarado=importe AND x.moneda_declarada=datos->>'moneda')))
 THEN bloqueos:=array_append(bloqueos,'revisar_buzon'); END IF;
 soporte:=datos->>'soporte';
 IF datos->>'origen'='inferencia' THEN
   IF soporte=e.bl_master OR soporte=e.bl_house THEN huella:=soporte; END IF;
 ELSE
   PERFORM 1 FROM public.documentos_embarque d JOIN storage.objects o ON o.name=d.archivo AND o.bucket_id='documentos'
     WHERE d.id=soporte::uuid AND d.organization_id=e.organization_id AND d.embarque_id=e.id
      AND d.deleted_at IS NULL FOR SHARE OF d,o NOWAIT;
   IF FOUND THEN huella:=public._embarque_soporte(e.organization_id,e.id,soporte::uuid); END IF;
 END IF;
 IF huella IS NULL OR (accion='aprobar_inicial' AND huella IS DISTINCT FROM captura.vista#>>'{sello,soporte}')
 THEN bloqueos:=array_append(bloqueos,'soporte_no_verificado'); END IF;
 IF accion='aprobar_inicial' AND cardinality(bloqueos)=0 THEN
   PERFORM public._cxp_validar_aprobacion(f.id,NULL);
 END IF;
 detalle:=datos-base;
 RETURN detalle||jsonb_strip_nulls(jsonb_build_object('factura',f.id,'folioInterno',f.folio_interno,'vinculo',l.id,
    'subtotal',coalesce(f.subtotal,importe),'total',coalesce(f.total,importe),
    'saldo',CASE WHEN accion='aprobar_inicial' THEN saldo_actual ELSE importe END,
    'fiscal',false,'aprobacion',coalesce(f.estado_aprobacion::text,'pendiente'),'bloqueos',bloqueos,
    'sello',jsonb_build_object('soporte',huella,'datos',encode(sha256(convert_to(
      jsonb_build_array(e,prov,cat,c,f,l,datos)::text,'UTF8')),'hex'))));
END $$;
REVOKE ALL ON FUNCTION mcp_privado.vista_captura(public.embarques,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

-- La decisión de 0295 ya ha bloqueado y recalculado la propuesta. No se
-- suplanta una sesión web. El servidor aporta organización, actor y versión.
CREATE FUNCTION mcp_privado.ejecutar_captura(s mcp_privado.operaciones_embarque) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 v jsonb:=s.vista; accion text:=s.datos->>'accion'; importe numeric:=(v->>'total')::numeric;
 prov public.proveedores; c public.conceptos_costo; f public.proveedor_facturas; l public.proveedor_facturas_conceptos;
 previo jsonb; resultado jsonb;
BEGIN
 IF v->>'elegible' IS DISTINCT FROM 'true' OR v->>'accion' IS DISTINCT FROM accion OR s.acuse IS NOT NULL
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 SELECT * INTO STRICT c FROM public.conceptos_costo x WHERE x.organization_id=s.org
   AND x.embarque_id=(v->>'embarque')::uuid AND x.id=(v->>'costo')::uuid AND x.deleted_at IS NULL;
 SELECT * INTO STRICT prov FROM public.proveedores x WHERE x.organization_id=s.org
   AND x.id=c.proveedor_id AND x.deleted_at IS NULL AND x.estado_alta='aprobado' AND x.origen_proveedor='Nacional';
 IF accion='capturar_nacional' THEN
   -- El RPC web fija cantidad=1 y toma la organización de la sesión. Para
   -- conservar las unidades reales usamos las mismas tablas y sus triggers.
   INSERT INTO public.proveedor_facturas(organization_id,proveedor_id,proveedor_nombre,embarque_id,
     folio_proveedor,fecha_emision,dias_credito,moneda,tipo_cambio_usd,subtotal,iva,ieps,retenciones,total,
     estado,notas,categoria_presupuesto_id,created_by,origen_carga)
   VALUES(s.org,prov.id,prov.nombre,c.embarque_id,v->>'referencia',(v->>'fecha')::date,coalesce(prov.dias_credito,0),
     c.moneda,(v->>'tipoCambio')::numeric,importe,0,0,0,importe,'Vigente',
     concat('Compra nacional no fiscal. ',CASE WHEN v->>'origen'='inferencia' THEN 'Inferencia del BL ' ELSE 'Documento del expediente ' END,
       v->>'soporte','. Motivo declarado: ',s.datos->>'motivo'),(v->>'categoria')::uuid,s.persona,'manual')
   RETURNING * INTO STRICT f;
   INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,descripcion,cantidad,monto)
   VALUES(s.org,f.id,c.id,c.concepto,(v->>'cantidad')::int,(v->>'unitario')::numeric)
   RETURNING * INTO STRICT l;
   SELECT * INTO STRICT f FROM public.proveedor_facturas x WHERE x.id=l.proveedor_factura_id AND x.organization_id=s.org;
   IF f.estado_aprobacion<>'pendiente' OR f.aprobada_at IS NOT NULL OR f.aprobada_por IS NOT NULL
      OR f.created_by IS DISTINCT FROM s.persona OR l.cantidad*l.monto<>importe OR l.concepto_costo_id IS DISTINCT FROM c.id
      OR (SELECT count(*) FROM public.proveedor_facturas_conceptos x WHERE x.proveedor_factura_id=f.id)<>1
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   resultado:=jsonb_build_object('versionCaptura',encode(sha256(convert_to(jsonb_build_array(f,l)::text,'UTF8')),'hex'));
 ELSIF accion='aprobar_inicial' THEN
   SELECT * INTO STRICT f FROM public.proveedor_facturas x WHERE x.organization_id=s.org AND x.id=(v->>'factura')::uuid;
   previo:=to_jsonb(f);
   PERFORM mcp_privado.aprobar_compra(f.id,true,NULL,f.updated_at,s.persona,s.org);
   SELECT * INTO STRICT f FROM public.proveedor_facturas x WHERE x.organization_id=s.org AND x.id=(v->>'factura')::uuid;
   IF f.estado_aprobacion<>'aprobada' OR f.aprobada_por IS DISTINCT FROM s.persona OR f.aprobada_at IS NULL
      OR (previo-ARRAY['estado_aprobacion','aprobada_por','aprobada_at','updated_at']) IS DISTINCT FROM
         (to_jsonb(f)-ARRAY['estado_aprobacion','aprobada_por','aprobada_at','updated_at'])
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   resultado:='{}';
 ELSE RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF f.estado<>'Vigente' OR f.uuid_fiscal IS NOT NULL OR f.archivo_xml_url IS NOT NULL OR f.total<>importe
    OR f.embarque_id IS DISTINCT FROM c.embarque_id OR f.proveedor_id IS DISTINCT FROM prov.id OR f.moneda<>c.moneda
    OR (SELECT x.saldo FROM public.v_proveedor_facturas_saldo x WHERE x.organization_id=f.organization_id AND x.proveedor_factura_id=f.id) IS DISTINCT FROM importe
    OR EXISTS(SELECT FROM public.pagos_proveedor x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 RETURN resultado||jsonb_build_object('factura',f.id,'folioInterno',f.folio_interno,'vinculo',coalesce(l.id,(v->>'vinculo')::uuid),
   'costo',c.id,'proveedor',prov.id,'categoria',f.categoria_presupuesto_id,'aprobacion',f.estado_aprobacion,
   'moneda',f.moneda,'total',importe,'subtotal',importe,'saldo',importe,'fiscal',false,
   'fecha',v->'fecha','tipoCambio',v->'tipoCambio','cantidad',v->'cantidad','unitario',v->'unitario',
   'referencia',v->'referencia','soporte',v->'soporte','origen',v->'origen');
END $$;
REVOKE ALL ON FUNCTION mcp_privado.ejecutar_captura(mcp_privado.operaciones_embarque) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Canal de servidor de 0295. Reutilizar el motor canónico de 0153, sin
-- simular una sesión ni alterar la RPC web. El actor y la organización
-- proceden de la conexión revalidada, nunca de campos enviados por el cliente.
DO $motor$
DECLARE
 cuerpo text;
 contexto text:=$ctx$NOT public.rls_tenant_scope_ok(v_ant.organization_id)
     OR v_ant.organization_id IS DISTINCT FROM public.org_scope()$ctx$;
BEGIN
 SELECT prosrc INTO STRICT cuerpo FROM pg_proc WHERE oid=
   'public.aplicar_anticipo_a_factura(uuid,uuid,numeric,date,uuid)'::regprocedure;
 IF cardinality(string_to_array(cuerpo,'v_uid uuid := auth.uid();'))<>2 OR
    cardinality(string_to_array(cuerpo,contexto))<>2
 THEN RAISE EXCEPTION 'MCP_ANTICIPO_DRIFT'; END IF;
 cuerpo:=replace(cuerpo,'v_uid uuid := auth.uid();','v_uid uuid := p_actor;');
 cuerpo:=replace(cuerpo,contexto,$org$p_empresa IS NULL OR v_ant.organization_id IS DISTINCT FROM p_empresa
     OR NOT EXISTS(SELECT FROM public.organization_members om WHERE om.organization_id=p_empresa
       AND om.user_id=p_actor AND om.role::text IN ('admin','admin_org','contador','tesorero'))$org$);
 EXECUTE format('CREATE FUNCTION mcp_privado.aplicar_anticipo(p_anticipo_id uuid,p_factura_id uuid,p_monto numeric,
   p_fecha_aplicacion date,p_request_id uuid,p_actor uuid,p_empresa uuid) RETURNS public.anticipos_aplicaciones
   LANGUAGE plpgsql SET search_path=public,pg_temp AS %L',cuerpo);
END $motor$;
REVOKE ALL ON FUNCTION mcp_privado.aplicar_anticipo(uuid,uuid,numeric,date,uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- No basta con el estado del auxiliar. La aplicación bancaria debe ser única,
-- vigente e íntegra en ambos sentidos y constar en la lectura verificada.
CREATE FUNCTION mcp_privado.origen_remanente(ant public.anticipos_proveedor) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE origen_validado jsonb;
BEGIN
 SELECT jsonb_build_object('movimiento',m.id,'vinculo',b.id,'linea',e.id,
   'statementId',d.id,'versionDocumento',d.version,'conciliado',true,
   'selloBanco',encode(sha256(convert_to(jsonb_build_array(
       m,b,e.id,e.origen,c.fecha_saldo_inicial,public.banco_version_linea(e),d.id,d.version)::text,'UTF8')),'hex'))
 INTO STRICT origen_validado FROM public.bbva_movimientos m
 JOIN public.cuentas_bancarias c ON c.organization_id=ant.organization_id AND c.id=ant.cuenta_bancaria_id
   AND c.activa AND c.deleted_at IS NULL AND c.moneda=ant.moneda AND m.cuenta_bancaria_id=c.id
 JOIN public.banco_aplicaciones b ON b.movimiento_id=m.id AND b.reverso IS NULL AND b.importe=m.cargo
 JOIN public.banco_evidencias e ON e.id=b.evidencia_id AND e.organization_id=ant.organization_id
   AND e.cuenta_id=c.id AND e.moneda=ant.moneda::text AND e.fecha=ant.fecha_anticipo AND e.importe=-ant.monto
 JOIN public.banco_estados d ON d.digest=e.origen AND d.organization_id=ant.organization_id AND d.cuenta_id=c.id
   AND d.moneda=e.moneda AND d.motivo_retiro IS NULL AND e.fecha BETWEEN d.desde AND d.hasta
 JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
 LEFT JOIN LATERAL (SELECT r.* FROM public.banco_revision r WHERE r.evidencia_id=e.id ORDER BY r.id DESC LIMIT 1) rev ON true
 WHERE m.organization_id=ant.organization_id AND m.anticipo_proveedor_id=ant.id AND m.deleted_at IS NULL
   AND m.cargo=ant.monto AND m.abono=0 AND m.fecha=ant.fecha_anticipo AND m.estado_conciliacion='Conciliado'
   AND num_nonnulls(m.pago_proveedor_id,m.pago_proveedor_lote_id,m.pago_factura_id,m.pago_factura_lote_id,m.traspaso_id)=0
   AND nullif(btrim(e.referencia),'') IS NOT NULL AND lower(btrim(e.referencia))=lower(btrim(ant.referencia))
   AND lower(btrim(e.referencia))=lower(btrim(m.referencia))
   AND rev.aclaracion IS NOT TRUE AND rev.historica IS NOT TRUE AND rev.contraparte IS NULL
   AND coalesce(rev.naturaleza,'Por identificar') IN ('Por identificar','Anticipo','Costo','Gasto')
   AND EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') x(id uuid,date date,amount numeric)
     WHERE x.id=e.id AND x.date=e.fecha AND x.amount=e.importe)
   AND NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=b.id)
   AND NOT EXISTS(SELECT FROM public.banco_aplicaciones t WHERE (t.movimiento_id=m.id OR t.evidencia_id=e.id)
     AND t.id<>b.id AND t.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=t.id))
   AND NOT EXISTS(SELECT FROM public.bbva_movimientos t WHERE t.organization_id=ant.organization_id
     AND t.anticipo_proveedor_id=ant.id AND t.id<>m.id AND t.deleted_at IS NULL);
 -- El vínculo por ID no distingue una segunda carga del mismo cargo. El
 -- origen validado ya comparte cuenta, fecha, monto y referencia con ant.
 IF EXISTS(SELECT FROM public.banco_evidencias x
    WHERE x.organization_id=ant.organization_id AND x.cuenta_id=ant.cuenta_bancaria_id
      AND x.id<>(origen_validado->>'linea')::uuid AND x.fecha=ant.fecha_anticipo AND x.importe=-ant.monto
      AND lower(btrim(x.referencia))=lower(btrim(ant.referencia)))
 OR EXISTS(SELECT FROM public.anticipos_proveedor x
    WHERE x.organization_id=ant.organization_id AND x.cuenta_bancaria_id=ant.cuenta_bancaria_id
      AND x.id<>ant.id AND x.deleted_at IS NULL AND x.fecha_anticipo=ant.fecha_anticipo AND x.monto=ant.monto
      AND lower(btrim(x.referencia))=lower(btrim(ant.referencia)))
 OR EXISTS(SELECT FROM public.bbva_movimientos x
    WHERE x.organization_id=ant.organization_id AND x.cuenta_bancaria_id=ant.cuenta_bancaria_id
      AND x.id<>(origen_validado->>'movimiento')::uuid AND x.deleted_at IS NULL AND x.fecha=ant.fecha_anticipo AND x.cargo=ant.monto
      AND lower(btrim(x.referencia))=lower(btrim(ant.referencia)))
 THEN RETURN '{"conciliado":false,"posibleDuplicado":true}'; END IF;
 RETURN origen_validado;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN '{"conciliado":false}';
END $$;
REVOKE ALL ON FUNCTION mcp_privado.origen_remanente(public.anticipos_proveedor) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.detalle_remanente(ant public.anticipos_proveedor) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT mcp_privado.origen_remanente(ant)||jsonb_build_object(
   'anticipo',ant.id,'estado',ant.estado,'moneda',ant.moneda,'fechaBanco',ant.fecha_anticipo,
   'tipoCambio',CASE WHEN ant.moneda='MXN' THEN '1' ELSE ant.tipo_cambio_usd::text END,
   'original',ant.monto::text,'cuenta',ant.cuenta_bancaria_id,'disponible',ant.saldo_disponible::text,
   'aplicado',coalesce(sum(ap.monto_aplicado),0)::text,
   'integro',coalesce(bool_and(ap.moneda_aplicada=ant.moneda AND pp.id IS NOT NULL AND f.id IS NOT NULL),false),
   'aplicaciones',coalesce(jsonb_agg(jsonb_build_object('aplicacion',ap.id,'factura',f.id,
     'pago',pp.id,'importe',ap.monto_aplicado::text,'fechaAplicacion',ap.fecha_aplicacion)
     ORDER BY ap.fecha_aplicacion,ap.id) FILTER (WHERE f.id IS NOT NULL),'[]'))
 FROM public.anticipos_aplicaciones ap
 LEFT JOIN public.pagos_proveedor pp ON pp.id=ap.pago_proveedor_id AND pp.organization_id=ant.organization_id
   AND pp.proveedor_factura_id=ap.proveedor_factura_id AND pp.es_anticipo_aplicado AND NOT pp.es_ajuste
   AND pp.monto=ap.monto_aplicado AND pp.moneda=ap.moneda_aplicada AND pp.deleted_at IS NULL
   AND pp.cuenta_bancaria_id=ant.cuenta_bancaria_id AND pp.fecha_pago=ap.fecha_aplicacion
 LEFT JOIN public.proveedor_facturas f ON f.id=ap.proveedor_factura_id AND f.organization_id=ant.organization_id
   AND f.proveedor_id=ant.proveedor_id AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Borrador')
 WHERE ap.organization_id=ant.organization_id AND ap.anticipo_id=ant.id AND ap.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION mcp_privado.detalle_remanente(public.anticipos_proveedor) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.consultar_remanentes(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE id_viaje uuid:=(p->>'embarque')::uuid; proveedor uuid:=(p->>'proveedor')::uuid; lista jsonb;
BEGIN
 IF num_nonnulls(id_viaje,proveedor)<>2 OR p-ARRAY['embarque','proveedor']<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=id_viaje AND e.organization_id=a.org AND e.deleted_at IS NULL)
   OR NOT EXISTS(SELECT FROM public.proveedores t WHERE t.id=proveedor AND t.organization_id=a.org AND t.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(mcp_privado.detalle_remanente(t)-ARRAY['selloBanco','integro'] ORDER BY t.fecha_anticipo,t.id),'[]')
   INTO lista FROM public.anticipos_proveedor t
   WHERE (t.cuenta_bancaria_id IS NULL OR EXISTS(SELECT FROM public.cuentas_bancarias c
     WHERE c.organization_id=a.org AND c.id=t.cuenta_bancaria_id))
   AND t.organization_id=a.org AND t.embarque_id=id_viaje AND t.proveedor_id=proveedor AND t.deleted_at IS NULL;
 RETURN jsonb_build_object('embarque',id_viaje,'proveedor',proveedor,'anticipos',lista);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.consultar_remanentes(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La operación permite sólo un saldo previamente aplicado en parte. El
-- anticipo íntegro conserva su revisión documental y su reparto de AG06.
CREATE FUNCTION mcp_privado.vista_remanente(e public.embarques,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 ant public.anticipos_proveedor; f public.proveedor_facturas; c public.cuentas_bancarias;
 detalle jsonb; lineas jsonb; cargos jsonb; total_asignado numeric; compatibles boolean;
 impedimentos text[]:='{}'; empresa uuid:=e.organization_id; importe_solicitado numeric;
 cartera numeric; saldo numeric; fecha date; corte date; periodo date; vista jsonb;
BEGIN
 IF p->>'accion' IS DISTINCT FROM 'aplicar_remanente' OR (p->>'embarque')::uuid IS DISTINCT FROM e.id
   OR p-ARRAY['accion','clave','embarque','motivo','anticipo','factura','importe']<>'{}'
   OR num_nonnulls(p->>'clave',p->>'anticipo',p->>'factura')<>3
   OR jsonb_typeof(p->'motivo') IS DISTINCT FROM 'string' OR length(btrim(p->>'motivo')) NOT BETWEEN 20 AND 400
   OR jsonb_typeof(p->'importe') IS DISTINCT FROM 'string' OR p->>'importe' !~ '^(0|[1-9][0-9]{0,11})([.][0-9]{1,2})?$'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 importe_solicitado:=(p->>'importe')::numeric;
 IF importe_solicitado<=0 THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
 IF e.estado IN ('Borrador','Cancelado','Cerrado') THEN impedimentos:=array_append(impedimentos,'embarque_no_abierto'); END IF;
 SELECT l.cutoff INTO corte FROM public.lp_connections l WHERE l.org=empresa AND l.state='paused'
   AND l.conciliacion_2027 AND l.history_month IS NULL AND NOT l.suspended AND NOT l.remote_suspended FOR SHARE;
 IF NOT FOUND THEN impedimentos:=array_append(impedimentos,'puente_no_pausado'); END IF;
 SELECT * INTO ant FROM public.anticipos_proveedor a WHERE a.organization_id=empresa AND a.embarque_id=e.id
   AND a.id=(p->>'anticipo')::uuid AND a.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias x WHERE x.id=ant.cuenta_bancaria_id AND x.organization_id=empresa
   AND x.deleted_at IS NULL AND x.activa FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO f FROM public.proveedor_facturas x WHERE x.organization_id=empresa AND x.embarque_id=e.id
   AND x.id=(p->>'factura')::uuid AND x.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM x.id FROM public.anticipos_aplicaciones x WHERE x.organization_id=empresa AND x.anticipo_id=ant.id
   AND x.deleted_at IS NULL ORDER BY x.id FOR SHARE;
 PERFORM t.id FROM public.pagos_proveedor t WHERE t.organization_id=empresa AND t.deleted_at IS NULL
   AND (t.proveedor_factura_id=f.id OR EXISTS(SELECT FROM public.anticipos_aplicaciones ap
     WHERE ap.anticipo_id=ant.id AND ap.pago_proveedor_id=t.id AND ap.deleted_at IS NULL))
   ORDER BY t.id FOR SHARE;
 PERFORM m.id FROM public.bbva_movimientos m WHERE m.organization_id=empresa AND m.anticipo_proveedor_id=ant.id
   AND m.deleted_at IS NULL ORDER BY m.id FOR SHARE;
 detalle:=mcp_privado.detalle_remanente(ant);
 PERFORM d.id FROM public.banco_estados d
   JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
   WHERE d.id=(detalle->>'statementId')::uuid AND d.organization_id=empresa
   AND d.cuenta_id=c.id AND d.version=(detalle->>'versionDocumento')::int AND d.motivo_retiro IS NULL FOR SHARE;
 IF detalle->'posibleDuplicado'='true' THEN
   impedimentos:=array_append(impedimentos,'posible_duplicado');
 ELSIF NOT FOUND OR detalle->'conciliado' IS DISTINCT FROM 'true' THEN
   impedimentos:=array_append(impedimentos,'conciliacion_incompleta');
 END IF;
 IF ant.estado<>'aplicado_parcial' OR ant.saldo_disponible<=0 OR ant.saldo_disponible>=ant.monto
   OR ant.monto IS DISTINCT FROM ant.saldo_disponible+(detalle->>'aplicado')::numeric
   OR detalle->'integro' IS DISTINCT FROM 'true' OR ant.moneda NOT IN ('MXN','USD')
   OR (ant.moneda='USD' AND (ant.tipo_cambio_usd IS NULL OR ant.tipo_cambio_usd<=1 OR ant.tipo_cambio_usd>=1000))
 THEN impedimentos:=array_append(impedimentos,'anticipo_no_disponible'); END IF;
 fecha:=greatest(ant.fecha_anticipo,f.fecha_emision);
 periodo:=public.cierre_periodo_fecha(empresa);
 IF ant.fecha_anticipo<greatest(corte,c.fecha_saldo_inicial) OR fecha<=periodo OR fecha>public.fecha_negocio_mx()
 THEN impedimentos:=array_append(impedimentos,'periodo_cerrado'); END IF;
 IF f.estado_aprobacion IS DISTINCT FROM 'aprobada' OR f.aprobada_at IS NULL
 THEN impedimentos:=array_append(impedimentos,'factura_no_aprobada'); END IF;
 PERFORM pc.id FROM public.proveedor_facturas_conceptos pc WHERE pc.proveedor_factura_id=f.id ORDER BY pc.id FOR SHARE;
 PERFORM cc.id FROM public.conceptos_costo cc JOIN public.proveedor_facturas_conceptos pc ON pc.concepto_costo_id=cc.id
   WHERE pc.proveedor_factura_id=f.id ORDER BY cc.id FOR SHARE OF cc;
 SELECT jsonb_agg(jsonb_build_array(pc,cc) ORDER BY pc.id),
   sum(pc.monto*coalesce(nullif(pc.cantidad,0),1)),
   bool_and(pc.organization_id=empresa AND cc.id IS NOT NULL AND cc.organization_id=empresa
     AND cc.proveedor_id IS NOT DISTINCT FROM ant.proveedor_id AND cc.embarque_id=e.id AND cc.deleted_at IS NULL
     AND cc.moneda=f.moneda AND cc.origen NOT IN ('demoras_auto','ajuste_factura_proveedor')
     AND cc.autorizacion_estado='no_aplica' AND pc.monto>0 AND coalesce(nullif(pc.cantidad,0),1)>0)
 INTO lineas,total_asignado,compatibles FROM public.proveedor_facturas_conceptos pc
 LEFT JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id
 WHERE pc.proveedor_factura_id=f.id AND pc.concepto_costo_id IS NOT NULL;
 PERFORM pr.id FROM public.proveedores pr WHERE pr.id=ant.proveedor_id AND pr.organization_id=empresa
   AND pr.deleted_at IS NULL AND pr.estado_alta='aprobado' FOR SHARE;
 IF NOT FOUND OR f.proveedor_id IS DISTINCT FROM ant.proveedor_id OR f.moneda IS DISTINCT FROM ant.moneda
   OR c.moneda IS DISTINCT FROM ant.moneda OR f.fecha_emision IS NULL
   OR f.estado IN ('Borrador','Cancelada','Pagada') OR compatibles IS NOT TRUE OR total_asignado IS DISTINCT FROM f.subtotal
 THEN impedimentos:=array_append(impedimentos,'factura_incompatible'); END IF;
 SELECT x.saldo INTO cartera FROM public.v_proveedor_facturas_saldo x
   WHERE x.organization_id=empresa AND x.proveedor_factura_id=f.id;
 saldo:=public.saldo_cuenta_bancaria(c.id);
 IF saldo IS NULL OR cartera IS NULL OR ant.saldo_disponible IS NULL
   OR cartera<importe_solicitado OR ant.saldo_disponible<importe_solicitado
   OR (ant.saldo_disponible-importe_solicitado>0 AND ant.saldo_disponible-importe_solicitado<=0.01)
 THEN impedimentos:=array_append(impedimentos,'saldo_insuficiente'); END IF;
 SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) INTO cargos FROM public.pagos_proveedor t
   WHERE t.organization_id=empresa AND t.proveedor_factura_id=f.id AND t.deleted_at IS NULL;
 IF EXISTS(SELECT FROM public.pagos_proveedor t WHERE t.organization_id=empresa AND t.proveedor_factura_id=f.id
   AND t.deleted_at IS NULL AND (t.monto_en_moneda_factura IS NULL OR
     (t.moneda=ant.moneda AND t.fecha_pago=fecha AND t.monto=importe_solicitado) OR
     (NOT t.es_anticipo_aplicado AND lower(btrim(t.referencia))=lower(btrim(ant.referencia)))))
 THEN impedimentos:=array_append(impedimentos,'posible_duplicado'); END IF;
 vista:=(detalle-ARRAY['estado','aplicaciones','selloBanco','integro','conciliado','posibleDuplicado','aplicado','disponible'])||
   jsonb_build_object('factura',f.id,'proveedor',ant.proveedor_id,'importe',importe_solicitado::text,'fechaAplicacion',fecha,
    'bloqueos',impedimentos);
 -- Sólo mostrar saldos comparables y una proyección ejecutable.
 IF NOT (impedimentos && ARRAY['factura_incompatible','anticipo_no_disponible','saldo_insuficiente']) THEN
   vista:=vista||jsonb_build_object('antes',jsonb_build_object('saldoAnticipo',ant.saldo_disponible::text,
     'saldoFactura',cartera::text,'saldoCuenta',saldo::text));
 END IF;
 IF cardinality(impedimentos)=0 THEN
   vista:=vista||jsonb_build_object('despues',jsonb_build_object('saldoAnticipo',(ant.saldo_disponible-importe_solicitado)::text,
     'saldoFactura',(cartera-importe_solicitado)::text,'saldoCuenta',saldo::text));
 END IF;
 RETURN vista||jsonb_build_object('sello',encode(sha256(convert_to(jsonb_build_array(
   e,ant,f,lineas,cargos,detalle,c.fecha_saldo_inicial,corte,periodo)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION mcp_privado.vista_remanente(public.embarques,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.ejecutar_remanente(s mcp_privado.operaciones_embarque) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 v jsonb:=s.vista; ant public.anticipos_proveedor; ap public.anticipos_aplicaciones;
 banco jsonb; importe numeric:=(v->>'importe')::numeric; cartera numeric;
BEGIN
 IF s.datos->>'accion' IS DISTINCT FROM 'aplicar_remanente' OR v->'bloqueos' IS DISTINCT FROM '[]'
   OR s.acuse IS NOT NULL OR s.vence<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 SELECT * INTO STRICT ant FROM public.anticipos_proveedor a WHERE a.id=(v->>'anticipo')::uuid
   AND a.organization_id=s.org AND a.estado='aplicado_parcial' AND a.deleted_at IS NULL FOR UPDATE;
 banco:=mcp_privado.origen_remanente(ant);
 IF banco->'conciliado' IS DISTINCT FROM 'true' OR banco->'vinculo' IS DISTINCT FROM v->'vinculo'
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 -- La solicitud y su acuse ya están bloqueados en decidir_operacion. No
 -- crear una clave de idempotencia web sin usuario conectado.
 ap:=mcp_privado.aplicar_anticipo(ant.id,(v->>'factura')::uuid,importe,
   (v->>'fechaAplicacion')::date,NULL,s.persona,s.org);
 SELECT x.saldo INTO cartera FROM public.v_proveedor_facturas_saldo x
   WHERE x.organization_id=s.org AND x.proveedor_factura_id=ap.proveedor_factura_id;
 IF cartera IS DISTINCT FROM (v#>>'{despues,saldoFactura}')::numeric
   OR public.saldo_cuenta_bancaria(ant.cuenta_bancaria_id) IS DISTINCT FROM (v#>>'{antes,saldoCuenta}')::numeric
   OR mcp_privado.origen_remanente(ant) IS DISTINCT FROM banco
   OR NOT EXISTS(SELECT FROM public.anticipos_proveedor a WHERE a.organization_id=s.org AND a.id=ant.id
     AND a.deleted_at IS NULL AND a.saldo_disponible=(v#>>'{despues,saldoAnticipo}')::numeric
     AND a.estado=CASE WHEN a.saldo_disponible=0 THEN 'aplicado_total' ELSE 'aplicado_parcial' END)
   OR NOT EXISTS(SELECT FROM public.pagos_proveedor t WHERE t.id=ap.pago_proveedor_id
     AND t.organization_id=s.org AND t.deleted_at IS NULL AND t.es_anticipo_aplicado AND NOT t.es_ajuste
     AND t.proveedor_factura_id=(v->>'factura')::uuid AND t.monto=importe AND t.monto_en_moneda_factura=importe
     AND t.moneda=ant.moneda AND t.tipo_cambio_usd IS NOT DISTINCT FROM ant.tipo_cambio_usd
     AND t.fecha_pago=(v->>'fechaAplicacion')::date AND t.created_by=s.persona)
   OR EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.pago_proveedor_id=ap.pago_proveedor_id)
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 RETURN jsonb_build_object('aplicacion',ap.id,'pago',ap.pago_proveedor_id,'anticipo',ant.id,
   'factura',ap.proveedor_factura_id,'proveedor',ant.proveedor_id,'cuenta',ant.cuenta_bancaria_id,
   'movimiento',v->'movimiento','linea',v->'linea','vinculo',v->'vinculo','statementId',v->'statementId',
   'versionDocumento',v->'versionDocumento','original',v->'original','importe',v->'importe','moneda',ant.moneda,
   'tipoCambio',v->'tipoCambio','fechaBanco',v->'fechaBanco','fechaAplicacion',ap.fecha_aplicacion,
   'antes',v->'antes','despues',v->'despues');
END $$;
REVOKE ALL ON FUNCTION mcp_privado.ejecutar_remanente(mcp_privado.operaciones_embarque)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Las tres facultades son independientes. Las conexiones actuales conservan
-- sus permisos exactos y la configuración de 0295 invalida vistas al cambiarlos.
ALTER FUNCTION mcp_privado.disponibles_embarque(public.mcp_accesos) RENAME TO disponibles_antes_compras;
CREATE FUNCTION mcp_privado.disponibles_embarque(a public.mcp_accesos) RETURNS text[]
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE previas text[]:=mcp_privado.disponibles_antes_compras(a);
BEGIN
 IF 'reaprobar'=ANY(previas) THEN
   RETURN previas||ARRAY['capturar_nacional','aprobar_inicial','aplicar_remanente'];
 END IF;
 RETURN previas;
END $$;

-- Una referencia a un documento nunca expone su ruta ni el objeto almacenado.
CREATE FUNCTION mcp_privado.insumos_compra(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.embarques; categorias jsonb; documentos jsonb;
BEGIN
 IF p-ARRAY['embarque']<>'{}' OR NOT p?'embarque' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO e FROM public.embarques
 WHERE organization_id=a.org AND id=(p->>'embarque')::uuid AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT jsonb_agg(jsonb_build_object('id',id,'nombre',nombre) ORDER BY orden,nombre,id)
 INTO categorias FROM public.presupuesto_categorias WHERE organization_id=a.org AND activa;
 SELECT jsonb_agg(jsonb_build_object('id',id,'nombre',nombre) ORDER BY nombre,id)
 INTO documentos FROM public.documentos_embarque WHERE organization_id=a.org AND embarque_id=e.id
   AND deleted_at IS NULL AND public._embarque_soporte(a.org,e.id,id) IS NOT NULL;
 RETURN jsonb_build_object('embarque',e.id,'blMaster',e.bl_master,'blHouse',e.bl_house,
   'categorias',coalesce(categorias,'[]'),'documentos',coalesce(documentos,'[]'));
END $$;

-- El trigger ordinario ya intentó cerrar si correspondía. Consultar su resultado
-- sin invocar otro cierre ni convertir una validación pendiente en fallo de pago.
CREATE FUNCTION mcp_privado.resultado_autocierre(s mcp_privado.operaciones_embarque) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.embarques; registro uuid; reglas jsonb;
BEGIN
 SELECT * INTO STRICT e FROM public.embarques WHERE id=(s.vista->>'embarque')::uuid
   AND organization_id=s.org AND deleted_at IS NULL;
 IF e.estado='Cerrado' THEN
   SELECT id INTO registro FROM public.cierre_embarque_log
     WHERE organization_id=s.org AND embarque_id=e.id AND accion='cerrar_automatico'
       AND snapshot=e.cerrado_snapshot ORDER BY created_at DESC LIMIT 1;
   IF registro IS NULL OR e.cerrado_snapshot->>'automatico' IS DISTINCT FROM 'true'
     OR e.cerrado_snapshot->>'forzado_admin' IS DISTINCT FROM 'false' OR s.vista->>'estadoEmbarque'<>'Por liquidar'
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   RETURN jsonb_build_object('automatico',true,'registro',registro,'bloqueos','[]'::jsonb);
 END IF;
 IF e.estado='Por liquidar' THEN
   BEGIN
     SELECT jsonb_agg(t->>'regla' ORDER BY posicion) INTO reglas
       FROM jsonb_array_elements(public.validar_cierre_embarque(e.id)->'checks')
         WITH ORDINALITY AS x(t,posicion) WHERE t->>'ok' IS DISTINCT FROM 'true';
   EXCEPTION WHEN OTHERS THEN reglas:='["validacion_no_disponible"]';
   END;
 ELSE reglas:='["estado_no_admitido"]';
 END IF;
 RETURN jsonb_build_object('automatico',false,'bloqueos',coalesce(reglas,'["cierre_no_registrado"]'));
END $$;
REVOKE ALL ON FUNCTION mcp_privado.disponibles_embarque(public.mcp_accesos),
 mcp_privado.insumos_compra(public.mcp_accesos,jsonb),
 mcp_privado.resultado_autocierre(mcp_privado.operaciones_embarque)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

-- Ampliar el conducto de 0295 sin duplicar el control de titular, conexión, cuota,
-- revisión, permisos, expiración, bloqueo y bitácora. Fallar si cambió el punto de integración.
DO $compras$
DECLARE cambio record; cuerpo text;
BEGIN
 FOR cambio IN SELECT * FROM (VALUES
   ('public.mcp_operacion_embarque(text,uuid,text,jsonb)'::regprocedure,
    $a$IF p_accion='listado' THEN$a$,
    $b$IF p_accion='insumos_compra' AND 'capturar_nacional'=ANY(habilitadas) THEN
   RETURN mcp_privado.insumos_compra(a,p_datos);
 END IF;
 IF p_accion='remanentes' AND 'aplicar_remanente'=ANY(habilitadas) THEN
   RETURN mcp_privado.consultar_remanentes(a,p_datos);
 END IF;
 IF p_accion='listado' THEN$b$),
   ('mcp_privado.preparar_operacion(public.mcp_accesos,jsonb,uuid)'::regprocedure,
    $a$IF clave_req IS NULL OR NOT p?'embarque'$a$,
    $b$IF accion IN ('capturar_nacional','aprobar_inicial','aplicar_remanente') THEN
   IF clave_req IS NULL OR NOT p?'embarque' OR jsonb_typeof(p->'motivo') IS DISTINCT FROM 'string'
      OR length(btrim(p->>'motivo')) NOT BETWEEN 20 AND 400
      OR p-ARRAY['clave','accion','embarque','motivo']-
        (CASE accion
         WHEN 'capturar_nacional' THEN ARRAY['costo','categoria','proveedor','moneda','fecha','tipoCambio',
           'referencia','cantidad','unitario','soporte','origen']
         WHEN 'aprobar_inicial' THEN ARRAY['factura']
         ELSE ARRAY['factura','anticipo','importe'] END)<>'{}'
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 ELSIF clave_req IS NULL OR NOT p?'embarque'$b$),
   ('mcp_privado.vista_operacion(public.mcp_accesos,jsonb)'::regprocedure,
    $a$ELSE mcp_privado.vista_compra(e,p) END;$a$,
    $b$WHEN accion IN ('capturar_nacional','aprobar_inicial') THEN mcp_privado.vista_captura(e,p)
    WHEN accion='aplicar_remanente' THEN mcp_privado.vista_remanente(e,p)
    ELSE mcp_privado.vista_compra(e,p) END;$b$),
   ('mcp_privado.decidir_operacion(public.mcp_accesos,mcp_privado.operaciones_embarque,text,jsonb,uuid)'::regprocedure,
    $a$WHEN 'vincular' THEN 'VINCULAR COSTO'$a$,
    $b$WHEN 'capturar_nacional' THEN 'CAPTURAR COMPRA NO FISCAL'
      WHEN 'aprobar_inicial' THEN 'APROBAR COMPRA INICIAL'
      WHEN 'aplicar_remanente' THEN 'APLICAR REMANENTE'
      WHEN 'vincular' THEN 'VINCULAR COSTO'$b$),
   ('mcp_privado.decidir_operacion(public.mcp_accesos,mcp_privado.operaciones_embarque,text,jsonb,uuid)'::regprocedure,
    $a$ELSE
   recibo:=mcp_privado.aplicar_compra(s);$a$,
    $b$ELSIF accion IN ('capturar_nacional','aprobar_inicial') THEN
   recibo:=mcp_privado.ejecutar_captura(s);
 ELSIF accion='aplicar_remanente' THEN
   recibo:=mcp_privado.ejecutar_remanente(s);
   recibo:=recibo||jsonb_build_object('cierre',mcp_privado.resultado_autocierre(s));
 ELSE
   recibo:=mcp_privado.aplicar_compra(s);$b$),
   ('mcp_privado.decidir_operacion(public.mcp_accesos,mcp_privado.operaciones_embarque,text,jsonb,uuid)'::regprocedure,
    $a$IF (accion='cerrar')<>(final='Cerrado') THEN$a$,
    $b$IF (accion='cerrar' OR (accion='aplicar_remanente' AND recibo#>>'{cierre,automatico}'='true'))
   <>(final='Cerrado') THEN$b$)
 ) AS cambios(funcion,anterior,nuevo)
 LOOP
   cuerpo:=pg_get_functiondef(cambio.funcion);
   IF cardinality(string_to_array(cuerpo,cambio.anterior))<>2 THEN RAISE EXCEPTION 'MCP_COMPRAS_DRIFT'; END IF;
   EXECUTE replace(cuerpo,cambio.anterior,cambio.nuevo);
 END LOOP;
END $compras$;
