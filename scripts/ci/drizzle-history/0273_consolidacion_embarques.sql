-- Consolidación de una duplicidad documental de importación. No procesa filas históricas.
-- El único escritor es la decisión de una persona administradora en mcp_erp.
CREATE TABLE public.embarque_consolidaciones (
 solicitud uuid PRIMARY KEY REFERENCES public.mcp_solicitudes(id),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 origen uuid UNIQUE NOT NULL REFERENCES public.embarques(id),
 destino uuid NOT NULL REFERENCES public.embarques(id),
 actor uuid NOT NULL,
 creado timestamptz NOT NULL DEFAULT now(),
 antes jsonb NOT NULL,
 CHECK(origen<>destino)
);
CREATE INDEX embarque_consolidaciones_destino ON public.embarque_consolidaciones(organization_id,destino);
ALTER TABLE public.embarque_consolidaciones ENABLE ROW LEVEL SECURITY;
CREATE POLICY consolidacion_scope ON public.embarque_consolidaciones AS RESTRICTIVE TO authenticated
 USING(public.rls_tenant_scope_ok(organization_id)) WITH CHECK(false);
REVOKE ALL ON TABLE public.embarque_consolidaciones FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- No se publica el expediente de auditoría ni rutas privadas. La misma lectura
-- exige membresía interna activa y coincidencia de organización en ambos extremos.
CREATE FUNCTION public.embarque_consolidacion(p_org uuid,p_embarque uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('origen',jsonb_build_object('id',a.id,'folio',a.expediente),
                           'destino',jsonb_build_object('id',b.id,'folio',b.expediente))
 FROM public.embarque_consolidaciones v
 JOIN public.embarques a ON a.id=v.origen AND a.organization_id=v.organization_id
 JOIN public.embarques b ON b.id=v.destino AND b.organization_id=v.organization_id
 WHERE v.organization_id=p_org AND p_org=public.org_scope() AND public.rls_tenant_scope_ok(p_org)
 AND p_embarque IN (v.origen,v.destino)
 AND EXISTS(SELECT FROM public.organization_members m WHERE m.user_id=auth.uid() AND m.organization_id=p_org
    AND m.role::text NOT IN ('cliente','agente_carga','broker'))
 ORDER BY v.creado DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.embarque_consolidacion(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.embarque_consolidacion(uuid,uuid) TO authenticated;
--> statement-breakpoint
-- Estado privado. Se firma TODO lo que se puede retirar o sustituir, incluido
-- el cierre previo, el PDF y la asignación de compra. Nunca se envía a Edge.
CREATE FUNCTION public._ag18_foto(org_id uuid, embarques_ids uuid[], facturas_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' SET timezone='UTC' AS $$
 SELECT jsonb_build_object(
   'embarques',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.embarques e WHERE e.id=ANY(embarques_ids) AND e.organization_id=org_id),
   'cotizaciones',(SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM public.cotizaciones q WHERE q.organization_id=org_id AND
     (q.embarque_id=ANY(embarques_ids) OR q.id IN (SELECT e.cotizacion_id FROM public.embarques e WHERE e.id=ANY(embarques_ids) AND e.organization_id=org_id))),
   'contenedores',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.embarque_contenedores c WHERE c.embarque_id=ANY(embarques_ids) AND c.organization_id=org_id AND c.deleted_at IS NULL),
   'entrantesConceptos',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.entrante_id,x.concepto_costo_id) FROM public.embarque_facturas_entrantes_conceptos x
      JOIN public.embarque_facturas_entrantes i ON x.entrante_id=i.id WHERE i.proveedor_factura_id=ANY(facturas_ids) AND x.organization_id=org_id AND i.organization_id=org_id),
   'documentos',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM public.documentos_embarque d WHERE d.embarque_id=ANY(embarques_ids) AND d.organization_id=org_id AND d.deleted_at IS NULL),
   'costos',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.conceptos_costo c WHERE c.embarque_id=ANY(embarques_ids) AND c.organization_id=org_id AND c.deleted_at IS NULL),
   'venta',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.conceptos_venta c WHERE c.embarque_id=ANY(embarques_ids) AND c.organization_id=org_id AND c.deleted_at IS NULL),
   'entrantes',(SELECT jsonb_agg(to_jsonb(i)-'ia_payload' ORDER BY i.id) FROM public.embarque_facturas_entrantes i WHERE i.embarque_id=ANY(embarques_ids) AND i.organization_id=org_id AND i.deleted_at IS NULL),
   'asignaciones',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.proveedor_facturas_conceptos c WHERE c.proveedor_factura_id=ANY(facturas_ids) AND c.organization_id=org_id),
   'compras',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.proveedor_facturas c WHERE c.embarque_id=ANY(embarques_ids) AND c.organization_id=org_id AND c.deleted_at IS NULL),
   'pagos',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=ANY(facturas_ids) AND p.organization_id=org_id AND p.deleted_at IS NULL),
   'ventas',(SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) FROM public.facturas f WHERE f.embarque_id=ANY(embarques_ids) AND f.organization_id=org_id AND f.deleted_at IS NULL)
 )
