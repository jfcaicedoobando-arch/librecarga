CREATE OR REPLACE FUNCTION public.capturar_factura_entrante(p_documento_id uuid, p_factura_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_fac public.proveedor_facturas%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para capturar facturas entrantes' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['contador','auxiliar_contable','admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para capturar facturas entrantes' USING ERRCODE = '42501';
  END IF;
  IF v_doc.estado = 'capturada' AND v_doc.proveedor_factura_id = p_factura_id THEN
    RETURN;
  END IF;
  IF v_doc.estado = 'capturada' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento ya está vinculado a otra factura de proveedor';
  END IF;
  IF v_doc.estado = 'rechazada' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento fue rechazado; solicita que se vuelva a subir';
  END IF;
  IF v_doc.estado <> 'por_capturar' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento no está disponible para captura';
  END IF;
  SELECT * INTO v_fac FROM public.proveedor_facturas
   WHERE id = p_factura_id AND organization_id = v_doc.organization_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND OR v_fac.estado = 'Cancelada' THEN
    RAISE EXCEPTION 'LC_NOT_FOUND: factura de proveedor no disponible';
  END IF;
  IF v_doc.proveedor_id IS NOT NULL AND v_fac.proveedor_id IS DISTINCT FROM v_doc.proveedor_id THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el proveedor de la factura no coincide con el documento';
  END IF;
  -- Una factura repartida también puede cubrir un costo de este embarque.
  IF v_fac.embarque_id IS DISTINCT FROM v_doc.embarque_id AND NOT EXISTS (
    SELECT FROM public.proveedor_facturas_conceptos pc
      JOIN public.conceptos_costo cc ON cc.id = pc.concepto_costo_id AND cc.organization_id = v_doc.organization_id
     WHERE pc.proveedor_factura_id = v_fac.id AND pc.organization_id = v_doc.organization_id
       AND cc.deleted_at IS NULL AND cc.embarque_id = v_doc.embarque_id AND pc.monto > 0
  ) THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: la factura no corresponde al embarque del documento';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET estado = 'capturada',
         proveedor_factura_id = p_factura_id,
         capturado_por = auth.uid()
   WHERE id = p_documento_id;
END;
$$;
--> statement-breakpoint
-- CxP · Reasignación íntegra de una compra cubierta con ajuste no monetario.
-- Los accesos MCP y la pantalla calculan la misma foto privada del expediente.
CREATE FUNCTION public._ag06_reasignacion(p_org uuid,p_factura uuid,p_destino uuid,p_costo uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $reasigna$
DECLARE
 f public.proveedor_facturas; origen public.embarques; destino public.embarques;
 previo public.conceptos_costo; elegido public.conceptos_costo; opciones uuid[];
 asignaciones uuid[]; monto numeric; documentos jsonb; pagos jsonb; renglones jsonb;
 contenedores jsonb; resultado jsonb; firma text; periodo date;
BEGIN
 SELECT * INTO f FROM public.proveedor_facturas p WHERE p.id=p_factura AND p.organization_id=p_org
   AND p.deleted_at IS NULL AND p.estado='Pagada' AND p.estado_aprobacion='aprobada'
   AND p.embarque_id IS NOT NULL AND p.embarque_id<>p_destino AND p.total>0 AND p.subtotal>0;
 IF f.id IS NULL THEN RAISE EXCEPTION 'AG06_FACTURA_INCOMPATIBLE'; END IF;
 SELECT * INTO origen FROM public.embarques e WHERE e.id=f.embarque_id AND e.organization_id=p_org AND e.deleted_at IS NULL;
 SELECT * INTO destino FROM public.embarques e WHERE e.id=p_destino AND e.organization_id=p_org AND e.deleted_at IS NULL;
 IF origen.id IS NULL OR destino.id IS NULL OR origen.estado IN ('Cerrado','Cancelado','Borrador')
   OR destino.estado IN ('Cerrado','Cancelado','Borrador')
   THEN RAISE EXCEPTION 'AG06_EMBARQUES_NO_DISPONIBLES'; END IF;
 periodo:=public.cierre_periodo_fecha(p_org);
 IF f.fecha_emision<=periodo OR EXISTS(SELECT FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=f.id
    AND p.deleted_at IS NULL AND p.fecha_pago<=periodo) THEN RAISE EXCEPTION 'AG06_PERIODO_CERRADO'; END IF;
 IF NOT EXISTS(SELECT FROM public.lp_connections l WHERE l.org=p_org AND l.state='paused'
     AND l.conciliacion_2027 AND l.history_month IS NULL) THEN RAISE EXCEPTION 'AG06_PAUSA_REQUERIDA'; END IF;

 SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id),sum(p.monto_en_moneda_factura) INTO pagos,monto
   FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=f.id AND p.deleted_at IS NULL;
 IF monto IS DISTINCT FROM f.total OR EXISTS(
   SELECT FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=f.id AND p.deleted_at IS NULL AND
     (p.organization_id<>p_org OR NOT p.es_ajuste OR p.es_anticipo_aplicado OR p.cuenta_bancaria_id IS NOT NULL
      OR p.lote_id IS NOT NULL OR p.monto_en_moneda_factura IS NULL OR EXISTS(
        SELECT FROM public.bbva_movimientos m WHERE m.organization_id=p_org AND m.deleted_at IS NULL AND
          (m.pago_proveedor_id=p.id OR m.hash_dedupe='pago-'||p.id::text))))
   OR EXISTS(SELECT FROM public.proveedor_notas_credito n WHERE n.proveedor_factura_id=f.id AND n.deleted_at IS NULL AND n.estado='Aplicada')
   OR EXISTS(SELECT FROM public.seguros_embarque s WHERE s.proveedor_factura_id=f.id AND s.deleted_at IS NULL)
   OR EXISTS(SELECT FROM public.anticipos_aplicaciones a WHERE a.proveedor_factura_id=f.id AND a.deleted_at IS NULL)
   THEN RAISE EXCEPTION 'AG06_AJUSTE_INCOMPATIBLE'; END IF;

 SELECT array_agg(DISTINCT r.concepto_costo_id) FILTER (WHERE r.concepto_costo_id IS NOT NULL),
   sum(r.monto*coalesce(nullif(r.cantidad,0),1)) FILTER (WHERE r.concepto_costo_id IS NOT NULL),
   jsonb_agg(to_jsonb(r) ORDER BY r.id)
   INTO asignaciones,monto,renglones FROM public.proveedor_facturas_conceptos r
   WHERE r.proveedor_factura_id=f.id AND r.organization_id=p_org;
 SELECT * INTO previo FROM public.conceptos_costo c WHERE c.id=asignaciones[1] AND c.organization_id=p_org
   AND c.embarque_id=origen.id AND c.proveedor_id=f.proveedor_id AND c.moneda=f.moneda AND c.deleted_at IS NULL
   AND c.origen NOT IN ('demoras_auto','ajuste_factura_proveedor') AND c.autorizacion_estado='no_aplica';
 IF previo.id IS NULL OR cardinality(asignaciones)<>1 OR round(monto,2) IS DISTINCT FROM round(f.subtotal,2)
    OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos r WHERE r.concepto_costo_id=previo.id AND r.proveedor_factura_id<>f.id)
   THEN RAISE EXCEPTION 'AG06_ASIGNACION_PARCIAL'; END IF;
 SELECT array_agg(c.id) INTO opciones FROM public.conceptos_costo c
   WHERE c.organization_id=p_org AND c.embarque_id=p_destino AND c.proveedor_id=f.proveedor_id
     AND (p_costo IS NULL OR c.id=p_costo) AND c.deleted_at IS NULL AND c.estado_liquidacion='Pendiente'
     AND c.moneda=f.moneda AND round(c.monto,2)=round(f.subtotal,2)
     AND c.origen NOT IN ('demoras_auto','ajuste_factura_proveedor') AND c.autorizacion_estado='no_aplica'
     AND NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos r WHERE r.concepto_costo_id=c.id);
 IF cardinality(opciones) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'AG06_COSTO_DESTINO'; END IF;
 SELECT * INTO elegido FROM public.conceptos_costo c WHERE c.id=opciones[1] AND c.organization_id=p_org;

 -- El adjunto capturado se conserva. Cualquier PDF pendiente exige cotejo aparte.
 IF EXISTS(SELECT FROM public.embarque_facturas_entrantes d WHERE d.proveedor_factura_id=f.id AND d.deleted_at IS NULL
   AND (d.organization_id<>p_org OR d.embarque_id NOT IN (origen.id,destino.id) OR d.estado<>'capturada'
        OR (d.proveedor_id IS NOT NULL AND d.proveedor_id<>f.proveedor_id) OR d.metadatos_verificados
        OR EXISTS(SELECT FROM public.embarque_facturas_entrantes_conceptos x WHERE x.entrante_id=d.id
          AND (x.organization_id<>p_org OR x.concepto_costo_id<>previo.id))))
   THEN RAISE EXCEPTION 'AG06_ADJUNTO_DIVERGENTE'; END IF;
 SELECT jsonb_agg(jsonb_build_array(to_jsonb(d),(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id)
     FROM public.embarque_facturas_entrantes_conceptos x WHERE x.entrante_id=d.id AND x.organization_id=p_org)) ORDER BY d.id)
   INTO documentos FROM public.embarque_facturas_entrantes d
   WHERE d.proveedor_factura_id=f.id AND d.organization_id=p_org AND d.deleted_at IS NULL;
 SELECT jsonb_object_agg(t.embarque_id, t.numeros) INTO contenedores FROM (
   SELECT c.embarque_id,string_agg(c.numero_contenedor,', ' ORDER BY c.orden,c.id) numeros
     FROM public.embarque_contenedores c WHERE c.organization_id=p_org AND c.deleted_at IS NULL
       AND c.embarque_id IN (origen.id,destino.id) GROUP BY c.embarque_id
 ) t;
 resultado:=jsonb_build_object('estado','propuesta','factura',f.id,'folio',f.folio_interno,'folioProveedor',f.folio_proveedor,
   'proveedor',f.proveedor_nombre,'moneda',f.moneda,'total',f.total,'importe',monto,'saldo',0,
   'origen',origen.id,'destino',destino.id,'costoOrigen',previo.id,'costo',elegido.id,
   'expedienteOrigen',origen.expediente,'expedienteDestino',destino.expediente,
   'conceptoOrigen',previo.concepto,'conceptoDestino',elegido.concepto,
   'blOrigen',origen.bl_master,'blDestino',destino.bl_master,'houseOrigen',origen.bl_house,'houseDestino',destino.bl_house,
   'contenedorOrigen',coalesce(contenedores->>origen.id::text,origen.contenedor),
   'contenedorDestino',coalesce(contenedores->>destino.id::text,destino.contenedor),
   'adjuntos',coalesce(jsonb_array_length(documentos),0),
   'porRevisar',(SELECT count(*) FROM public.embarque_facturas_entrantes d WHERE d.organization_id=p_org
      AND d.embarque_id=p_destino AND d.proveedor_id=f.proveedor_id AND d.estado='por_capturar' AND d.deleted_at IS NULL));
 firma:=encode(sha256(convert_to(jsonb_build_array(resultado,f,origen.updated_at,destino.updated_at,previo,elegido,
   periodo,pagos,renglones,documentos)::text,'UTF8')),'hex');
 RETURN resultado||jsonb_build_object('version',firma);
