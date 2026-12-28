-- Corrección del espejo del auxiliar. El importe y las aplicaciones originales son historia.
-- Impide usar simultáneamente el lote pendiente y los cobros que vuelven a aparecer.
CREATE FUNCTION public._lote_pendiente(org_ uuid, lote_ uuid, pago_ uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS (
   SELECT FROM public.bbva_movimientos m WHERE m.organization_id=org_ AND m.deleted_at IS NULL
    AND m.pago_factura_lote_id IN (
     SELECT lote_ WHERE lote_ IS NOT NULL
     UNION ALL
     SELECT b.lote_id FROM public.pagos_factura i JOIN public.pagos_factura b
      ON b.organization_id=i.organization_id AND b.factura_id=i.factura_id AND b.lote_id IS NOT NULL
      AND b.deleted_at IS NOT NULL AND b.fecha_pago=i.fecha_pago AND b.moneda=i.moneda AND b.monto=i.monto
     WHERE i.organization_id=org_ AND i.id=pago_ AND i.deleted_at IS NULL AND i.lote_id IS NULL
    )
    AND m.abono IS DISTINCT FROM (SELECT sum(p.monto) FROM public.pagos_factura p
      WHERE p.organization_id=org_ AND p.lote_id=m.pago_factura_lote_id
        AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep))
 );
$$;
--> statement-breakpoint
CREATE FUNCTION public._guardar_vinculo_lote() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m public.bbva_movimientos;
BEGIN
 SELECT * INTO STRICT m FROM public.bbva_movimientos WHERE id=NEW.movimiento_id FOR UPDATE;
 IF public._lote_pendiente(m.organization_id,m.pago_factura_lote_id,m.pago_factura_id)
 THEN RAISE EXCEPTION 'LC_LOTE_PENDIENTE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER banco_validar_lote BEFORE INSERT ON public.banco_aplicaciones
 FOR EACH ROW WHEN (NEW.reverso IS NULL) EXECUTE FUNCTION public._guardar_vinculo_lote();