$$;
REVOKE ALL ON FUNCTION public._ag18_foto(uuid,uuid[],uuid[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Una compra extranjera simple, sin CFDI, con un solo pago y un solo
-- movimiento generado por ese pago. Ningún lote, compensación ni nota.
CREATE FUNCTION public._ag18_compra(org_id uuid, emb uuid, factura uuid, cuenta_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE f public.proveedor_facturas; p public.pagos_proveedor; m public.bbva_movimientos;
 c public.conceptos_costo; monto numeric; corte date:=public.cierre_periodo_fecha(org_id);
BEGIN
 SELECT * INTO f FROM public.proveedor_facturas x WHERE x.id=factura AND x.organization_id=org_id
    AND x.embarque_id=emb AND x.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF f.estado<>'Pagada' OR f.estado_aprobacion<>'aprobada' OR f.moneda<>'USD' OR f.tipo_cambio_usd<=0
    OR f.total<=0 OR f.subtotal<>f.total OR f.uuid_fiscal IS NOT NULL OR f.archivo_xml_url IS NOT NULL
    OR nullif(btrim(f.folio_proveedor),'') IS NULL OR nullif(btrim(f.archivo_pdf_url),'') IS NULL
    OR f.proveedor_id IS NULL OR f.fecha_emision<=corte
    OR NOT EXISTS(SELECT FROM public.proveedores v WHERE v.id=f.proveedor_id AND v.organization_id=org_id AND v.origen_proveedor='Extranjero' AND v.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.proveedor_notas_credito n WHERE n.proveedor_factura_id=f.id AND n.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.seguros_embarque s WHERE s.proveedor_factura_id=f.id AND s.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.anticipos_aplicaciones a WHERE a.proveedor_factura_id=f.id AND a.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.embarque_facturas_entrantes i WHERE i.proveedor_factura_id=f.id AND i.deleted_at IS NULL
      AND (i.organization_id<>org_id OR i.embarque_id<>emb OR i.estado<>'capturada' OR i.metadatos_verificados
        OR (i.proveedor_id IS NOT NULL AND i.proveedor_id<>f.proveedor_id)))
 THEN RETURN NULL; END IF;
 SELECT * INTO STRICT p FROM public.pagos_proveedor x WHERE x.proveedor_factura_id=f.id AND x.deleted_at IS NULL;
 IF p.organization_id<>org_id OR p.cuenta_bancaria_id IS DISTINCT FROM cuenta_id OR p.moneda<>'USD'
    OR p.es_ajuste OR p.es_anticipo_aplicado OR p.lote_id IS NOT NULL OR p.monto IS DISTINCT FROM f.total
    OR p.monto_en_moneda_factura IS DISTINCT FROM f.total OR p.fecha_pago<=corte OR p.fecha_pago>public.fecha_negocio_mx()
    OR p.fecha_pago<f.fecha_emision OR p.tipo_cambio_usd<=0
 THEN RETURN NULL; END IF;
 SELECT * INTO STRICT m FROM public.bbva_movimientos x WHERE x.pago_proveedor_id=p.id AND x.deleted_at IS NULL;
 IF m.organization_id<>org_id OR m.cuenta_bancaria_id<>cuenta_id OR m.fecha<>p.fecha_pago OR m.cargo<>p.monto
   OR m.abono<>0 OR m.origen<>'sistema' OR m.hash_dedupe IS DISTINCT FROM 'pago-'||p.id::text
   OR m.estado_conciliacion='Ignorado' OR num_nonnulls(m.traspaso_id,m.pago_factura_id,m.pago_proveedor_lote_id,m.pago_factura_lote_id)>0
   OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id)
   OR EXISTS(SELECT FROM public.lp_outbox o WHERE o.org=org_id AND o.source IN (p.id::text,f.id::text,m.id::text))
 THEN RETURN NULL; END IF;
 SELECT cc.* INTO STRICT c FROM public.conceptos_costo cc JOIN public.proveedor_facturas_conceptos x ON x.concepto_costo_id=cc.id
 WHERE x.proveedor_factura_id=f.id AND x.organization_id=org_id;
 SELECT sum(x.monto*coalesce(nullif(x.cantidad,0),1)) INTO monto FROM public.proveedor_facturas_conceptos x
 WHERE x.concepto_costo_id=c.id AND x.proveedor_factura_id=f.id;
 IF EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.proveedor_factura_id=f.id AND
     (x.organization_id<>org_id OR (x.concepto_costo_id IS NOT NULL AND coalesce(nullif(x.cantidad,0),1)<>1)))
   OR coalesce((SELECT round(sum(x.monto*coalesce(nullif(x.cantidad,0),1)),2)
     FROM public.proveedor_facturas_conceptos x WHERE x.proveedor_factura_id=f.id AND x.concepto_costo_id IS NULL),c.monto) IS DISTINCT FROM f.subtotal
   OR c.organization_id<>org_id OR c.embarque_id<>emb OR c.deleted_at IS NOT NULL OR c.moneda<>'USD'
   OR c.proveedor_id IS DISTINCT FROM f.proveedor_id OR c.monto<=0 OR c.monto>f.subtotal OR monto IS DISTINCT FROM c.monto
   OR c.origen IN ('demoras_auto','ajuste_factura_proveedor') OR c.autorizacion_estado<>'no_aplica'
   OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.concepto_costo_id=c.id AND x.proveedor_factura_id<>f.id)
 THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('proveedor',f.proveedor_id,'folio',f.folio_interno,'folioProveedor',f.folio_proveedor,
   'pago',p.id,'fecha',p.fecha_pago,'importe',f.total,'tercero',f.proveedor_nombre,'tipoCambio',f.tipo_cambio_usd,
   'movimiento',m.id,'costo',c.id,'importeCosto',c.monto,'version',public.banco_version_saldo(m,0));
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public._ag18_compra(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Orden de bloqueo estable. Entre la lectura y el consentimiento se compara
-- la revisión, nunca se confía en los importes proporcionados por el cliente.
CREATE FUNCTION public._ag18_vista(org_id uuid,d jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE
 ids uuid[]:=ARRAY[(d->>'origen')::uuid,(d->>'destino')::uuid];
 fs uuid[]:=ARRAY[(d->>'facturaOrigen')::uuid,(d->>'facturaDestino')::uuid];
 a public.embarques; b public.embarques; banco public.cuentas_bancarias;
 u jsonb; v jsonb; importe numeric; valor_banco numeric; cobros jsonb; gastos jsonb; pendientes jsonb;
 h1 uuid; h2 uuid; linea uuid; doc uuid; ver int; conteo int; remesa jsonb;
 vista jsonb; firma text; saldo numeric; bloqueos text[]:='{}';
BEGIN
 IF ids[1]=ids[2] OR fs[1]=fs[2] OR array_position(ids,NULL) IS NOT NULL OR array_position(fs,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO banco FROM public.cuentas_bancarias x WHERE x.id=(d->>'cuenta')::uuid AND x.organization_id=org_id
   AND x.activa AND x.deleted_at IS NULL AND x.moneda='USD' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.embarques e WHERE e.id=ANY(ids) AND e.organization_id=org_id AND e.deleted_at IS NULL ORDER BY e.id FOR UPDATE;
 SELECT * INTO a FROM public.embarques e WHERE e.id=ids[1] AND e.organization_id=org_id AND e.deleted_at IS NULL;
 SELECT * INTO b FROM public.embarques e WHERE e.id=ids[2] AND e.organization_id=org_id AND e.deleted_at IS NULL;
 IF a.id IS NULL OR b.id IS NULL OR (SELECT count(*) FROM public.proveedor_facturas f WHERE f.organization_id=org_id
    AND ((f.id=fs[1] AND f.embarque_id=a.id) OR (f.id=fs[2] AND f.embarque_id=b.id)) AND f.deleted_at IS NULL)<>2
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF a.estado<>'Cerrado' OR b.estado<>'Cerrado' OR a.cliente_id IS DISTINCT FROM b.cliente_id
    OR a.modo<>'Marítimo' OR b.modo<>a.modo OR a.tipo<>b.tipo
    OR nullif(trim(a.bl_house),'') IS NULL OR nullif(trim(a.bl_master),'') IS NULL OR nullif(trim(a.contenedor),'') IS NULL
    OR (btrim(a.bl_house),a.bl_master,a.contenedor) IS DISTINCT FROM (btrim(b.bl_house),b.bl_master,b.contenedor)
    OR (a.cotizacion_id IS NOT NULL AND a.cotizacion_id=b.cotizacion_id)
    OR EXISTS(SELECT FROM public.embarque_consolidaciones h WHERE h.origen=ANY(ids) OR h.destino=ANY(ids))
    OR EXISTS(SELECT FROM public.embarque_contenedores c WHERE c.embarque_id=ANY(ids) AND c.deleted_at IS NULL
      AND (c.organization_id<>org_id OR c.numero_contenedor IS DISTINCT FROM a.contenedor))
 THEN bloqueos:=array_append(bloqueos,'Verifica cierre, cliente, cotización separada, BL y contenedor único en ambos expedientes.'); END IF;
 IF NOT EXISTS(SELECT FROM public.lp_connections x WHERE x.org=org_id AND x.state='paused' AND x.conciliacion_2027
   AND x.history_month IS NULL AND NOT x.suspended AND NOT x.remote_suspended)
 THEN bloqueos:=array_append(bloqueos,'El puente debe permanecer pausado y sin reconstrucción en curso.'); END IF;
 PERFORM 1 FROM public.cotizaciones q WHERE q.organization_id=org_id AND (q.id IN (a.cotizacion_id,b.cotizacion_id) OR q.embarque_id=ANY(ids)) ORDER BY q.id FOR UPDATE;
 PERFORM 1 FROM public.embarque_contenedores c WHERE c.organization_id=org_id AND c.embarque_id=ANY(ids) ORDER BY c.id FOR UPDATE;
 PERFORM 1 FROM public.proveedor_facturas f WHERE f.organization_id=org_id AND f.embarque_id=ANY(ids) AND f.deleted_at IS NULL ORDER BY f.id FOR UPDATE;
 PERFORM 1 FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=ANY(fs) AND p.organization_id=org_id ORDER BY p.id FOR UPDATE;
 PERFORM 1 FROM public.bbva_movimientos m JOIN public.pagos_proveedor p ON p.id=m.pago_proveedor_id
    WHERE m.organization_id=org_id AND p.proveedor_factura_id=ANY(fs) ORDER BY m.id FOR UPDATE OF m;
 PERFORM 1 FROM public.proveedor_facturas_conceptos r WHERE r.proveedor_factura_id=ANY(fs) AND r.organization_id=org_id ORDER BY r.id FOR UPDATE;
 PERFORM 1 FROM public.conceptos_costo c WHERE c.embarque_id=ANY(ids) AND c.organization_id=org_id ORDER BY c.id FOR UPDATE;
 PERFORM 1 FROM public.conceptos_venta c WHERE c.embarque_id=ANY(ids) AND c.organization_id=org_id ORDER BY c.id FOR UPDATE;
 PERFORM 1 FROM public.documentos_embarque x WHERE x.embarque_id=ANY(ids) AND x.organization_id=org_id ORDER BY x.id FOR UPDATE;
 PERFORM 1 FROM public.embarque_facturas_entrantes x WHERE x.embarque_id=ANY(ids) AND x.organization_id=org_id ORDER BY x.id FOR UPDATE;
 PERFORM 1 FROM public.embarque_facturas_entrantes_conceptos x JOIN public.embarque_facturas_entrantes i ON i.id=x.entrante_id
   WHERE i.organization_id=org_id AND i.proveedor_factura_id=ANY(fs) ORDER BY x.entrante_id,x.concepto_costo_id FOR UPDATE OF x;
 PERFORM 1 FROM public.facturas x WHERE x.embarque_id=ANY(ids) AND x.organization_id=org_id ORDER BY x.id FOR UPDATE;
 u:=public._ag18_compra(org_id,a.id,fs[1],banco.id);
 v:=public._ag18_compra(org_id,b.id,fs[2],banco.id);
 importe:=(u->>'importe')::numeric; valor_banco:=-importe;
 IF u IS NULL OR v IS NULL OR (u->>'proveedor',u->>'folioProveedor',u->'importe')
     IS DISTINCT FROM (v->>'proveedor',v->>'folioProveedor',v->'importe')
    OR v->'importeCosto' IS DISTINCT FROM v->'importe' OR u->>'fecha'=v->>'fecha'
    OR least((u->>'fecha')::date,(v->>'fecha')::date)<banco.fecha_saldo_inicial
    OR EXISTS(SELECT FROM public.proveedor_facturas f WHERE f.organization_id=org_id AND f.deleted_at IS NULL AND f.estado<>'Cancelada'
      AND f.id<>ALL(fs) AND (f.embarque_id=a.id OR (f.proveedor_id=(u->>'proveedor')::uuid AND f.folio_proveedor=u->>'folioProveedor')))
 THEN bloqueos:=array_append(bloqueos,'Las compras deben coincidir en proveedor, folio y total, con pagos individuales sin aplicar y sin otras dependencias.'); END IF;
 IF EXISTS(SELECT FROM public.facturas f WHERE f.organization_id=org_id AND f.deleted_at IS NULL
    AND (f.embarque_id=a.id OR EXISTS(SELECT FROM public.factura_embarques fe WHERE fe.factura_id=f.id AND fe.embarque_id=a.id AND fe.activa))
    AND f.estado NOT IN ('Cancelada','Sustituida'))
    OR EXISTS(SELECT FROM public.proformas p WHERE p.embarque_id=a.id AND p.deleted_at IS NULL AND p.estado_proforma NOT IN ('cancelada','facturada'))
    OR EXISTS(SELECT FROM public.conceptos_venta c WHERE c.embarque_id=a.id AND c.deleted_at IS NULL
      AND (c.estado_facturacion<>'pendiente' OR c.proforma_id IS NOT NULL OR c.evaluacion_fiscal IS NOT NULL OR c.autorizacion_estado<>'no_aplica'))
    OR EXISTS(SELECT FROM public.cotizaciones q WHERE q.organization_id=org_id AND q.embarque_id=a.id AND q.id IS DISTINCT FROM a.cotizacion_id)
    OR EXISTS(SELECT FROM public.comisiones_devengadas c WHERE c.embarque_id=ANY(ids) AND c.deleted_at IS NULL)
    OR EXISTS(SELECT FROM public.embarque_facturas_entrantes i WHERE i.embarque_id=a.id AND i.deleted_at IS NULL AND i.estado='por_capturar')
    OR EXISTS(SELECT FROM public.seguros_embarque s WHERE s.embarque_id=a.id AND s.deleted_at IS NULL)
 THEN bloqueos:=array_append(bloqueos,'Revisa ventas, proformas, comisiones, seguros o documentos pendientes antes de consolidar.'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('folio',f.numero,'importe',f.total,'moneda',f.moneda) ORDER BY f.id),'[]') INTO cobros
 FROM public.facturas f WHERE f.organization_id=org_id AND f.embarque_id=b.id AND f.deleted_at IS NULL AND f.estado='Pagada';
 IF jsonb_array_length(cobros)=0 THEN bloqueos:=array_append(bloqueos,'El destino debe conservar una venta pagada.'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'concepto',x.descripcion,'importe',x.total,'moneda',x.moneda) ORDER BY x.id),'[]')
 INTO pendientes FROM public.conceptos_venta x WHERE x.embarque_id=a.id AND x.organization_id=org_id AND x.deleted_at IS NULL;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'concepto',x.concepto,'importe',x.monto,'moneda',x.moneda) ORDER BY x.id),'[]')
 INTO gastos FROM public.conceptos_costo x WHERE x.embarque_id=a.id AND x.organization_id=org_id AND x.deleted_at IS NULL AND x.id IS DISTINCT FROM (u->>'costo')::uuid;
 IF jsonb_array_length(gastos)>10 OR EXISTS(SELECT FROM public.conceptos_costo c WHERE c.embarque_id=a.id AND c.deleted_at IS NULL
    AND c.id IS DISTINCT FROM (u->>'costo')::uuid AND (c.estado_liquidacion<>'Pendiente' OR c.origen<>'manual' OR c.autorizacion_estado<>'no_aplica'
     OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.concepto_costo_id=c.id)
     OR EXISTS(SELECT FROM public.embarque_facturas_entrantes_conceptos z WHERE z.concepto_costo_id=c.id)))
 THEN bloqueos:=array_append(bloqueos,'Hay costos adicionales aplicados o vinculados. Revísalos por separado.'); END IF;
 SELECT (array_agg(x.id ORDER BY x.id) FILTER(WHERE x.embarque_id=a.id))[1],
        (array_agg(x.id ORDER BY x.id) FILTER(WHERE x.embarque_id=b.id))[1],count(*) INTO h1,h2,conteo
 FROM public.documentos_embarque x WHERE x.organization_id=org_id AND x.embarque_id=ANY(ids)
   AND x.nombre='Bill of Lading (BL House)' AND x.deleted_at IS NULL;
 IF h1 IS NULL OR conteo<>1+(h2 IS NOT NULL)::int OR NOT EXISTS(SELECT FROM public.documentos_embarque x WHERE x.id=h1 AND x.estado='Recibido' AND nullif(x.archivo,'') IS NOT NULL)
    OR (SELECT count(DISTINCT x.embarque_id) FROM public.documentos_embarque x WHERE x.embarque_id=ANY(ids) AND x.deleted_at IS NULL
      AND x.organization_id=org_id AND x.nombre='Bill of Lading (BL Master)' AND x.estado='Recibido' AND nullif(x.archivo,'') IS NOT NULL)<>2
 THEN bloqueos:=array_append(bloqueos,'Verifica el House de origen y ambos Master. Se requiere un único House de origen recibido.'); END IF;
 -- Exigir evidencia bancaria vigente para ambas fechas. Una segunda salida o
 -- un estado de cuenta incompleto impide identificar un duplicado.
 IF u IS NOT NULL AND v IS NOT NULL THEN
   PERFORM 1 FROM public.banco_estados s WHERE s.organization_id=org_id AND s.cuenta_id=banco.id AND s.motivo_retiro IS NULL
    AND ((u->>'fecha')::date BETWEEN s.desde AND s.hasta OR (v->>'fecha')::date BETWEEN s.desde AND s.hasta) ORDER BY s.id FOR SHARE;
   WITH documentos AS (
     SELECT s.id,s.version,s.digest,s.desde,s.hasta,x.lectura FROM public.banco_estados s
     JOIN public.banco_versiones x ON x.estado_id=s.id AND x.version=s.version AND x.estado='verified'
     WHERE s.organization_id=org_id AND s.cuenta_id=banco.id AND s.moneda='USD' AND s.motivo_retiro IS NULL
       AND (u->>'fecha')::date BETWEEN s.desde AND s.hasta AND (v->>'fecha')::date BETWEEN s.desde AND s.hasta
   )
   SELECT (array_agg(e.id))[1],(array_agg(s.id))[1],(array_agg(s.version))[1],count(*) INTO linea,doc,ver,conteo
   FROM documentos s JOIN public.banco_evidencias e ON e.origen=s.digest AND e.cuenta_id=banco.id AND e.organization_id=org_id
   WHERE e.fecha=(u->>'fecha')::date AND e.importe=valor_banco AND e.moneda='USD'
    AND (SELECT count(*) FROM jsonb_to_recordset(s.lectura->'lines') l(id uuid,date date,amount numeric) WHERE l.amount=valor_banco)=1
    AND EXISTS(SELECT FROM jsonb_to_recordset(s.lectura->'lines') l(id uuid,date date,amount numeric) WHERE l.id=e.id AND l.date=e.fecha AND l.amount=e.importe);
   IF conteo=1 THEN
     remesa:=public._ag06_remesa(org_id,jsonb_build_object('cuenta',banco.id,'statementId',doc,'version',ver,'linea',linea,'proveedor',u->>'proveedor'));
   END IF;
   IF conteo<>1 OR remesa->'pendiente' IS DISTINCT FROM to_jsonb(importe) OR remesa->'enRevision' IS DISTINCT FROM 'false'::jsonb
     OR remesa->'incompleta' IS DISTINCT FROM 'false'::jsonb OR jsonb_array_length(remesa->'partidas')<>1
     OR remesa#>>'{partidas,0,movimiento}' IS DISTINCT FROM u->>'movimiento' OR remesa#>>'{partidas,0,elegible}' IS DISTINCT FROM 'true'
   THEN bloqueos:=array_append(bloqueos,'Falta un cargo único en el estado verificado que cubra ambos días, libre y compatible con el pago de origen.'); END IF;
 END IF;
 saldo:=public.saldo_cuenta_bancaria(banco.id);
 vista:=jsonb_build_object('accion','consolidacion_embarques','cuenta',banco.id,'origen',a.id,'destino',b.id,
   'expedienteOrigen',a.expediente,'expedienteDestino',b.expediente,'house',a.bl_house,'master',a.bl_master,'contenedor',a.contenedor,
   'facturaOrigen',fs[1],'facturaDestino',fs[2],'folioOrigen',u->>'folio','folioDestino',v->>'folio',
   'pagoOrigen',u->'pago','pagoDestino',v->'pago','movimiento',u->'movimiento','movimientoDuplicado',v->'movimiento',
   'costoOrigen',u->'costo','costoDestino',v->'costo','houseOrigen',h1,'houseDestino',h2,'houseReemplazo',h2 IS NOT NULL,
   'cotizacionOrigen',a.cotizacion_id,'fecha',u->'fecha','fechaDuplicado',v->'fecha','linea',linea,'importe',importe,
   'moneda','USD','importeCostoOrigen',u->'importeCosto','folioProveedor',u->'folioProveedor',
   'tipoCambioOrigen',u->'tipoCambio','tipoCambioDestino',v->'tipoCambio',
   'diferenciaCostoMxn',round(importe*((u->>'tipoCambio')::numeric-(v->>'tipoCambio')::numeric),2),
   'costosRetirar',gastos,'ventasRetirar',pendientes,'ventasDestino',cobros,
   'apto',cardinality(bloqueos)=0,'bloqueos',bloqueos)
 ||jsonb_build_object('empresa',(SELECT nombre FROM public.organizations WHERE id=org_id),'banco',banco.banco,
   'ultimos',right(regexp_replace(coalesce(banco.numero_cuenta,banco.clabe,''),'[^0-9]','','g'),4),
   'referencia','','naturaleza','Consolidación por duplicidad','documento',u->>'folio','tercero',u->>'tercero','forma',NULL,
   'metodo',NULL,'tipoCambio',u->'tipoCambio','saldo',saldo,'saldoFinal',saldo+importe,'cartera',NULL,'carteraFinal',NULL);
 firma:=encode(sha256(convert_to(jsonb_build_array(vista,org_id,u,v,doc,ver,
   (SELECT public.banco_version_linea(e) FROM public.banco_evidencias e WHERE e.id=linea AND e.organization_id=org_id),public._ag18_foto(org_id,ids,fs))::text,'UTF8')),'hex');
 RETURN vista||jsonb_build_object('revision',firma);