END $reasigna$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._ag06_reasignacion(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.ag06_reasignar(p_factura uuid,p_destino uuid,p_costo uuid DEFAULT NULL,p_version text DEFAULT NULL,
   p_motivo text DEFAULT NULL,p_intento uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $reasigna$
DECLARE
 empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); perfil text; nota text:=btrim(p_motivo);
 foto jsonb; respuesta jsonb; llave text; previa uuid; nuevo uuid; v_origen uuid; f public.proveedor_facturas; anterior jsonb;
BEGIN
 SELECT m.role::text INTO perfil FROM public.organization_members m WHERE m.organization_id=empresa AND m.user_id=actor
   AND m.role::text IN ('admin','admin_org','contador') FOR SHARE;
 IF actor IS NULL OR empresa IS NULL OR perfil IS NULL OR public.rls_tenant_scope_ok(empresa) IS NOT TRUE
   THEN RAISE EXCEPTION 'AG06_REASIGNAR_PERMISO' USING ERRCODE='42501'; END IF;
 IF p_version IS NULL AND p_motivo IS NULL AND p_intento IS NULL THEN
   RETURN public._ag06_reasignacion(empresa,p_factura,p_destino,p_costo);
 END IF;
 IF p_version IS NULL OR p_intento IS NULL OR coalesce(length(nota),0) NOT BETWEEN 20 AND 400
   THEN RAISE EXCEPTION 'AG06_REASIGNAR_DATOS'; END IF;
 PERFORM public._assert_writer(empresa);
 llave:=encode(sha256(convert_to(jsonb_build_array(empresa,p_factura,p_destino,p_costo,p_version,nota)::text,'UTF8')),'hex');
 respuesta:=public.idempotency_claim(p_intento,'ag06_reasignar');
 IF respuesta IS NOT NULL THEN
   IF respuesta->>'huella' IS DISTINCT FROM llave THEN RAISE EXCEPTION 'AG06_REASIGNAR_INTENTO'; END IF;
   RETURN respuesta;
 END IF;
 PERFORM 1 FROM public.lp_connections l WHERE l.org=empresa FOR SHARE;
 SELECT p.embarque_id,jsonb_build_object('por',p.aprobada_por,'fecha',p.aprobada_at,'heredada',p.aprobacion_heredada) INTO v_origen,anterior FROM public.proveedor_facturas p WHERE p.id=p_factura AND p.organization_id=empresa FOR UPDATE;
 IF v_origen IS NULL THEN RAISE EXCEPTION 'AG06_FACTURA_INCOMPATIBLE'; END IF;
 PERFORM 1 FROM public.embarques e WHERE e.id IN (v_origen,p_destino) AND e.organization_id=empresa ORDER BY e.id FOR UPDATE;
 PERFORM 1 FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=p_factura AND p.organization_id=empresa ORDER BY p.id FOR UPDATE;
 PERFORM 1 FROM public.proveedor_facturas_conceptos r WHERE r.proveedor_factura_id=p_factura AND r.organization_id=empresa ORDER BY r.id FOR UPDATE;
 PERFORM 1 FROM public.conceptos_costo c WHERE c.organization_id=empresa AND c.embarque_id IN (v_origen,p_destino) ORDER BY c.id FOR UPDATE;
 PERFORM 1 FROM public.embarque_facturas_entrantes d WHERE d.organization_id=empresa AND d.proveedor_factura_id=p_factura ORDER BY d.id FOR UPDATE;
 PERFORM 1 FROM public.embarque_facturas_entrantes_conceptos x JOIN public.embarque_facturas_entrantes d ON d.id=x.entrante_id
   WHERE d.organization_id=empresa AND d.proveedor_factura_id=p_factura ORDER BY x.id FOR UPDATE OF x;
 foto:=public._ag06_reasignacion(empresa,p_factura,p_destino,p_costo);
 IF p_version IS DISTINCT FROM foto->>'version' THEN RAISE EXCEPTION 'AG06_REASIGNAR_VERSION'; END IF;
 previa:=(foto->>'costoOrigen')::uuid; nuevo:=(foto->>'costo')::uuid;

 UPDATE public.proveedor_facturas SET embarque_id=p_destino WHERE organization_id=empresa AND id=p_factura;
 UPDATE public.proveedor_facturas_conceptos SET concepto_costo_id=nuevo
   WHERE proveedor_factura_id=p_factura AND organization_id=empresa AND concepto_costo_id=previa;
 IF NOT FOUND THEN RAISE EXCEPTION 'AG06_REASIGNAR_VERSION'; END IF;
 UPDATE public.embarque_facturas_entrantes_conceptos x SET concepto_costo_id=nuevo
    FROM public.embarque_facturas_entrantes d WHERE d.id=x.entrante_id AND d.organization_id=empresa
      AND d.proveedor_factura_id=p_factura AND d.deleted_at IS NULL AND x.concepto_costo_id=previa AND x.organization_id=empresa;
 UPDATE public.embarque_facturas_entrantes SET embarque_id=p_destino
    WHERE organization_id=empresa AND proveedor_factura_id=p_factura AND deleted_at IS NULL AND embarque_id=v_origen;
 -- Los triggers devuelven la factura a pendiente. Aprobación financiera explícita,
 -- por el mismo canal de CxP, con la versión posterior al cambio de vínculos.
 SELECT * INTO f FROM public.proveedor_facturas WHERE id=p_factura AND organization_id=empresa;
 f:=public.aprobar_factura_proveedor(p_factura,true,f.justificacion_sin_vinculo,f.updated_at);
 IF f.estado_aprobacion<>'aprobada' OR f.estado<>'Pagada' OR f.embarque_id IS DISTINCT FROM p_destino
   OR NOT EXISTS(SELECT FROM public.v_proveedor_facturas_saldo s WHERE s.organization_id=empresa AND s.proveedor_factura_id=f.id AND s.saldo=0)
   OR NOT EXISTS(SELECT FROM public.conceptos_costo c WHERE c.id=previa AND c.estado_liquidacion='Pendiente')
   OR NOT EXISTS(SELECT FROM public.conceptos_costo c WHERE c.id=nuevo AND c.estado_liquidacion='Pagado')
   THEN RAISE EXCEPTION 'AG06_REASIGNAR_CUADRE'; END IF;
 respuesta:=foto||jsonb_build_object('estado','registrado','huella',llave,'intento',p_intento);
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
   VALUES(empresa,actor,'reasignar_factura_proveedor','cxp',f.id,f.folio_interno,
     respuesta||jsonb_build_object('motivo',nota,'aprobacionAnterior',anterior));
 PERFORM public.idempotency_store(p_intento,respuesta);
 RETURN respuesta;
END $reasigna$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ag06_reasignar(uuid,uuid,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag06_reasignar(uuid,uuid,uuid,text,text,uuid) TO authenticated;
--> statement-breakpoint
-- Un pago efectuado en un periodo anterior consume inmediatamente el importe del PDF.
-- La corrección no modifica el control de sobregiro del flujo de pagos ordinario.
CREATE FUNCTION public._ag06_pago_resumen(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 c public.cuentas_bancarias; f public.proveedor_facturas; e public.banco_evidencias;
 r public.banco_revision; corte date; periodo date; aplicado numeric; cartera numeric; saldo numeric;
 monto numeric:=(p_datos->>'importe')::numeric; tc numeric:=(p_datos->>'tipoCambio')::numeric;
 motivo text:=btrim(p_datos->>'motivo'); soporte text:=btrim(p_datos->>'soporte'); vista jsonb;
BEGIN
 IF p_org IS NULL OR jsonb_typeof(p_datos) IS DISTINCT FROM 'object'
   OR p_datos-ARRAY['accion','clave','cuenta','statementId','version','linea','factura','importe','tipoCambio','soporte','motivo']<>'{}'
   OR (p_datos?'accion' AND p_datos->>'accion' IS DISTINCT FROM 'pago_historico')
   OR jsonb_typeof(p_datos->'importe') IS DISTINCT FROM 'number' OR monto<=0 OR monto<>round(monto,2) OR monto>=1e12
   OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string' OR length(motivo) NOT BETWEEN 12 AND 400
   OR jsonb_typeof(p_datos->'soporte') IS DISTINCT FROM 'string' OR length(soporte) NOT BETWEEN 12 AND 400
   OR jsonb_typeof(p_datos->'version') IS DISTINCT FROM 'number'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;

 SELECT t.cutoff INTO corte FROM public.lp_connections t WHERE t.org=p_org AND t.conciliacion_2027
   AND t.state='paused' AND t.history_month IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_PAGO_PAUSA'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.organization_id=p_org
   AND b.id=(p_datos->>'cuenta')::uuid AND b.activa AND b.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.banco_estados d WHERE d.id=(p_datos->>'statementId')::uuid
   AND d.organization_id=p_org AND d.cuenta_id=c.id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 e:=public._ag09_linea(p_org,p_datos);
 periodo:=public.cierre_periodo_fecha(p_org);
 IF e.fecha<greatest(corte,c.fecha_saldo_inicial) OR e.fecha<=periodo OR e.fecha>=public.fecha_negocio_mx()
 THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
 IF e.importe>=0 OR nullif(btrim(e.referencia),'') IS NULL OR e.moneda NOT IN ('USD','MXN')
   OR (e.moneda='USD' AND (jsonb_typeof(p_datos->'tipoCambio') IS DISTINCT FROM 'number'
     OR tc<=1 OR tc>=1000 OR tc<>round(tc,6)))
   OR (e.moneda='MXN' AND coalesce(tc,1)<>1)
 THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
 SELECT * INTO r FROM public.banco_revision rev WHERE rev.evidencia_id=e.id ORDER BY rev.id DESC LIMIT 1;
 IF r.historica OR r.aclaracion OR r.contraparte IS NOT NULL OR r.naturaleza='Traspaso'
 THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
 SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
   INTO aplicado FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
 IF aplicado<0 OR aplicado+monto>abs(e.importe) THEN RAISE EXCEPTION 'LC_BANCO_EXCESO'; END IF;

 SELECT b.* INTO f FROM public.proveedor_facturas b WHERE b.id=(p_datos->>'factura')::uuid
   AND b.organization_id=p_org AND b.deleted_at IS NULL AND b.estado NOT IN ('Cancelada','Borrador','Pagada')
   AND b.estado_aprobacion='aprobada' AND b.moneda=c.moneda AND b.fecha_emision<=e.fecha FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
 SELECT v.saldo INTO cartera FROM public.v_proveedor_facturas_saldo v
   WHERE v.organization_id=p_org AND v.proveedor_factura_id=f.id;
 IF cartera IS NULL OR cartera<monto THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
 -- Dos DEBIT distintos de igual importe son válidos. Sin vínculo de origen, el cargo
 -- manual o importado debe aclararse antes de crear otro movimiento en el auxiliar.
 IF EXISTS (SELECT FROM public.pagos_proveedor p WHERE p.organization_id=p_org
     AND p.proveedor_factura_id=f.id AND p.deleted_at IS NULL
     AND (p.fecha_pago=e.fecha OR lower(btrim(p.referencia))=lower(btrim(e.referencia))))
   OR EXISTS (SELECT FROM public.bbva_movimientos m WHERE m.organization_id=p_org
     AND m.cuenta_bancaria_id=c.id AND m.deleted_at IS NULL AND m.fecha=e.fecha
     AND m.cargo IN (monto,abs(e.importe)) AND m.pago_proveedor_id IS NULL
     AND m.estado_conciliacion IS DISTINCT FROM 'Ignorado'
     AND NOT EXISTS (SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id
       AND a.reverso IS NULL AND NOT EXISTS (SELECT FROM public.banco_aplicaciones z WHERE z.reverso=a.id)))
 THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
 saldo:=public.saldo_cuenta_bancaria(c.id);
 IF saldo IS NULL THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 vista:=jsonb_build_object('accion','pago_historico','estado','propuesta','cuenta',c.id,'fecha',e.fecha,
   'statementId',p_datos->'statementId','versionDocumento',p_datos->'version','linea',e.id,
   'factura',f.id,'documento',coalesce(nullif(f.folio_proveedor,''),f.folio_interno),
   'folioInterno',f.folio_interno,'tercero',f.proveedor_nombre,'proveedor',f.proveedor_id,'embarque',f.embarque_id,
   'referencia',e.referencia,'importeBanco',e.importe,'pendienteBanco',abs(e.importe)-aplicado,
   'remanenteBanco',abs(e.importe)-aplicado-monto,'importe',round(monto,2),'moneda',e.moneda,
   'tipoCambio',coalesce(tc,1),'soporte',soporte,'motivo',motivo,'saldo',saldo,'saldoFinal',saldo-monto,
   'cartera',cartera,'carteraFinal',cartera-monto,'versionLinea',public.banco_version_linea(e));
 RETURN vista||jsonb_build_object('version',encode(sha256(convert_to(jsonb_build_array(
   p_org,vista,f.updated_at,f.fecha_emision,f.total,c.fecha_saldo_inicial,corte,periodo,e.origen)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public._ag06_pago_resumen(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.ag06_pago_historico(p_org uuid,p_datos jsonb,
 p_version text DEFAULT NULL,p_clave uuid DEFAULT NULL,p_revisado boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=auth.uid(); perfil text; res jsonb; comprobacion jsonb; peticion text;
 pago_id uuid; mov public.bbva_movimientos; mov_id uuid; vinculo_id uuid; acuse jsonb;
BEGIN
 IF actor IS NULL OR p_org IS NULL OR p_org IS DISTINCT FROM public.org_scope()
   OR public.rls_tenant_scope_ok(p_org) IS NOT TRUE OR public.es_escritor_financiero(actor) IS NOT TRUE
   OR public.conciliacion_habilitada(p_org) IS NOT TRUE
 THEN RAISE EXCEPTION 'LC_PAGO_PERMISO' USING ERRCODE='42501'; END IF;
 SELECT om.role::text INTO perfil FROM public.organization_members om
   WHERE om.organization_id=p_org AND om.user_id=actor
     AND om.role::text IN ('admin','admin_org','contador','tesorero') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_PAGO_PERMISO' USING ERRCODE='42501'; END IF;
 IF p_version IS NULL AND p_clave IS NULL AND p_revisado IS FALSE THEN
   RETURN public._ag06_pago_resumen(p_org,p_datos);
 END IF;
 IF p_revisado IS NOT TRUE OR p_clave IS NULL OR p_version IS NULL THEN RAISE EXCEPTION 'LC_PAGO_VERSION'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ag06:pago:'||p_clave,0));
 peticion:=encode(sha256(convert_to(jsonb_build_array(p_org,actor,p_version,p_datos)::text,'UTF8')),'hex');
 SELECT b.detalles->'acuse' INTO acuse
 FROM public.pagos_proveedor p JOIN public.bitacora_actividad b
   ON b.entidad_id=p.id AND b.organization_id=p.organization_id AND b.usuario_id=p.created_by
 WHERE p.client_request_id=p_clave AND p.created_by=actor AND p.organization_id=p_org
   AND b.accion='registrar_pago_historico' AND b.detalles->>'peticion'=peticion;
 IF acuse IS NOT NULL THEN RETURN acuse; END IF;
 IF EXISTS(SELECT FROM public.pagos_proveedor p WHERE p.client_request_id=p_clave AND p.organization_id=p_org)
 THEN RAISE EXCEPTION 'MCP_CLAVE'; END IF;
 res:=public._ag06_pago_resumen(p_org,p_datos);
 IF p_version IS DISTINCT FROM res->>'version' THEN RAISE EXCEPTION 'LC_PAGO_VERSION'; END IF;
 comprobacion:=public.saldo_factura_proveedor((res->>'factura')::uuid);
 IF comprobacion->>'flujo_incompleto' IS DISTINCT FROM 'false'
   OR (comprobacion->>'saldo')::numeric IS DISTINCT FROM (res->>'cartera')::numeric
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 -- El cargo ya ocurrió. El registro de la deuda, la salida y su vínculo con la línea
 -- verificada se confirman juntos. Una excepción revierte también los tres efectos.
 INSERT INTO public.pagos_proveedor(organization_id,proveedor_factura_id,fecha_pago,monto,moneda,
   tipo_cambio_usd,metodo_pago,referencia,cuenta_bancaria_id,notas,client_request_id,created_by)
 VALUES(p_org,(res->>'factura')::uuid,(res->>'fecha')::date,(res->>'importe')::numeric,(res->>'moneda')::public.moneda,
   CASE WHEN res->>'moneda'='USD' THEN (res->>'tipoCambio')::numeric END,
   CASE WHEN res->>'moneda'='USD' THEN 'Transferencia internacional' ELSE 'Transferencia' END,
   res->>'referencia',(res->>'cuenta')::uuid,'Registro histórico · '||(res->>'soporte'),p_clave,actor)
 RETURNING id INTO pago_id;
 mov_id:=public._asegurar_movimiento_pago_proveedor(pago_id);
 SELECT m.* INTO mov FROM public.bbva_movimientos m WHERE m.organization_id=p_org
   AND m.cuenta_bancaria_id=(res->>'cuenta')::uuid AND m.id=mov_id AND m.pago_proveedor_id=pago_id
   AND m.deleted_at IS NULL AND m.cargo=(res->>'importe')::numeric AND m.abono=0
   AND m.fecha=(res->>'fecha')::date FOR UPDATE;
 IF NOT FOUND OR public.saldo_cuenta_bancaria(mov.cuenta_bancaria_id) IS DISTINCT FROM (res->>'saldoFinal')::numeric
   OR (public.saldo_factura_proveedor((res->>'factura')::uuid)->>'saldo')::numeric
     IS DISTINCT FROM (res->>'carteraFinal')::numeric THEN RAISE EXCEPTION 'LC_PAGO_RESULTADO'; END IF;
 PERFORM public.banco_operar(mov.cuenta_bancaria_id,'confirmar',jsonb_build_object(
   'modo','remesa','solicitud',p_clave,'partidas',jsonb_build_array(jsonb_build_object(
     'linea',res->'linea','movimiento',mov.id,'importe',mov.cargo,'motivo',res->>'motivo',
     'version',(SELECT m.xmin::text FROM public.bbva_movimientos m WHERE m.id=mov.id),
     'versionLinea',res->>'versionLinea','versionSaldo',public.banco_version_saldo(mov,0)))));
 SELECT a.id INTO STRICT vinculo_id FROM public.banco_aplicaciones a
   WHERE a.evidencia_id=(res->>'linea')::uuid AND a.movimiento_id=mov.id AND a.solicitud=p_clave
     AND a.importe=mov.cargo AND a.autor=actor AND a.reverso IS NULL;
 acuse:=jsonb_build_object('estado','registrado','pago',pago_id,'movimiento',mov.id,'vinculo',vinculo_id,
   'linea',res->'linea','factura',res->'factura','importe',mov.cargo,'remanenteBanco',res->'remanenteBanco');
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(p_org,actor,'registrar_pago_historico','tesoreria',pago_id,res->>'folioInterno',
   jsonb_build_object('peticion',peticion,'perfil',perfil,'revisado',true,'resumen',res,'acuse',acuse));
 RETURN acuse;
END $$;
REVOKE ALL ON FUNCTION public.ag06_pago_historico(uuid,jsonb,text,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag06_pago_historico(uuid,jsonb,text,uuid,boolean) TO authenticated;
--> statement-breakpoint
-- Cuentas por pagar. El estado del documento es independiente de su aprobación.
CREATE FUNCTION public._ag06_factura(empresa uuid, factura uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',f.id,'accion','pago','estado',f.estado,
  'aprobacion',f.estado_aprobacion,'folioInterno',f.folio_interno,'folioProveedor',f.folio_proveedor,
  'proveedor',f.proveedor_id,'embarque',e.id,'expediente',e.expediente,'fecha',f.fecha_emision,
  'moneda',f.moneda,'total',f.total::text,'saldo',c.exigible,'saldoDecimal',c.exigible::text,
  'liquidacion',CASE WHEN f.estado='Cancelada' THEN 'cancelada'
    WHEN c.exigible>0 AND coalesce(v.pagado,0)>0 THEN 'parcial'
    WHEN c.exigible>0 THEN 'pendiente'
    WHEN a.ajuste AND NOT a.pago AND coalesce(v.notas_credito_aplicadas,0)=0 THEN 'ajuste'
    WHEN a.ajuste THEN 'mixta' WHEN a.pago THEN 'pago' ELSE 'otra' END,
  'tienePDF',nullif(f.archivo_pdf_url,'') IS NOT NULL)
 FROM public.proveedor_facturas f JOIN public.v_proveedor_facturas_saldo v
  ON v.organization_id=empresa AND v.proveedor_factura_id=f.id
 LEFT JOIN public.embarques e ON e.id=f.embarque_id AND e.organization_id=empresa AND e.deleted_at IS NULL
 CROSS JOIN LATERAL (SELECT CASE WHEN f.estado='Cancelada' THEN 0::numeric ELSE v.saldo END exigible) c
 CROSS JOIN LATERAL (SELECT bool_or(p.es_ajuste) ajuste,bool_or(NOT p.es_ajuste) pago
   FROM public.pagos_proveedor p WHERE p.organization_id=empresa AND p.proveedor_factura_id=f.id AND p.deleted_at IS NULL) a
 WHERE f.organization_id=empresa AND f.id=factura AND f.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION public._ag06_factura(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag06_consulta(empresa uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE vista text:=args->>'vista'; doc jsonb; fid uuid:=(args->>'factura')::uuid;
 proveedor uuid:=(args->>'proveedor')::uuid; e public.embarques; pagina int:=coalesce((args->>'pagina')::int,0);
BEGIN
 IF pagina NOT BETWEEN 0 AND 9999 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF vista='expediente_proveedor' THEN
   doc:=public._ag06_factura(empresa,fid);
   IF doc IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   RETURN doc||jsonb_build_object(
    'pagos',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM (
      SELECT x.id,x.fecha_pago fecha,x.monto importe,x.moneda,x.es_ajuste ajuste,x.cuenta_bancaria_id cuenta,
        x.lote_id lote,m.id movimiento
      FROM public.pagos_proveedor x LEFT JOIN public.bbva_movimientos m ON m.organization_id=empresa
       AND m.deleted_at IS NULL AND (m.pago_proveedor_id=x.id OR m.pago_proveedor_lote_id=x.lote_id)
      WHERE x.organization_id=empresa AND x.proveedor_factura_id=fid AND x.deleted_at IS NULL
      ORDER BY x.fecha_pago,x.id,m.id LIMIT 50 OFFSET pagina*50) p),'[]'),
    'costos',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT c.id,c.embarque_id embarque,c.moneda,sum(l.monto*coalesce(l.cantidad,1)) importe
      FROM public.proveedor_facturas_conceptos l JOIN public.conceptos_costo c ON c.id=l.concepto_costo_id
       AND c.organization_id=empresa AND c.deleted_at IS NULL
      WHERE l.proveedor_factura_id=fid AND l.organization_id=empresa GROUP BY c.id ORDER BY c.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'pagina',pagina,'limite',50);
 ELSIF vista='duplicados_proveedor' THEN
   IF proveedor IS NULL OR nullif(btrim(args->>'folio'),'') IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT jsonb_build_object('total',count(*),'pagina',pagina,'siguientePagina',CASE WHEN count(*)>(pagina+1)*20 THEN pagina+1 END,
      'documentos',coalesce(jsonb_agg(public._ag06_factura(empresa,f.id)||
         jsonb_build_object('mismaFecha',f.fecha_emision=(args->>'fecha')::date) ORDER BY n)
        FILTER (WHERE n BETWEEN pagina*20+1 AND pagina*20+20),'[]')) INTO doc
   FROM (SELECT p.id,p.fecha_emision,row_number() over(order by p.fecha_emision,p.id) n FROM public.proveedor_facturas p
     WHERE p.organization_id=empresa AND p.proveedor_id=proveedor AND p.deleted_at IS NULL
      AND upper(trim(p.folio_proveedor))=upper(trim(args->>'folio'))) f;
   RETURN doc;
 ELSIF vista='embarque' THEN
   IF num_nonnulls(args->>'embarque',args->>'expediente')<>1 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT b.* INTO e FROM public.embarques b WHERE b.organization_id=empresa AND b.deleted_at IS NULL
    AND (b.id=(args->>'embarque')::uuid OR b.expediente=args->>'expediente');
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('embarque',e.id,'expediente',e.expediente,'estado',e.estado,'house',e.bl_house,'master',e.bl_master,'contenedor',e.contenedor,
    'pagina',pagina,'limite',50,
    'contenedores',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT c.numero_contenedor numero,c.bl_house house FROM public.embarque_contenedores c
      WHERE c.organization_id=empresa AND c.embarque_id=e.id AND c.deleted_at IS NULL ORDER BY c.orden,c.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'entrantes',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT a.id,a.proveedor_id proveedor,a.estado,a.folio_detectado folio,a.monto_declarado importe,
       a.moneda_declarada moneda,a.proveedor_factura_id factura,a.archivo_path IS NOT NULL "tienePDF"
      FROM public.embarque_facturas_entrantes a WHERE a.organization_id=empresa AND a.embarque_id=e.id AND a.deleted_at IS NULL
      ORDER BY a.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'costos',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT c.id,c.moneda,c.monto,c.estado_liquidacion estado,c.proveedor_id proveedor FROM public.conceptos_costo c
       WHERE c.organization_id=empresa AND c.embarque_id=e.id AND c.deleted_at IS NULL ORDER BY c.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'facturas',coalesce((SELECT jsonb_agg(public._ag06_factura(empresa,t.id)) FROM (
      SELECT p.id FROM public.proveedor_facturas p WHERE p.organization_id=empresa AND p.deleted_at IS NULL AND
       (p.embarque_id=e.id OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos l
         JOIN public.conceptos_costo c ON c.id=l.concepto_costo_id AND c.organization_id=empresa AND c.deleted_at IS NULL
         WHERE c.embarque_id=e.id AND l.organization_id=empresa AND l.proveedor_factura_id=p.id AND l.monto>0))
       ORDER BY p.id LIMIT 50 OFFSET pagina*50)t),'[]'));
 END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;
REVOKE ALL ON FUNCTION public._ag06_consulta(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Un apunte proveedor conserva todos sus comprobantes, incluso si se originó en un lote.
CREATE FUNCTION public._ag06_documentos(empresa uuid, mov public.bbva_movimientos)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('documentos',coalesce(jsonb_agg(jsonb_build_object(
  'tipo','pago','pago',p.id,'factura',p.factura,'folio',p.folio_proveedor,'interno',p.folio_interno,
  'expediente',p.expediente,'proveedor',p.proveedor_id,'nombreProveedor',p.proveedor_nombre,'monto',p.monto)
  ORDER BY p.id) FILTER(WHERE p.n<=50),'[]'),'documentosTruncados',count(*)>50)
 FROM (SELECT x.id,x.monto,f.id factura,f.folio_proveedor,f.folio_interno,e.expediente,f.proveedor_id,f.proveedor_nombre,
    row_number() OVER(ORDER BY x.id) n
   FROM public.pagos_proveedor x JOIN public.proveedor_facturas f ON f.organization_id=empresa
     AND f.id=x.proveedor_factura_id AND f.deleted_at IS NULL AND f.estado<>'Cancelada'
   LEFT JOIN public.embarques e ON e.organization_id=empresa AND e.id=f.embarque_id AND e.deleted_at IS NULL
   WHERE mov.organization_id=empresa AND x.organization_id=empresa AND x.deleted_at IS NULL AND NOT x.es_ajuste
    AND (x.id=mov.pago_proveedor_id OR x.lote_id=mov.pago_proveedor_lote_id)
    AND x.cuenta_bancaria_id=mov.cuenta_bancaria_id ORDER BY x.id LIMIT 51) p
$$;
REVOKE ALL ON FUNCTION public._ag06_documentos(uuid,public.bbva_movimientos) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public._ag09_partidas(uuid,uuid,jsonb) RENAME TO _ag09_partidas_0258;
CREATE FUNCTION public._ag09_partidas(empresa uuid,cuenta uuid,partidas jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(CASE WHEN num_nonnulls(m.pago_proveedor_id,m.pago_proveedor_lote_id)>0
   THEN d||public._ag06_documentos(empresa,m) ELSE d END ORDER BY n),'[]')
 FROM jsonb_array_elements(public._ag09_partidas_0258(empresa,cuenta,partidas)) WITH ORDINALITY t(d,n)
 JOIN public.bbva_movimientos m ON m.organization_id=empresa AND m.cuenta_bancaria_id=cuenta AND m.id=(d->>'movimiento')::uuid
$$;
REVOKE ALL ON FUNCTION public._ag09_partidas(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo cargos de proveedor en fecha y cuenta verificadas. No se recomienda por importe.
CREATE FUNCTION public._ag06_remesa(empresa uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e public.banco_evidencias; libre numeric; candidatos jsonb; total numeric; parcial boolean; retenida boolean;
BEGIN
 e:=public._ag09_linea(empresa,args);
 IF e.importe>=0 THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
 SELECT abs(e.importe)-coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
 INTO libre FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
 SELECT r.aclaracion OR r.historica OR r.contraparte IS NOT NULL INTO retenida FROM public.banco_revision r
  WHERE r.evidencia_id=e.id ORDER BY r.id DESC LIMIT 1;
 WITH lista AS MATERIALIZED (
  SELECT m.id,m.cargo-m.abono-coalesce((SELECT sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END)
    FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id),0) saldo,
    m.estado_conciliacion='Ignorado' ignorado,public._ag06_documentos(empresa,m) detalle,m.cargo-m.abono bruto
  FROM public.bbva_movimientos m WHERE m.organization_id=empresa AND m.cuenta_bancaria_id=e.cuenta_id
   AND m.fecha=e.fecha AND m.deleted_at IS NULL AND m.cargo>m.abono
   AND num_nonnulls(m.pago_proveedor_id,m.pago_proveedor_lote_id)=1
 ), opciones AS (
  SELECT l.*,row_number() over(order by l.id) n,
   NOT ignorado AND saldo>0 AND NOT (detalle->>'documentosTruncados')::boolean AND
    (SELECT sum((d->>'monto')::numeric)=l.bruto AND bool_and(d->>'proveedor'=args->>'proveedor')
       FROM jsonb_array_elements(l.detalle->'documentos') d) elegible
  FROM lista l WHERE EXISTS(SELECT FROM jsonb_array_elements(l.detalle->'documentos') d
    WHERE d->>'proveedor'=args->>'proveedor') ORDER BY l.id LIMIT 101
 )
 SELECT coalesce(jsonb_agg(detalle||jsonb_build_object('movimiento',id,'linea',e.id,'fecha',e.fecha,
   'disponible',saldo,'elegible',elegible,'motivoElegibilidad',CASE WHEN ignorado THEN 'ignorado'
   WHEN saldo<=0 THEN 'sin_saldo' WHEN NOT elegible THEN 'revisar_lote' ELSE 'cotejar_soporte' END)
   ORDER BY id) FILTER(WHERE n<=100),'[]'),coalesce(sum(saldo) FILTER(WHERE elegible),0),count(*)>100
 INTO candidatos,total,parcial FROM opciones;
 RETURN jsonb_build_object('cuenta',e.cuenta_id,'statementId',args->'statementId','version',args->'version',
  'linea',e.id,'desde',e.fecha,'fecha',e.fecha,'moneda',e.moneda,'importeBanco',e.importe,'pendiente',libre,
  'partidas',candidatos,'incompleta',parcial,'enRevision',coalesce(retenida,false),
  'sumaCandidatos',CASE WHEN NOT parcial THEN total END,'diferencia',CASE WHEN NOT parcial THEN libre-total END);
END $$;
REVOKE ALL ON FUNCTION public._ag06_remesa(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public._mcp_consulta(uuid,jsonb) RENAME TO _mcp_consulta_0258;
CREATE FUNCTION public._mcp_consulta(p_org uuid,p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb;docs jsonb;
BEGIN
 IF p_datos->>'vista' IN ('embarque','expediente_proveedor','duplicados_proveedor') THEN
   RETURN public._ag06_consulta(p_org,p_datos);
 ELSIF p_datos->>'vista'='remesa_proveedor' THEN RETURN public._ag06_remesa(p_org,p_datos); END IF;
 r:=public._mcp_consulta_0258(p_org,p_datos);
 IF NOT (p_datos?'vista') AND p_datos ?| ARRAY['folio','uuid','folioRep'] AND jsonb_typeof(r->'documentos')='array' THEN
  SELECT coalesce(jsonb_agg(CASE WHEN d->>'accion'='pago' THEN d||public._ag06_factura(p_org,(d->>'id')::uuid)
    ELSE d END ORDER BY n),'[]') INTO docs FROM jsonb_array_elements(r->'documentos') WITH ORDINALITY x(d,n);
  r:=r||jsonb_build_object('documentos',docs);
  IF (r->>'ambiguo')::boolean AND EXISTS(SELECT FROM jsonb_array_elements(docs) d WHERE d->>'accion'='pago' AND d->>'uuid' IS NULL)
   THEN r:=r||'{"siguientePaso":"verificar_proveedor_folio_y_embarque"}'::jsonb; END IF;
 END IF;
 IF p_datos?'posibilidades' AND EXISTS(SELECT FROM public.banco_evidencias e WHERE e.id=(p_datos->>'linea')::uuid
  AND e.organization_id=p_org AND e.importe<0) THEN
  r:=jsonb_set(r,'{posibilidades,consultaProveedor}','true');
 END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public._mcp_consulta(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La propuesta no crea facturas. El alta conserva todas las comprobaciones del buzón.
CREATE FUNCTION public._ag06_captura(empresa uuid, datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE d public.embarque_facturas_entrantes; costo public.conceptos_costo; e public.embarques;
 monto numeric:=(datos->>'importe')::numeric; folio text:=btrim(datos->>'folio'); dia date:=(datos->>'fecha')::date;
BEGIN
 SELECT a.* INTO d FROM public.embarque_facturas_entrantes a JOIN public.proveedores p
  ON p.id=a.proveedor_id AND p.organization_id=empresa AND p.deleted_at IS NULL AND p.origen_proveedor='Extranjero'
  WHERE a.id=(datos->>'entrante')::uuid AND a.organization_id=empresa AND a.deleted_at IS NULL AND a.estado='por_capturar'
   AND a.proveedor_id=(datos->>'proveedor')::uuid AND a.embarque_id=(datos->>'embarque')::uuid
   AND a.xml_path IS NULL AND a.uuid_fiscal IS NULL AND a.proveedor_factura_id IS NULL AND lower(a.archivo_path) LIKE '%.pdf' FOR SHARE OF a,p;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 SELECT * INTO e FROM public.embarques b WHERE b.organization_id=empresa AND b.id=d.embarque_id AND b.deleted_at IS NULL
   AND b.estado::text NOT IN ('Cerrado','Cancelado') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 SELECT * INTO costo FROM public.conceptos_costo c WHERE c.id=(datos->>'costo')::uuid AND c.organization_id=empresa
   AND c.embarque_id=e.id AND c.proveedor_id=d.proveedor_id AND c.deleted_at IS NULL AND c.estado_liquidacion='Pendiente'
   AND c.moneda::text=datos->>'moneda' AND c.monto=(datos->>'importe')::numeric FOR SHARE;
 IF NOT FOUND OR datos->>'moneda' IS DISTINCT FROM 'USD' OR monto<=0 OR monto<>round(monto,2)
   OR coalesce((datos->>'tipoCambio')::numeric,0)<=1 OR (datos->>'tipoCambio')::numeric>=1000 OR (datos->>'tipoCambio')::numeric<>round((datos->>'tipoCambio')::numeric,6) OR dia IS NULL OR dia>public.fecha_negocio_mx()
   OR coalesce(length(folio),0) NOT BETWEEN 1 AND 80 OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos l
       WHERE l.organization_id=empresa AND l.concepto_costo_id=costo.id AND l.monto>0)
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF EXISTS(SELECT FROM public.proveedor_facturas f WHERE f.organization_id=empresa AND f.deleted_at IS NULL
   AND f.proveedor_id=d.proveedor_id AND upper(trim(f.folio_proveedor))=upper(trim(datos->>'folio')) AND f.estado<>'Cancelada')
 THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
 RETURN jsonb_build_object('fecha',dia,'documento',folio,'importe',monto,'tipoCambio',datos->'tipoCambio','moneda',costo.moneda,
    'entrante',d.id,'embarque',e.id,'expediente',e.expediente,'costo',costo.id,'concepto',costo.concepto,'proveedor',d.proveedor_id,
    'revision',encode(sha256(convert_to(jsonb_build_array(d.updated_at,d.archivo_hash,e.updated_at,costo.updated_at)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public._ag06_captura(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public._mcp_resumen(uuid,jsonb) RENAME TO _mcp_resumen_0258;
CREATE FUNCTION public._mcp_resumen(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE tipo text:=p_datos->>'accion'; c public.cuentas_bancarias; r jsonb;
BEGIN
 IF tipo IS NULL OR tipo NOT IN ('reasignar','pago_historico','factura_proveedor') THEN
   RETURN public._mcp_resumen_0258(p_org,p_datos);
 END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.id=(p_datos->>'cuenta')::uuid AND b.organization_id=p_org
  AND b.deleted_at IS NULL AND b.activa AND b.moneda::text IN ('MXN','USD');
 IF NOT FOUND OR coalesce(length(trim(p_datos->>'motivo')),0) NOT BETWEEN 20 AND 400 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF tipo='reasignar' THEN
  r:=public._ag06_reasignacion(p_org,(p_datos->>'factura')::uuid,(p_datos->>'destino')::uuid,(p_datos->>'costo')::uuid);
 ELSIF tipo='pago_historico' THEN
  r:=public._ag06_pago_resumen(p_org,p_datos);
 ELSE r:=public._ag06_captura(p_org,p_datos); END IF;
 IF r IS NULL THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 RETURN r||jsonb_build_object('cuenta',c.id,'accion',tipo,'motivo',btrim(p_datos->>'motivo'),
   'fecha',coalesce(r->>'fecha',(SELECT f.fecha_emision::text FROM public.proveedor_facturas f WHERE f.organization_id=p_org AND f.id=(p_datos->>'factura')::uuid)));
END $$;
REVOKE ALL ON FUNCTION public._mcp_resumen(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La bandeja enlaza a Compras o Tesorería. El diálogo bancario general no decide propuestas de CxP.
DO $bandeja$
DECLARE cuerpo text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 ancla text:=$a$x.resumen->>'fecha' AS fecha,$a$;
 guardia text:=$a$IF NOT FOUND OR p_accion NOT IN ('detalle','aprobar','rechazar','devolver')$a$;
BEGIN
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR cardinality(string_to_array(cuerpo,guardia))<>2 THEN RAISE EXCEPTION 'LC_0260_BANDEJA'; END IF;
 cuerpo:=replace(cuerpo,ancla,ancla||$b$
  CASE WHEN x.datos->>'accion'='reasignar' THEN x.datos->>'factura' END AS factura,
  CASE WHEN x.datos->>'accion'='pago_historico' THEN x.datos->>'linea' END AS linea,$b$);
 EXECUTE replace(cuerpo,guardia,guardia||$b$ OR s.datos->>'accion' IN ('reasignar','pago_historico','factura_proveedor')$b$);
END $bandeja$;
--> statement-breakpoint
-- Una propuesta personal sólo se ofrece a quien puede revisarla en la aplicación.
DO $perfil$
DECLARE cuerpo text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 ancla text:=$a$clave_req:=(p_datos->>'clave')::uuid;$a$;
BEGIN
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0260_PERFIL'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$
   IF p_datos->>'accion' IN ('reasignar','factura_proveedor') AND
      coalesce(a.perfil->>'rol','') NOT IN ('contador','admin','admin_org')
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   $b$||ancla);
END $perfil$;
--> statement-breakpoint
CREATE FUNCTION public.ag06_propuesta(p_id uuid,p_accion text,p_version text DEFAULT NULL,p_factura uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); s public.mcp_solicitudes; k public.mcp_accesos;
 dato jsonb; tipo text; ficha jsonb; estado text; actual jsonb; factura_id uuid; salida jsonb; entregada boolean;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR empresa IS NULL OR actor IS NULL OR
   NOT public.conciliacion_habilitada(empresa) OR p_accion IS NULL OR p_accion NOT IN ('detalle','aprobar','rechazar')
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.mcp_solicitudes a WHERE a.id=p_id AND a.persona=actor AND a.org=empresa FOR UPDATE;
 IF NOT FOUND OR s.datos->>'accion' NOT IN ('reasignar','pago_historico','factura_proveedor') THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO k FROM public.mcp_accesos a WHERE a.id=s.acceso AND a.org=empresa AND a.persona=actor
  AND a.revocado IS NULL AND a.preparar FOR SHARE;
 IF NOT FOUND OR k.perfil IS DISTINCT FROM public._mcp_perfil(empresa,actor)
    OR NOT public.has_any_role_in_org_exact(actor,CASE WHEN s.datos->>'accion'='pago_historico'
      THEN ARRAY['contador','admin','admin_org','tesorero']::public.app_role[]
      ELSE ARRAY['contador','admin','admin_org']::public.app_role[] END,empresa)
    THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 dato:=s.datos; tipo:=dato->>'accion';
 IF p_factura IS NOT NULL AND (tipo<>'factura_proveedor' OR p_accion<>'aprobar') THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 estado:=coalesce(s.acuse->>'estado',
   CASE WHEN least(s.vence,k.vence)<=clock_timestamp() THEN 'vencida' ELSE 'pendiente' END);
 IF tipo='factura_proveedor' THEN
   SELECT t.proveedor_factura_id INTO factura_id FROM public.embarque_facturas_entrantes t
    WHERE t.organization_id=empresa AND t.id=(dato->>'entrante')::uuid AND t.estado='capturada' AND t.deleted_at IS NULL FOR SHARE;
 END IF;
 IF p_accion='detalle' THEN
  IF estado='pendiente' AND factura_id IS NULL THEN
    BEGIN
      actual:=public._mcp_resumen(empresa,dato);
      IF actual IS DISTINCT FROM s.resumen THEN estado:='desactualizada'; END IF;
    EXCEPTION WHEN raise_exception OR invalid_parameter_value THEN estado:='desactualizada'; END;
  END IF;
  ficha:=jsonb_build_object('id',s.id,'version',s.version,'accion',tipo,'estado',estado,'datos',dato,'resumen',s.resumen,'acuse',s.acuse);
  RETURN CASE WHEN factura_id IS NOT NULL THEN ficha||jsonb_build_object('facturaId',factura_id) ELSE ficha END;
 END IF;
 IF p_version IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF s.acuse IS NOT NULL THEN
  IF (estado='registrada') IS DISTINCT FROM (p_accion='aprobar') OR p_factura IS NOT NULL AND s.acuse->>'factura' IS DISTINCT FROM p_factura::text
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
  RETURN s.acuse->'resultado';
 END IF;
 IF estado<>'pendiente' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF p_accion='rechazar' THEN
  IF factura_id IS NOT NULL THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
  salida:='{"estado":"rechazada"}';estado:='rechazada';
 ELSE
   IF tipo='factura_proveedor' THEN
     SELECT EXISTS(SELECT FROM public.proveedor_facturas f
       WHERE f.organization_id=empresa AND f.id=factura_id AND f.deleted_at IS NULL AND f.estado<>'Cancelada'
        AND f.proveedor_id=(dato->>'proveedor')::uuid AND f.embarque_id=(dato->>'embarque')::uuid
        AND f.fecha_emision=(dato->>'fecha')::date AND upper(trim(f.folio_proveedor))=upper(trim(dato->>'folio'))
        AND f.total=(dato->>'importe')::numeric AND f.moneda::text=dato->>'moneda'
        AND f.tipo_cambio_usd=(dato->>'tipoCambio')::numeric AND
         (SELECT sum(c.monto*coalesce(c.cantidad,1)) FROM public.proveedor_facturas_conceptos c
           WHERE c.organization_id=empresa AND c.proveedor_factura_id=f.id AND c.concepto_costo_id=(dato->>'costo')::uuid)=f.total)
      INTO entregada;
     IF p_factura IS NULL OR p_factura IS DISTINCT FROM factura_id OR NOT entregada THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
     salida:=jsonb_build_object('estado','registrado','factura',p_factura);
   ELSE
     actual:=public._mcp_resumen(empresa,dato);
     IF actual IS DISTINCT FROM s.resumen THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
     IF tipo='reasignar' THEN
       salida:=public.ag06_reasignar((dato->>'factura')::uuid,(dato->>'destino')::uuid,
          (dato->>'costo')::uuid,actual->>'version',dato->>'motivo',s.id);
     ELSE
       salida:=public.ag06_pago_historico(empresa,dato,actual->>'version',s.id,true);
     END IF;
   END IF;
   IF salida->>'estado' IS DISTINCT FROM 'registrado' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   estado:='registrada';
 END IF;
 UPDATE public.mcp_solicitudes SET acuse=jsonb_build_object('solicitud',s.id,'fecha',clock_timestamp(),'estado',estado,
   'autor',s.persona,'responsable',actor,'version',s.version,'factura',coalesce(p_factura,(dato->>'factura')::uuid),
   'pago',salida->'pago','movimiento',salida->'movimiento','vinculo',salida->'vinculo','resultado',salida)
  WHERE id=s.id AND acuse IS NULL;
 RETURN salida;
END $$;
REVOKE ALL ON FUNCTION public.ag06_propuesta(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag06_propuesta(uuid,text,text,uuid) TO authenticated;