--> statement-breakpoint
-- Solo espejos de sistema inequívocos, sin vínculos vigentes con un extracto.
CREATE FUNCTION public._lote_revision(org_ uuid, lote_ uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 l public.pagos_factura_lote; m public.bbva_movimientos; c public.cuentas_bancarias;
 p public.pagos_factura; otro public.pagos_factura; i public.bbva_movimientos; f public.facturas;
 filas jsonb:='[]'; usados uuid[]:='{}'; total numeric:=0; vigentes numeric:=0; bajas int:=0;
 problema text; vista jsonb; pausa boolean; version_ text; numero integer:=0;
BEGIN
 SELECT * INTO l FROM public.pagos_factura_lote WHERE organization_id=org_ AND id=lote_ AND deleted_at IS NULL;
 IF NOT FOUND OR l.cuenta_bancaria_id IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT c FROM public.cuentas_bancarias WHERE organization_id=org_ AND id=l.cuenta_bancaria_id;
 SELECT * INTO STRICT m FROM public.bbva_movimientos WHERE organization_id=org_ AND pago_factura_lote_id=l.id AND deleted_at IS NULL;
 SELECT state='paused' AND history_month IS NULL AND conciliacion_2027 INTO pausa FROM public.lp_connections WHERE org=org_;
 IF m.origen<>'sistema' OR m.hash_dedupe<>'cobro-lote-'||l.id::text OR m.cargo<>0 OR m.saldo IS NOT NULL
   OR m.cuenta_bancaria_id<>c.id OR m.fecha<>l.fecha_pago OR m.estado_conciliacion<>'Conciliado'
   OR num_nonnulls(m.pago_factura_id,m.traspaso_id,m.pago_proveedor_id,m.pago_proveedor_lote_id,m.anticipo_proveedor_id)>0
   OR c.moneda<>l.moneda OR NOT c.activa OR c.deleted_at IS NOT NULL OR l.forma_pago<>'03'
 THEN problema:='origen'; END IF;
 IF l.fecha_pago<=public.cierre_periodo_fecha(org_) OR l.fecha_pago>public.fecha_negocio_mx()
    OR l.fecha_pago<c.fecha_saldo_inicial THEN problema:='periodo'; END IF;
 IF pausa IS NOT TRUE THEN problema:='pausa'; END IF;
 FOR p IN SELECT * FROM public.pagos_factura WHERE organization_id=org_ AND lote_id=l.id ORDER BY id LOOP
   otro:=NULL; i:=NULL;
   numero:=numero+1;
   IF numero>100 THEN RAISE EXCEPTION 'LC_LOTE_LIMITE'; END IF;
   SELECT * INTO STRICT f FROM public.facturas WHERE id=p.factura_id AND organization_id=org_;
   IF f.deleted_at IS NOT NULL OR f.estado NOT IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
     OR f.cliente_id IS DISTINCT FROM l.cliente_id OR p.fecha_pago<>l.fecha_pago OR p.moneda<>l.moneda
     OR p.monto<=0 OR p.monto<>round(p.monto,2) OR p.forma_pago<>'03'
     OR (p.cuenta_bancaria_id IS NOT NULL AND p.cuenta_bancaria_id<>c.id)
   THEN problema:='origen'; END IF;
   total:=total+p.monto;
   IF p.deleted_at IS NULL THEN
     vigentes:=vigentes+p.monto;
     IF public.pago_rep_anulado(p.estado_rep) OR p.rep_cancelado_en IS NOT NULL OR p.rep_cancellation_status<>'none'
        OR p.estado_rep NOT IN ('Timbrado','NoAplica','Pendiente') OR p.facturapi_rep_claim_at IS NOT NULL OR p.facturapi_rep_pendiente_id IS NOT NULL
     THEN problema:='fiscal'; END IF;
   ELSE
     bajas:=bajas+1;
     BEGIN
       SELECT * INTO STRICT otro FROM public.pagos_factura x WHERE x.organization_id=org_ AND x.factura_id=p.factura_id
        AND x.deleted_at IS NULL AND x.lote_id IS NULL AND x.fecha_pago=p.fecha_pago AND x.moneda=p.moneda
        AND x.monto=p.monto;
       SELECT * INTO STRICT i FROM public.bbva_movimientos b WHERE b.organization_id=org_ AND b.deleted_at IS NULL
         AND (b.pago_factura_id=otro.id OR b.hash_dedupe='cobro-'||otro.id::text);
       IF otro.id=ANY(usados) OR otro.cuenta_bancaria_id IS DISTINCT FROM c.id OR otro.forma_pago<>'03'
         OR otro.monto_aplicado_factura IS DISTINCT FROM p.monto_aplicado_factura
         OR i.origen<>'sistema' OR i.pago_factura_id IS DISTINCT FROM otro.id OR i.hash_dedupe<>'cobro-'||otro.id::text
         OR i.cuenta_bancaria_id<>c.id OR i.abono<>p.monto OR i.cargo<>0 OR i.fecha<>l.fecha_pago OR i.saldo IS NOT NULL
         OR i.estado_conciliacion<>'Conciliado' OR num_nonnulls(i.pago_factura_lote_id,i.pago_proveedor_id,
           i.pago_proveedor_lote_id,i.traspaso_id,i.anticipo_proveedor_id)>0
       THEN problema:='reemplazo'; END IF;
       IF p.uuid_rep IS NOT NULL OR otro.rep_cancelado_en IS NOT NULL OR otro.rep_cancellation_status<>'none'
         OR otro.estado_rep NOT IN ('Timbrado','NoAplica','Pendiente') OR otro.facturapi_rep_claim_at IS NOT NULL
         OR otro.facturapi_rep_pendiente_id IS NOT NULL
       THEN problema:='fiscal'; END IF;
       usados:=array_append(usados,otro.id);
     EXCEPTION WHEN no_data_found OR too_many_rows THEN
       problema:='reemplazo'; otro:=NULL; i:=NULL;
     END;
   END IF;
   filas:=filas||jsonb_build_array(jsonb_build_object('factura',f.id,'folio',f.numero,'uuid',f.uuid_fiscal,
     'monto',p.monto,'pago',p.id,'baja',p.deleted_at IS NOT NULL,'reemplazo',otro.id,'individual',i.id,
     'rep',CASE WHEN p.deleted_at IS NULL THEN p.estado_rep ELSE otro.estado_rep END,
     'folioRep',CASE WHEN p.deleted_at IS NULL THEN p.folio_rep ELSE otro.folio_rep END,
     'version',md5(jsonb_build_array(p,otro,i,f.estado,f.updated_at)::text)));
 END LOOP;
 IF EXISTS (SELECT FROM public.banco_aplicaciones a WHERE a.reverso IS NULL AND (a.movimiento_id=m.id OR
   a.movimiento_id IN (SELECT (j->>'individual')::uuid FROM jsonb_array_elements(filas) j))
   AND NOT EXISTS (SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id)) THEN problema:='vinculo'; END IF;
 IF total<>l.monto_total OR vigentes<=0 OR m.abono<>total OR bajas=0 THEN problema:='origen'; END IF;
 IF m.abono=vigentes THEN problema:='equilibrado'; END IF;
 version_:=encode(sha256(convert_to(jsonb_build_array(l,m,c.id,c.fecha_saldo_inicial,filas,problema)::text,'UTF8')),'hex');
 vista:=jsonb_build_object('lote',l.id,'cuenta',c.id,'banco',c.alias,'movimiento',m.id,'fecha',l.fecha_pago,
   'moneda',l.moneda,'original',l.monto_total,'auxiliar',m.abono,'vigente',vigentes,'diferencia',m.abono-vigentes,
   'bajas',bajas,'aplicaciones',filas,'bloqueo',problema,'revision',version_);
 RETURN vista;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'LC_LOTE_ORIGEN';
END $$;
--> statement-breakpoint
CREATE FUNCTION public.banco_revisar_lote(p_lote uuid,p_version text,p_motivo text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org_ uuid:=public.org_scope(); actor uuid:=auth.uid(); l public.pagos_factura_lote; v jsonb; m public.bbva_movimientos;
BEGIN
 PERFORM 1 FROM public.organization_members o WHERE o.user_id=actor AND o.organization_id=org_
  AND o.role::text IN ('admin','admin_org','tesorero','contador') FOR SHARE;
 IF NOT FOUND OR public.rls_tenant_scope_ok(org_) IS NOT TRUE OR NOT EXISTS (
   SELECT FROM public.lp_connections x WHERE x.org=org_ AND x.conciliacion_2027)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_version IS NULL THEN RETURN public._lote_revision(org_,p_lote); END IF;
 IF coalesce(length(btrim(p_motivo)),0) NOT BETWEEN 10 AND 400 THEN RAISE EXCEPTION 'MCP_MOTIVO'; END IF;
 PERFORM 1 FROM public.lp_connections WHERE org=org_ FOR SHARE;
 SELECT * INTO STRICT l FROM public.pagos_factura_lote WHERE id=p_lote AND organization_id=org_ FOR UPDATE;
 PERFORM 1 FROM public.cuentas_bancarias WHERE id=l.cuenta_bancaria_id AND organization_id=org_ FOR UPDATE;
 PERFORM 1 FROM public.facturas f WHERE f.organization_id=org_ AND f.id IN
  (SELECT p.factura_id FROM public.pagos_factura p WHERE p.lote_id=l.id AND p.organization_id=org_) ORDER BY f.id FOR UPDATE;
 PERFORM 1 FROM public.pagos_factura x WHERE x.organization_id=org_ AND x.factura_id IN
  (SELECT p.factura_id FROM public.pagos_factura p WHERE p.lote_id=l.id AND p.organization_id=org_) ORDER BY x.id FOR UPDATE;
 PERFORM 1 FROM public.bbva_movimientos b WHERE b.organization_id=org_
  AND b.cuenta_bancaria_id=l.cuenta_bancaria_id AND b.fecha=l.fecha_pago ORDER BY b.id FOR UPDATE;
 v:=public._lote_revision(org_,p_lote);
 IF v->>'bloqueo' IS NOT NULL OR v->>'revision' IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 SELECT * INTO STRICT m FROM public.bbva_movimientos WHERE id=(v->>'movimiento')::uuid AND organization_id=org_;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(org_,actor,'corregir_lote_cobro','tesoreria',l.id,'Corrección de lote de cobros',
   jsonb_build_object('antes',to_jsonb(m),'revision',v,'despues',v->'vigente','motivo',btrim(p_motivo)));
 UPDATE public.bbva_movimientos SET abono=(v->>'vigente')::numeric,
   concepto='Cobro en lote ('||(jsonb_array_length(v->'aplicaciones')-(v->>'bajas')::int)||' vigentes de '||
     jsonb_array_length(v->'aplicaciones')||')'||coalesce(substring(m.concepto from '( — .*)$'),''),
   motivo_ignorar='Importe del lote corregido con respaldo en bitácora'
 WHERE id=m.id AND organization_id=org_ AND abono=m.abono AND deleted_at IS NULL;
 IF NOT FOUND OR public._lote_pendiente(org_,l.id,NULL) THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 RETURN jsonb_build_object('lote',l.id,'movimiento',m.id,'anterior',m.abono,'actual',v->'vigente','revision',p_version);
END $$;
--> statement-breakpoint
CREATE FUNCTION public._lote_consultar(org_ uuid, d jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cuenta_ uuid:=(d->>'cuenta')::uuid; dia date:=(d->>'fecha')::date; v jsonb;
BEGIN
 IF NOT EXISTS (SELECT FROM public.cuentas_bancarias c WHERE c.organization_id=org_ AND c.id=cuenta_
  AND c.deleted_at IS NULL AND c.activa) THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF d->>'lote' IS NULL THEN
   IF dia IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   RETURN jsonb_build_object('cuenta',cuenta_,'fecha',dia,'lotes',coalesce((SELECT jsonb_agg(q) FROM (
    SELECT m.pago_factura_lote_id lote,m.abono auxiliar,public._lote_pendiente(org_,m.pago_factura_lote_id,NULL) pendiente
     FROM public.bbva_movimientos m WHERE m.organization_id=org_ AND m.cuenta_bancaria_id=cuenta_ AND m.fecha=dia
     AND m.deleted_at IS NULL AND m.pago_factura_lote_id IS NOT NULL ORDER BY m.id LIMIT 100) q),'[]'));
 END IF;
 v:=public._lote_revision(org_,(d->>'lote')::uuid);
 IF v->>'cuenta' IS DISTINCT FROM cuenta_::text OR v->>'fecha' IS DISTINCT FROM dia::text
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN v;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_resumen(p_org uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v jsonb;
BEGIN
 IF p_datos->>'accion'='corregir_lote' THEN
   v:=public._lote_consultar(p_org,p_datos);
   IF v->>'lote' IS NULL OR v->>'bloqueo' IS NOT NULL OR v->>'revision' IS DISTINCT FROM p_datos->>'revision'
     OR coalesce(length(btrim(p_datos->>'motivo')),0) NOT BETWEEN 10 AND 400
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   RETURN v||jsonb_build_object('accion','corregir_lote','motivo',btrim(p_datos->>'motivo'));
 END IF;
 IF p_datos->>'accion' IN ('vincular','vinculos') AND EXISTS (
   SELECT FROM jsonb_array_elements(coalesce(p_datos->'partidas',jsonb_build_array(p_datos))) j
   JOIN public.bbva_movimientos b ON b.id=coalesce(j->>'movimiento',j->>'destino')::uuid
   WHERE b.organization_id=p_org AND public._lote_pendiente(p_org,b.pago_factura_lote_id,b.pago_factura_id))
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF p_datos->>'accion'='vinculos' THEN RETURN public._mcp_resumen_vinculos(p_org,p_datos); END IF;
 RETURN public._mcp_resumen_0220(p_org,p_datos);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_aplicar(p_s public.mcp_solicitudes) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb:=p_s.resumen;
BEGIN
 IF r->>'accion'='corregir_lote' THEN
   IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
     OR p_s.vence<=clock_timestamp() OR r->>'cuenta' IS DISTINCT FROM p_s.cuenta::text THEN RAISE EXCEPTION 'MCP_ACCESO'; END IF;
   RETURN public.banco_revisar_lote((r->>'lote')::uuid,r->>'revision',r->>'motivo') - 'revision';
 END IF;
 IF r->>'accion' IS DISTINCT FROM 'vinculos' THEN RETURN public._mcp_aplicar_0220(p_s); END IF;
 IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
   OR NOT public.rls_tenant_scope_ok(p_s.org) OR NOT public.es_escritor_financiero(auth.uid())
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM public.banco_operar(p_s.cuenta,'confirmar',jsonb_build_object('solicitud',p_s.id,
   'modo',r->>'modo','partidas',r->'partidas'));
 RETURN jsonb_build_object('vinculos',(SELECT jsonb_agg(jsonb_build_object(
   'id',a.id,'linea',a.evidencia_id,'movimiento',a.movimiento_id,'importe',a.importe) ORDER BY a.id)
   FROM public.banco_aplicaciones a WHERE a.solicitud=p_s.id));
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_consulta(p_org uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 CASE p_datos->>'vista'
   WHEN 'lote_cobro' THEN RETURN public._lote_consultar(p_org,p_datos);
   WHEN 'cobertura' THEN RETURN public._mcp_cobertura_bancaria(p_org,p_datos);
   WHEN 'envios' THEN RETURN public._mcp_envios(p_org,p_datos);
   WHEN 'correccion_cobro' THEN RETURN public._mcp_correccion_cobro(p_org,p_datos);
   WHEN 'resumen_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   WHEN 'detalle_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   ELSE
     IF p_datos ? 'vista' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     IF p_datos ?| ARRAY['folio','uuid'] THEN RETURN public._mcp_documentos(p_org,p_datos); END IF;
     RETURN public._mcp_consulta_0220(p_org,p_datos);
 END CASE;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._lote_pendiente(uuid,uuid,uuid),public._guardar_vinculo_lote(),
 public._lote_revision(uuid,uuid),public._lote_consultar(uuid,jsonb),public.banco_revisar_lote(uuid,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_revisar_lote(uuid,text,text) TO authenticated;
--> statement-breakpoint
-- Conserva íntegra la definición instalada de las tres lecturas salvo proyecciones
-- puntuales. Si cambia cualquiera de los anclajes, aborta la transacción.
DO $parche$
DECLARE origen text; destino text;
BEGIN
 origen:=pg_get_functiondef('public.estado_cuenta_bancario(uuid,date,date)'::regprocedure);
 destino:=replace(origen,'m.pago_factura_id, m.pago_proveedor_id,','m.pago_factura_id, m.pago_factura_lote_id, m.pago_proveedor_id,');
 IF destino=origen OR origen LIKE '%m.pago_factura_lote_id%' THEN RAISE EXCEPTION 'LC_LOTE_AUXILIAR'; END IF;
 EXECUTE destino;

 origen:=pg_get_functiondef('public.libro_pagos(date,date,uuid)'::regprocedure);
 destino:=replace(origen,'pf.cuenta_bancaria_id,',$sql$COALESCE(pf.cuenta_bancaria_id, (SELECT l.cuenta_bancaria_id
        FROM public.pagos_factura_lote l WHERE l.id=pf.lote_id AND l.organization_id=pf.organization_id
        AND l.deleted_at IS NULL)) AS cuenta_bancaria_id,$sql$);
 IF destino=origen OR origen LIKE '%l.id=pf.lote_id AND l.organization_id=pf.organization_id%' THEN RAISE EXCEPTION 'LC_LOTE_LIBRO'; END IF;
 EXECUTE destino;

 origen:=pg_get_functiondef('public.banco_operar(uuid,text,jsonb)'::regprocedure);
 destino:=replace(origen,'AND abs(m.abono-m.cargo)>coalesce(u.total,0)',
   'AND NOT public._lote_pendiente(org,m.pago_factura_lote_id,m.pago_factura_id) AND abs(m.abono-m.cargo)>coalesce(u.total,0)');
 IF destino=origen OR strpos(destino,'''movimientos'',coalesce((SELECT jsonb_agg(jsonb_build_object(''id'',m.id')=0
 THEN RAISE EXCEPTION 'LC_LOTE_BANCO'; END IF;
 destino:=replace(destino,'''movimientos'',coalesce((SELECT jsonb_agg(jsonb_build_object(''id'',m.id',
   $sql$'fechasLotePendiente',coalesce((SELECT jsonb_agg(DISTINCT x.fecha) FROM public.bbva_movimientos x
      WHERE x.organization_id=org AND x.cuenta_bancaria_id=p_cuenta AND x.deleted_at IS NULL
      AND x.fecha BETWEEN inicio AND fin AND x.pago_factura_lote_id IS NOT NULL
      AND public._lote_pendiente(org,x.pago_factura_lote_id,NULL)),'[]'),
     'movimientos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id$sql$);
 IF destino=origen OR origen LIKE '%public._lote_pendiente%' THEN RAISE EXCEPTION 'LC_LOTE_BANCO'; END IF;
 EXECUTE destino;
END $parche$;