END $$;
REVOKE ALL ON FUNCTION public._ag18_vista(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La liberación normal En operación → Aceptada no representa una nueva venta.
-- Sólo para este origen, durante su decisión y antes del acuse, evitar que
-- la cancelación cree otro borrador o reenvíe el handover. El RPC conserva
-- todas las validaciones de estado, de tipo de cambio y de autorización.
DO $ag18_liberacion$
DECLARE
  firma regprocedure;
  cuerpo text;
  ancla text;
  guarda text:=$fragmento$
  IF TG_RELID='public.cotizaciones'::regclass AND TG_OP='UPDATE'
     AND OLD.estado='En operación' AND NEW.estado='Aceptada'
     AND OLD.embarque_id IS NOT NULL AND NEW.embarque_id IS NULL
     AND OLD.organization_id=NEW.organization_id AND OLD.id=NEW.id
     AND current_setting('app.liberando_papelera',true)='on'
     AND EXISTS(
       SELECT FROM public.embarque_consolidaciones c
       JOIN public.mcp_solicitudes s ON s.id=c.solicitud AND s.org=c.organization_id AND s.persona=c.actor
       JOIN public.embarques e ON e.id=c.origen AND e.organization_id=c.organization_id
       WHERE c.origen=OLD.embarque_id AND c.organization_id=OLD.organization_id
         AND c.actor=auth.uid() AND c.creado=transaction_timestamp()
         AND e.cotizacion_id=OLD.id AND e.estado='Cancelado' AND e.deleted_at IS NULL
         AND s.acuse IS NULL AND s.datos->>'accion'='consolidacion_embarques'
         AND (s.datos->>'origen')::uuid=c.origen AND (s.datos->>'destino')::uuid=c.destino
     )
  THEN RETURN NEW; END IF;
  $fragmento$;
BEGIN
  FOREACH firma IN ARRAY ARRAY['public._cotizacion_crear_handover()'::regprocedure,
                               'public._cotizacion_embarque_al_aceptar()'::regprocedure]
  LOOP
    cuerpo:=pg_get_functiondef(firma);
    ancla:=CASE WHEN firma='public._cotizacion_crear_handover()'::regprocedure
      THEN 'IF NEW.autorizada_at IS NULL THEN RETURN NEW; END IF;'
      ELSE 'IF NEW.handover_liberado_at IS NULL AND public._cotizacion_tarifa_futura(NEW.tarifa_id) THEN RETURN NEW; END IF;'
    END;
    IF cardinality(string_to_array(cuerpo,ancla)) IS DISTINCT FROM 2
       OR strpos(cuerpo,'public.embarque_consolidaciones')>0
    THEN RAISE EXCEPTION 'AG18_DEFINICION_COTIZACION %',firma; END IF;
    EXECUTE replace(cuerpo,ancla,guarda||ancla);
  END LOOP;
END $ag18_liberacion$;
--> statement-breakpoint
-- La decisión humana ya bloqueó la solicitud y volvió a calcular la versión.
-- Su acuse es la única clave de reintento. Ninguna excepción se absorbe aquí.
CREATE FUNCTION public._ag18_ejecutar(p_s public.mcp_solicitudes)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $ag18$
DECLARE
  empresa uuid:=p_s.org;
  actor uuid:=auth.uid();
  datos jsonb:=p_s.datos;
  vista jsonb:=p_s.resumen;
  motivo text:=btrim(datos->>'motivo');
  id_o uuid:=(datos->>'origen')::uuid;
  id_d uuid:=(datos->>'destino')::uuid;
  fac_o uuid:=(datos->>'facturaOrigen')::uuid;
  fac_d uuid:=(datos->>'facturaDestino')::uuid;
  pago_o uuid:=(vista->>'pagoOrigen')::uuid;
  pago_d uuid:=(vista->>'pagoDestino')::uuid;
  mov_o uuid:=(vista->>'movimiento')::uuid;
  mov_d uuid:=(vista->>'movimientoDuplicado')::uuid;
  costo_o uuid:=(vista->>'costoOrigen')::uuid;
  costo_d uuid:=(vista->>'costoDestino')::uuid;
  house_o uuid:=(vista->>'houseOrigen')::uuid;
  house_d uuid:=(vista->>'houseDestino')::uuid;
  eo public.embarques;
  ed public.embarques;
  original public.proveedor_facturas;
  duplicada public.proveedor_facturas;
  reasignada public.proveedor_facturas;
  asignacion public.proveedor_facturas_conceptos;
  importe numeric;
  retirar uuid[];
  ventas uuid[];
  detalle_libre jsonb;
  suma_libre numeric;
  historial jsonb;
  baja jsonb;
  cierre jsonb;
  resultado jsonb;
  n integer;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_s.persona OR empresa IS NULL
     OR empresa IS DISTINCT FROM public.org_scope() OR public.rls_tenant_scope_ok(empresa) IS NOT TRUE
     OR public.has_any_role_in_org_exact(actor,ARRAY['admin','admin_org']::public.app_role[],empresa) IS NOT TRUE
     OR p_s.id IS NULL OR p_s.acuse IS NOT NULL OR p_s.vence IS NULL OR p_s.vence<=clock_timestamp()
     OR p_s.cuenta IS NULL OR p_s.cuenta IS DISTINCT FROM (datos->>'cuenta')::uuid
     OR datos->>'accion' IS DISTINCT FROM 'consolidacion_embarques'
     OR NOT EXISTS(SELECT FROM public.embarque_consolidaciones c
         JOIN public.mcp_solicitudes s ON s.id=c.solicitud AND s.org=c.organization_id AND s.persona=c.actor
         WHERE c.solicitud=p_s.id AND c.organization_id=empresa AND c.actor=p_s.persona
           AND c.origen=id_o AND c.destino=id_d AND c.creado=transaction_timestamp()
           AND s.acuse IS NULL AND s.datos=p_s.datos AND s.resumen=p_s.resumen)
  THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
  PERFORM public._assert_writer(empresa);
  PERFORM 1 FROM public.lp_connections l WHERE l.org=empresa AND l.state='paused'
    AND l.conciliacion_2027 AND l.history_month IS NULL AND NOT l.suspended AND NOT l.remote_suspended FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG18_PAUSA_REQUERIDA'; END IF;

  IF coalesce(length(motivo),0)<20 OR jsonb_typeof(datos->'costosRetirar') IS DISTINCT FROM 'array'
     OR array_position(ARRAY[id_o,id_d,fac_o,fac_d,pago_o,pago_d,mov_o,mov_d,costo_o,costo_d,house_o],NULL) IS NOT NULL
     OR id_o=id_d OR fac_o=fac_d OR pago_o=pago_d OR mov_o=mov_d OR costo_o=costo_d OR house_o=house_d
  THEN RAISE EXCEPTION 'AG18_DATOS'; END IF;
  SELECT * INTO STRICT eo FROM public.embarques e WHERE e.id=id_o AND e.organization_id=empresa
    AND e.deleted_at IS NULL AND e.estado='Cerrado';
  SELECT * INTO STRICT ed FROM public.embarques e WHERE e.id=id_d AND e.organization_id=empresa
    AND e.deleted_at IS NULL AND e.estado='Cerrado';
  IF eo.cliente_id IS NULL OR eo.cliente_id IS DISTINCT FROM ed.cliente_id
     OR eo.cotizacion_id=ed.cotizacion_id
     OR EXISTS(SELECT FROM public.cotizaciones q WHERE q.organization_id=empresa AND q.embarque_id=id_o
          AND q.id IS DISTINCT FROM eo.cotizacion_id)
     OR EXISTS(SELECT FROM public.embarque_facturas_entrantes d WHERE d.proveedor_factura_id IN (fac_o,fac_d)
          AND d.deleted_at IS NULL AND (d.organization_id IS DISTINCT FROM empresa OR d.metadatos_verificados))
  THEN RAISE EXCEPTION 'AG18_EMBARQUES'; END IF;
  SELECT * INTO STRICT original FROM public.proveedor_facturas f WHERE f.id=fac_o AND f.organization_id=empresa
    AND f.embarque_id=id_o AND f.deleted_at IS NULL AND f.estado='Pagada' AND f.estado_aprobacion='aprobada'
    AND f.moneda='USD' AND f.total>0 AND f.subtotal=f.total;
  importe:=original.total;
  SELECT * INTO STRICT duplicada FROM public.proveedor_facturas f WHERE f.id=fac_d AND f.organization_id=empresa
    AND f.embarque_id=id_d AND f.deleted_at IS NULL AND f.estado='Pagada' AND f.estado_aprobacion='aprobada'
    AND f.proveedor_id=original.proveedor_id AND f.moneda='USD' AND f.total=importe AND f.subtotal=importe;

  -- Separar el detalle comercial del único renglón de asignación de costo.
  SELECT * INTO STRICT asignacion FROM public.proveedor_facturas_conceptos c
    WHERE c.organization_id=empresa AND c.proveedor_factura_id=fac_o AND c.concepto_costo_id IS NOT NULL;
  SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id),round(sum(c.monto*coalesce(nullif(c.cantidad,0),1)),2)
    INTO detalle_libre,suma_libre
    FROM public.proveedor_facturas_conceptos c WHERE c.organization_id=empresa
      AND c.proveedor_factura_id=fac_o AND c.concepto_costo_id IS NULL;
  -- Sin renglones libres, la única asignación ES el detalle comercial.
  -- En ese caso sólo se admite cambiar el vínculo, nunca su importe.
  IF asignacion.concepto_costo_id<>costo_o OR coalesce(nullif(asignacion.cantidad,0),1)<>1
     OR (CASE WHEN detalle_libre IS NULL THEN asignacion.monto ELSE suma_libre END) IS DISTINCT FROM importe
     OR importe IS DISTINCT FROM (vista->>'importe')::numeric
     OR NOT EXISTS(SELECT FROM public.conceptos_costo c WHERE c.id=costo_d AND c.organization_id=empresa
        AND c.embarque_id=id_d AND c.deleted_at IS NULL AND c.moneda='USD' AND c.monto=importe)
     OR EXISTS(SELECT FROM public.proveedor_notas_credito nc WHERE nc.proveedor_factura_id IN (fac_o,fac_d)
        AND nc.deleted_at IS NULL AND nc.estado<>'Cancelada')
  THEN RAISE EXCEPTION 'AG18_ASIGNACION'; END IF;
  IF (SELECT count(*) FROM public.pagos_proveedor pp JOIN public.bbva_movimientos m
       ON m.pago_proveedor_id=pp.id AND m.organization_id=empresa AND m.cuenta_bancaria_id=p_s.cuenta
         AND m.deleted_at IS NULL AND m.cargo=importe
       WHERE pp.organization_id=empresa AND pp.cuenta_bancaria_id=p_s.cuenta AND pp.deleted_at IS NULL
         AND pp.moneda='USD' AND pp.monto=importe AND pp.lote_id IS NULL
         AND ((pp.id=pago_o AND pp.proveedor_factura_id=fac_o AND m.id=mov_o)
           OR (pp.id=pago_d AND pp.proveedor_factura_id=fac_d AND m.id=mov_d
             AND m.hash_dedupe IN ('pago-'||pago_d::text,'pago-programado-'||pago_d::text))))<>2
     OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=mov_d AND a.reverso IS NULL)
  THEN RAISE EXCEPTION 'AG18_PAGOS'; END IF;

  SELECT array_agg(x.id ORDER BY x.id) INTO retirar FROM (
    SELECT costo_o AS id UNION ALL SELECT v::uuid FROM jsonb_array_elements_text(datos->'costosRetirar') AS t(v)
  ) x;
  IF retirar IS DISTINCT FROM (SELECT array_agg(c.id ORDER BY c.id) FROM public.conceptos_costo c
         WHERE c.organization_id=empresa AND c.embarque_id=id_o AND c.deleted_at IS NULL)
     OR EXISTS(SELECT FROM public.conceptos_venta v WHERE v.organization_id=empresa AND v.embarque_id=id_o
         AND v.deleted_at IS NULL AND (v.estado_facturacion IS DISTINCT FROM 'pendiente'
           OR v.proforma_id IS NOT NULL OR v.evaluacion_fiscal IS NOT NULL))
  THEN RAISE EXCEPTION 'AG18_RESIDUALES'; END IF;
  SELECT coalesce(array_agg(v.id ORDER BY v.id),ARRAY[]::uuid[]) INTO ventas
    FROM public.conceptos_venta v WHERE v.organization_id=empresa AND v.embarque_id=id_o AND v.deleted_at IS NULL;

  -- La foto privada conserva los cierres, conceptos, asignaciones y aprobación
  -- anterior. No repetir en la bitácora general rutas, montos de venta ni P&L.
  historial:=jsonb_build_object(
    'solicitud',p_s.id,'motivo',motivo,'asignacion',asignacion.id,
    'costosRetirados',retirar,'ventasRetiradas',ventas);

  PERFORM public.reabrir_embarque(id_o,NULL,motivo,gen_random_uuid());
  PERFORM public.reabrir_embarque(id_d,NULL,motivo,gen_random_uuid());
  baja:=public.eliminar_pago_proveedor(pago_d,motivo);
  IF (baja @> jsonb_build_object('pago_id',pago_d,'proveedor_factura_id',fac_d,'ya_eliminado',false,
       'movimientos_baja',1,'movimientos_desvinculados',0,'anticipos_revertidos',0)) IS NOT TRUE
     OR NOT EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.organization_id=empresa
       AND m.id=mov_d AND m.deleted_at IS NOT NULL AND m.deleted_by=actor)
     OR NOT EXISTS(SELECT FROM public.pagos_proveedor p WHERE p.organization_id=empresa
       AND p.id=pago_d AND p.deleted_at IS NOT NULL AND p.deleted_by=actor)
     OR (SELECT count(*) FROM public.embarques e WHERE e.organization_id=empresa
       AND e.id IN (id_o,id_d) AND e.estado='Por liquidar' AND e.deleted_at IS NULL)<>2
  THEN RAISE EXCEPTION 'AG18_BAJA'; END IF;
  PERFORM public.cancelar_factura_proveedor(fac_d,motivo);
  IF NOT EXISTS(SELECT FROM public.proveedor_facturas f WHERE f.id=fac_d AND f.organization_id=empresa
       AND f.estado='Cancelada' AND f.embarque_id IS NULL AND f.deleted_at IS NULL AND f.cancelada_por=actor
       AND f.archivo_pdf_url IS NOT DISTINCT FROM duplicada.archivo_pdf_url
       AND f.archivo_xml_url IS NOT DISTINCT FROM duplicada.archivo_xml_url)
     OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos c WHERE c.concepto_costo_id=costo_d
       OR c.proveedor_factura_id=fac_d)
     OR NOT EXISTS(SELECT FROM public.conceptos_costo c WHERE c.id=costo_d AND c.organization_id=empresa
       AND c.embarque_id=id_d AND c.deleted_at IS NULL AND c.estado_liquidacion='Pendiente')
  THEN RAISE EXCEPTION 'AG18_LIBERACION'; END IF;

  -- La factura y el pago originales conservan identidad, fechas, TC e importes.
  -- Sólo la asignación (distinta del detalle comercial) absorbe el costo completo.
  UPDATE public.proveedor_facturas SET embarque_id=id_d
   WHERE id=fac_o AND organization_id=empresa AND embarque_id=id_o AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG18_REASIGNACION'; END IF;
  UPDATE public.proveedor_facturas_conceptos SET concepto_costo_id=costo_d,monto=importe
   WHERE id=asignacion.id AND organization_id=empresa AND proveedor_factura_id=fac_o AND concepto_costo_id=costo_o;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG18_REASIGNACION'; END IF;
  UPDATE public.embarque_facturas_entrantes_conceptos x SET concepto_costo_id=costo_d
    FROM public.embarque_facturas_entrantes d
   WHERE x.entrante_id=d.id AND x.organization_id=empresa AND x.concepto_costo_id=costo_o
     AND d.organization_id=empresa AND d.embarque_id=id_o AND d.proveedor_factura_id=fac_o AND d.deleted_at IS NULL;
  UPDATE public.embarque_facturas_entrantes SET embarque_id=id_d
   WHERE organization_id=empresa AND embarque_id=id_o AND proveedor_factura_id=fac_o AND deleted_at IS NULL;

  SELECT * INTO STRICT reasignada FROM public.proveedor_facturas f
    WHERE f.id=fac_o AND f.organization_id=empresa AND f.estado_aprobacion='pendiente';
  reasignada:=public.aprobar_factura_proveedor(fac_o,true,reasignada.justificacion_sin_vinculo,reasignada.updated_at);
  IF reasignada.estado_aprobacion IS DISTINCT FROM 'aprobada' OR reasignada.aprobada_por IS DISTINCT FROM actor
     OR reasignada.estado IS DISTINCT FROM 'Pagada' OR reasignada.embarque_id IS DISTINCT FROM id_d
     OR reasignada.total IS DISTINCT FROM importe OR reasignada.tipo_cambio_usd IS DISTINCT FROM original.tipo_cambio_usd
     OR reasignada.archivo_pdf_url IS DISTINCT FROM original.archivo_pdf_url
     OR reasignada.archivo_xml_url IS DISTINCT FROM original.archivo_xml_url
     OR detalle_libre IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id)
        FROM public.proveedor_facturas_conceptos c WHERE c.organization_id=empresa
          AND c.proveedor_factura_id=fac_o AND c.concepto_costo_id IS NULL)
     OR NOT EXISTS(SELECT FROM public.v_proveedor_facturas_saldo s
        WHERE s.organization_id=empresa AND s.proveedor_factura_id=fac_o AND s.saldo=0)
     OR NOT EXISTS(SELECT FROM public.conceptos_costo c WHERE c.id=costo_d AND c.organization_id=empresa
        AND c.embarque_id=id_d AND c.deleted_at IS NULL AND c.estado_liquidacion='Pagado')
  THEN RAISE EXCEPTION 'AG18_CUADRE'; END IF;

  -- El índice de nombre sólo abarca documentos vigentes. El House sustituido
  -- queda en papelera con su mismo archivo. Los registros Master no cambian.
  IF house_d IS NOT NULL THEN
    UPDATE public.documentos_embarque SET deleted_at=now(),deleted_by=actor
     WHERE id=house_d AND organization_id=empresa AND embarque_id=id_d AND deleted_at IS NULL
       AND nombre IN ('Bill of Lading (BL House)','BL House');
    IF NOT FOUND THEN RAISE EXCEPTION 'AG18_HOUSE_DESTINO'; END IF;
  END IF;
  UPDATE public.documentos_embarque SET embarque_id=id_d
   WHERE id=house_o AND organization_id=empresa AND embarque_id=id_o AND deleted_at IS NULL
     AND nombre IN ('Bill of Lading (BL House)','BL House') AND nullif(btrim(archivo),'') IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG18_HOUSE_ORIGEN'; END IF;

  IF EXISTS(SELECT FROM public.proveedor_facturas_conceptos c WHERE c.concepto_costo_id=ANY(retirar))
     OR EXISTS(SELECT FROM public.embarque_facturas_entrantes_conceptos x
       JOIN public.embarque_facturas_entrantes d ON d.id=x.entrante_id
       WHERE x.concepto_costo_id=ANY(retirar) AND d.deleted_at IS NULL AND d.estado IS DISTINCT FROM 'rechazada')
  THEN RAISE EXCEPTION 'AG18_VINCULOS'; END IF;
  UPDATE public.conceptos_costo SET deleted_at=now(),deleted_by=actor
   WHERE organization_id=empresa AND embarque_id=id_o AND id=ANY(retirar)
     AND deleted_at IS NULL AND estado_liquidacion='Pendiente';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>cardinality(retirar) THEN RAISE EXCEPTION 'AG18_COSTOS'; END IF;
  UPDATE public.conceptos_venta SET deleted_at=now(),deleted_by=actor
   WHERE organization_id=empresa AND embarque_id=id_o AND id=ANY(ventas)
     AND deleted_at IS NULL AND estado_facturacion='pendiente' AND proforma_id IS NULL AND evaluacion_fiscal IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>cardinality(ventas) THEN RAISE EXCEPTION 'AG18_VENTAS'; END IF;

  -- El RPC libera la cotización de origen y respeta los bloqueos de CxC/CxP.
  -- Cualquier regla incumplida en el destino revierte también ambas reaperturas.
  PERFORM public.avanzar_estado_embarque(id_o,'Cancelado',NULL,'Otro',
    'Cancelado por duplicidad con '||ed.expediente||'. '||motivo,gen_random_uuid());
  cierre:=public.cerrar_embarque(id_d);
  IF (cierre @> '{"ok":true,"forzado_admin":false,"automatico":false}'::jsonb) IS NOT TRUE
     OR NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=id_o AND e.organization_id=empresa
        AND e.deleted_at IS NULL AND e.estado='Cancelado')
     OR NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=id_d AND e.organization_id=empresa
        AND e.deleted_at IS NULL AND e.estado='Cerrado' AND e.cotizacion_id IS NOT DISTINCT FROM ed.cotizacion_id)
     OR EXISTS(SELECT FROM public.cotizaciones q WHERE q.organization_id=empresa AND q.embarque_id=id_o)
     OR EXISTS(SELECT FROM public.cotizaciones q WHERE q.organization_id=empresa
        AND q.id=eo.cotizacion_id AND q.embarque_id IS NOT NULL)
     OR EXISTS(SELECT FROM public.embarques e WHERE e.organization_id=empresa AND e.cotizacion_id=eo.cotizacion_id
        AND e.deleted_at IS NULL AND e.estado<>'Cancelado')
     OR EXISTS(SELECT FROM public.conceptos_costo c WHERE c.organization_id=empresa AND c.embarque_id=id_o AND c.deleted_at IS NULL)
     OR EXISTS(SELECT FROM public.conceptos_venta v WHERE v.organization_id=empresa AND v.embarque_id=id_o AND v.deleted_at IS NULL)
  THEN RAISE EXCEPTION 'AG18_CIERRE'; END IF;
  IF p_s.vence<=clock_timestamp() OR public.saldo_cuenta_bancaria(p_s.cuenta) IS DISTINCT FROM (vista->>'saldoFinal')::numeric
     OR NOT EXISTS(SELECT FROM public.bbva_movimientos m JOIN public.pagos_proveedor pp ON pp.id=m.pago_proveedor_id
       WHERE m.id=mov_o AND m.organization_id=empresa AND m.cuenta_bancaria_id=p_s.cuenta
         AND m.deleted_at IS NULL AND m.cargo=importe AND pp.id=pago_o AND pp.organization_id=empresa
         AND pp.proveedor_factura_id=fac_o AND pp.deleted_at IS NULL AND pp.monto=importe)
     OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.reverso IS NULL
       AND (a.movimiento_id IN (mov_o,mov_d) OR a.evidencia_id=(vista->>'linea')::uuid))
  THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;

  resultado:=jsonb_build_object('accion','consolidacion_embarques','origen',id_o,'destino',id_d,
    'expedienteOrigen',eo.expediente,'expedienteDestino',ed.expediente,
    'factura',fac_o,'pago',pago_o,'movimiento',mov_o,'importe',importe,'moneda','USD',
    'facturaCancelada',fac_d,'pagoRevertido',pago_d,'movimientoRevertido',mov_d,
    'costo',costo_d,'house',house_o,'houseAnterior',house_d,'cotizacionOrigen',eo.cotizacion_id);
  INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
  VALUES (empresa,actor,'consolidacion_embarques','Embarques',id_o,eo.expediente,resultado||historial),
         (empresa,actor,'consolidacion_embarques','Embarques',id_d,ed.expediente,
           resultado||jsonb_build_object('solicitud',p_s.id,'motivo',motivo));
  RETURN resultado;
END $ag18$;
REVOKE ALL ON FUNCTION public._ag18_ejecutar(public.mcp_solicitudes) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Cuatro lecturas puras y una sola propuesta. Un borrador no permite realizar
-- por separado el reverso, movimiento de la compra o reemplazo del House.
CREATE FUNCTION public._ag18_revisar(org_id uuid, paso text, d jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb; comun jsonb; firma text; costos jsonb;
 claves text[]:=ARRAY['cuenta','origen','destino','facturaOrigen','facturaDestino'];
BEGIN
 IF paso<>'previsualizar_consolidacion' THEN claves:=array_append(claves,'revision'); END IF;
 IF paso='consolidacion_embarques' THEN
   claves:=claves||ARRAY['clave','accion','motivo','soporte','costosRetirar'];
   IF (d->>'clave')::uuid IS NULL OR jsonb_typeof(d->'motivo') IS DISTINCT FROM 'string'
     OR jsonb_typeof(d->'soporte') IS DISTINCT FROM 'string' OR char_length(trim(d->>'motivo')) NOT BETWEEN 20 AND 400
     OR char_length(trim(d->>'soporte')) NOT BETWEEN 10 AND 160 OR jsonb_typeof(d->'costosRetirar') IS DISTINCT FROM 'array'
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 END IF;
 IF d-claves<>'{}' OR NOT d ?& claves THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 r:=public._ag18_vista(org_id,d);
 IF paso='previsualizar_consolidacion' THEN RETURN r-'tercero'; END IF;
 IF r->>'revision' IS DISTINCT FROM d->>'revision' OR r->>'apto' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 SELECT jsonb_object_agg(k,val) INTO comun FROM jsonb_each(r) e(k,val)
 WHERE k IN ('accion','cuenta','origen','destino','expedienteOrigen','expedienteDestino','revision','apto','bloqueos');
 IF paso='preparar_correccion_pago_proveedor' THEN
   RETURN comun||(r-ARRAY['ventasRetirar','ventasDestino','costosRetirar','tercero','cotizacionOrigen','houseOrigen','houseDestino','houseReemplazo']);
 ELSIF paso='preparar_consolidacion_compra' THEN
   RETURN r-ARRAY['saldo','saldoFinal','tercero','linea','movimiento','movimientoDuplicado','houseOrigen','houseDestino','houseReemplazo'];
 ELSIF paso='preparar_consolidacion_documentos' THEN
   RETURN comun||jsonb_build_object('house',r->'house','master',r->'master','contenedor',r->'contenedor',
       'houseOrigen',r->'houseOrigen','houseDestino',r->'houseDestino','houseReemplazo',r->'houseReemplazo');
 ELSIF paso IS DISTINCT FROM 'consolidacion_embarques' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT coalesce(jsonb_agg(x->'id' ORDER BY x->>'id'),'[]') INTO costos FROM jsonb_array_elements(r->'costosRetirar') x;
 IF costos IS DISTINCT FROM (SELECT coalesce(jsonb_agg(x ORDER BY x),'[]') FROM jsonb_array_elements(d->'costosRetirar') x)
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 RETURN r||jsonb_build_object('motivo',trim(d->>'motivo'),'soporte',trim(d->>'soporte'));
END $$;
REVOKE ALL ON FUNCTION public._ag18_revisar(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Las únicas puertas públicas siguen siendo el servicio y la sesión humana
-- existentes. Cualquier divergencia del contrato anterior aborta la migración.
DO $ag18mcp$
DECLARE
 srv text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 resumen text:=pg_get_functiondef('public._mcp_resumen(uuid,jsonb)'::regprocedure);
 aplicar text:=pg_get_functiondef('public._mcp_aplicar(public.mcp_solicitudes)'::regprocedure);
 erp text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 lectura text:=$t$IF p_accion='consultar' THEN RETURN public._mcp_consulta(a.org,p_datos); END IF;$t$;
 firma text:=$t$res:=public._mcp_resumen(a.org,p_datos);$t$;
 recibo text:=$t$'acuse',CASE WHEN s.datos->>'accion' IN ('clasificar','vinculos_individuales')$t$;
 canal text:=$t$'resumen',CASE WHEN s.datos->>'accion'='traspaso_historico'$t$;
 previa text:=$t$IF p_datos->>'accion' IN ('clasificar','vinculos_individuales') THEN$t$;
 ejecucion text:=$t$IF r->>'accion' IN ('clasificar','vinculos_individuales') THEN$t$;
 decision text:=$t$actual:=public._mcp_resumen(p_org,s.datos);$t$;
BEGIN
 IF cardinality(string_to_array(srv,lectura))<>2 OR cardinality(string_to_array(srv,firma))<>2
 OR cardinality(string_to_array(srv,recibo))<>2 OR cardinality(string_to_array(srv,canal))<>2
 OR cardinality(string_to_array(resumen,previa))<>2 OR cardinality(string_to_array(aplicar,ejecucion))<>2
 OR cardinality(string_to_array(erp,decision))<>2 THEN RAISE EXCEPTION 'AG18_CONTRATO'; END IF;
 srv:=replace(srv,lectura,$b$IF p_accion IN ('previsualizar_consolidacion','preparar_correccion_pago_proveedor',
    'preparar_consolidacion_compra','preparar_consolidacion_documentos') THEN
   RETURN public._ag18_revisar(a.org,p_accion,p_datos);
 END IF;
 IF p_accion='preparar' AND p_datos->>'accion'='consolidacion_embarques'
   AND coalesce(a.perfil->>'rol','') NOT IN ('admin_org','admin')
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 $b$||lectura);
 srv:=replace(srv,firma,firma||$b$
     -- Reservar y dar de alta en orden por empresa, incluso con claves y conexiones distintas.
     -- La consolidación deriva la línea y los dos movimientos en el servidor, nunca del cliente.
     PERFORM pg_advisory_xact_lock(hashtextextended('mcp:reserva:'||a.org,0));
     IF EXISTS (
       SELECT FROM public.mcp_solicitudes x JOIN public.mcp_accesos k ON k.id=x.acceso AND k.org=x.org
       CROSS JOIN LATERAL (VALUES
         (p_datos->>'accion',res,x.datos,x.resumen),
         (x.datos->>'accion',x.resumen,p_datos,res)
       ) par(accion,consolidacion,datos,vista)
       WHERE x.org=a.org AND x.acuse IS NULL AND least(x.vence,k.vence)>clock_timestamp() AND k.revocado IS NULL
         AND par.accion='consolidacion_embarques'
         AND ((par.datos->>'accion'='consolidacion_embarques' AND
             ARRAY[par.vista->>'origen',par.vista->>'destino'] && ARRAY[par.consolidacion->>'origen',par.consolidacion->>'destino'])
           OR EXISTS (
             SELECT FROM (VALUES (par.datos),(par.vista)) fuentes(fuente)
             CROSS JOIN LATERAL jsonb_array_elements(jsonb_build_array(fuente) ||
               CASE WHEN jsonb_typeof(fuente->'partidas')='array' THEN fuente->'partidas' ELSE '[]'::jsonb END) y
             WHERE par.consolidacion->>'linea' IN (lower(y->>'linea'),lower(y->>'contraparte'))
               OR ARRAY[par.consolidacion->>'movimiento',par.consolidacion->>'movimientoDuplicado'] &&
                  ARRAY[lower(y->>'movimiento'),lower(y->>'destino'),lower(y->>'movimientoDuplicado')]
           )))
     THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;$b$);
 srv:=replace(srv,recibo,$b$'acuse',CASE WHEN s.datos->>'accion'='consolidacion_embarques' THEN s.acuse-ARRAY['motivo','autor','responsable']
     WHEN s.datos->>'accion' IN ('clasificar','vinculos_individuales')$b$);
 EXECUTE replace(srv,canal,$b$'resumen',CASE WHEN s.datos->>'accion'='consolidacion_embarques' THEN s.resumen-ARRAY['motivo','soporte','tercero']
     WHEN s.datos->>'accion'='traspaso_historico'$b$);
 EXECUTE replace(resumen,previa,$b$IF p_datos->>'accion'='consolidacion_embarques' THEN
   RETURN public._ag18_revisar(p_org,'consolidacion_embarques',p_datos);
 END IF;
 $b$||previa);
 EXECUTE replace(erp,decision,$b$IF s.datos->>'accion'='consolidacion_embarques' AND (
        coalesce(perfil->>'rol','') NOT IN ('admin_org','admin') OR a.vence<=clock_timestamp() OR length(nota)<20
        OR p_datos->'revisionConfirmada' IS DISTINCT FROM 'true'::jsonb
        OR p_datos->'consolidacionConfirmada' IS DISTINCT FROM (SELECT jsonb_object_agg(k,v)
           FROM jsonb_each(s.resumen) e(k,v) WHERE k IN ('origen','destino','pagoOrigen','pagoDestino','facturaOrigen','facturaDestino','revision')))
       THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
       $b$||decision);
 EXECUTE replace(aplicar,ejecucion,$b$IF r->>'accion'='consolidacion_embarques' THEN
   IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
      OR NOT public.rls_tenant_scope_ok(p_s.org) OR NOT public.es_escritor_financiero(auth.uid())
      OR p_s.vence<=clock_timestamp() OR r->>'cuenta' IS DISTINCT FROM p_s.cuenta::text
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   INSERT INTO public.embarque_consolidaciones(solicitud,organization_id,origen,destino,actor,antes)
   VALUES(p_s.id,p_s.org,(r->>'origen')::uuid,(r->>'destino')::uuid,auth.uid(),
      public._ag18_foto(p_s.org,ARRAY[(r->>'origen')::uuid,(r->>'destino')::uuid],
      ARRAY[(r->>'facturaOrigen')::uuid,(r->>'facturaDestino')::uuid]));
   RETURN public._ag18_ejecutar(p_s);
 END IF;
 $b$||ejecucion);
END $ag18mcp$;
--> statement-breakpoint
-- Conservar el expediente consultable sin contarlo como otra operación.
DO $ag18informes$
DECLARE fn regprocedure; cuerpo text;
 punto text:='AND (e.organization_id = public.org_scope())';
BEGIN
 FOREACH fn IN ARRAY ARRAY['public.profit_por_embarque()'::regprocedure,'public.operaciones_stats()'::regprocedure] LOOP
   cuerpo:=pg_get_functiondef(fn);
   IF cardinality(string_to_array(cuerpo,punto))<>2 THEN RAISE EXCEPTION 'AG18_INFORME'; END IF;
   EXECUTE replace(cuerpo,punto,punto||' AND NOT EXISTS (SELECT FROM public.embarque_consolidaciones v WHERE v.organization_id=e.organization_id AND v.origen=e.id)');
 END LOOP;
END $ag18informes$;
