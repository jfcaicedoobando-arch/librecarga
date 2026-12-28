-- Las consultas conservan el perfil de mcp_servicio. Las vistas no ejecutan pagos ni envíos.
CREATE FUNCTION public._mcp_documentos(org_ uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE term text:=trim(args->>'folio'); uid text:=upper(args->>'uuid'); page_ int:=coalesce((args->>'pagina')::int,0);
BEGIN
 IF args-ARRAY['cuenta','folio','uuid','pagina']<>'{}' OR num_nonnulls(term,uid)<>1 OR length(term) NOT BETWEEN 1 AND 80
    OR uid !~ '^[A-F0-9]{8}(-[A-F0-9]{4}){3}-[A-F0-9]{12}$' OR page_ NOT BETWEEN 0 AND 9999
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF NOT EXISTS(SELECT FROM public.cuentas_bancarias c WHERE c.organization_id=org_
     AND c.id=(args->>'cuenta')::uuid AND c.activa AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'MCP_ACCESO'; END IF;
 RETURN (WITH hits AS (
    SELECT 'cobro' AS accion,f.id,f.numero AS folio,f.fecha_emision AS fecha,f.cliente_nombre AS tercero,
      f.estado::text AS estado,f.moneda::text AS moneda,public._saldo_factura_calc(f.id) AS saldo,
      f.numero AS "folioInterno",NULL::text AS "folioProveedor",f.uuid_fiscal AS uuid,f.metodo_pago::text AS metodo,
      f.uuid_estatus_sat AS "estadoSat",f.uuid_verificado_fecha AS "verificadoEl",f.sustituye_a AS "sustituyeA",
      f.sustituida_por AS "sustituidaPor",f.cliente_id AS "terceroId",f.total::text AS total
    FROM public.facturas f WHERE f.organization_id=org_ AND f.deleted_at IS NULL AND
      (f.numero=term OR upper(f.uuid_fiscal::text)=uid OR EXISTS(SELECT FROM public.pagos_factura p
        WHERE p.organization_id=org_ AND p.factura_id=f.id AND p.deleted_at IS NULL AND upper(p.uuid_rep::text)=uid))
    UNION ALL
    SELECT 'pago',p.id,coalesce(p.folio_proveedor,p.folio_interno),p.fecha_emision,p.proveedor_nombre,
      p.estado_aprobacion::text,p.moneda::text,v.saldo,p.folio_interno,p.folio_proveedor,p.uuid_fiscal,NULL,
      p.uuid_estatus_sat,p.uuid_verificado_fecha,NULL,NULL,p.proveedor_id,p.total::text
    FROM public.proveedor_facturas p JOIN public.v_proveedor_facturas_saldo v
      ON v.proveedor_factura_id=p.id AND v.organization_id=org_ WHERE p.organization_id=org_
      AND (p.folio_proveedor=term OR p.folio_interno=term OR upper(p.uuid_fiscal::text)=uid) AND p.deleted_at IS NULL
 ), ranked AS (SELECT *,row_number() OVER(ORDER BY accion,id) n FROM hits)
 SELECT jsonb_build_object('documentos',coalesce(jsonb_agg((to_jsonb(r)-'n')||
    jsonb_build_object('origen','LibreCarga','saldoDecimal',r.saldo::text,
      'consultarMetodoEnBoveda',r.accion='pago' AND r.uuid IS NOT NULL) ORDER BY n)
    FILTER(WHERE n BETWEEN page_*20+1 AND page_*20+20),'[]'),'pagina',page_,'total',count(*),
    'ambiguo',count(*)>1,'truncado',count(*)>(page_+1)*20,
    'siguientePagina',CASE WHEN count(*)>(page_+1)*20 THEN page_+1 END,
    'siguientePaso',CASE WHEN count(*)=0 THEN 'consultar_boveda' WHEN count(*)>1 THEN 'verificar_uuid' ELSE 'verificar_aplicaciones' END)
 FROM ranked r);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_documentos(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public._mcp_envios(org_ uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE desde date:=(args->>'inicio')::date; hasta date:=(args->>'fin')::date;
 off_ int:=coalesce((args->>'offset')::int,0); conn public.lp_connections;
BEGIN
 IF args-ARRAY['vista','inicio','fin','evento','version','offset']<>'{}' OR desde IS NULL OR hasta IS NULL
    OR hasta-desde NOT BETWEEN 0 AND 31 OR off_ NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 SELECT * INTO conn FROM public.lp_connections WHERE org=org_;
 IF NOT FOUND THEN RETURN '{"estado":"sin_conexion","eventos":[]}'; END IF;
 RETURN (WITH window_ AS MATERIALIZED (
   SELECT q.* FROM public.lp_outbox q WHERE q.org=org_
     AND (NOT args?'evento' OR q.id=(args->>'evento')::uuid)
     AND (NOT args?'version' OR q.version=(args->>'version')::bigint)
     ORDER BY q.version,q.id LIMIT 51 OFFSET off_
 ), candidates AS MATERIALIZED (
   SELECT q.*,public.lp_source(org_,q.kind,q.source,conn.cutoff) actual
   FROM (SELECT * FROM window_ ORDER BY version,id LIMIT 50) q
 ), selected AS (
   SELECT q.* FROM candidates q
    WHERE coalesce(q.payload->>'date',q.actual->>'date') BETWEEN desde::text AND hasta::text
       OR q.actual->>'date' BETWEEN desde::text AND hasta::text
 )
 SELECT jsonb_build_object('estado',conn.state,'suspendido',conn.suspended,'contacto',conn.last_contact_at,
    'corteDatos',statement_timestamp(),'revisados',least(50,(SELECT count(*) FROM window_)),'siguienteOffset',CASE WHEN (SELECT count(*) FROM window_)>50 THEN off_+50 END,
    'eventos',coalesce((SELECT jsonb_agg(jsonb_build_object('evento',p.id,'version',p.version::text,'tipo',p.kind,
      'fecha',p.actual->>'date','fechaPreparada',p.payload->>'date','moneda',p.actual->>'currency',
      'importe',p.actual->>'amount','cola',p.status,'intentos',p.attempts,'polizaAcusada',p.poliza_id,
      'origen',p.actual->>'state','uuid',p.actual->>'uuid','uuidRelacionado',p.actual->>'relatedUuid',
      'categoria',p.actual->>'category','validacionPrevista',CASE
        WHEN p.kind='rep' AND p.source LIKE 'supplier:%' THEN 'solo_si_xml_ppd'
        WHEN p.actual->>'category'='banco_sin_aplicacion' THEN 'cotejar_con_libro'
        WHEN p.actual->>'state'='active' THEN 'pendiente_validacion_destino' ELSE 'revisar_origen' END)
      ORDER BY p.version,p.id) FROM selected p),'[]')));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_envios(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_linea_pagina(e public.banco_evidencias,h int,dpage int,event_ uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object(
   'source_id',e.id,'fecha',e.fecha,'fechaLiquidacion',NULL,'importe',e.importe,
   'referencia',CASE WHEN trim(e.referencia)<>'' THEN '••••' END,'ocurrencia',e.ocurrencia,
   'aplicado',a.aplicado,'pendiente',abs(e.importe)-a.aplicado,
   'estado',CASE WHEN a.inconsistente OR a.aplicado>abs(e.importe) THEN 'revisar'
     WHEN a.aplicado=abs(e.importe) THEN 'completo' WHEN a.aplicado>0 THEN 'parcial' ELSE 'sin_aplicar' END,
   'naturaleza',r.naturaleza,'soporte',r.soporte,'requiereAclaracion',coalesce(r.aclaracion,false),
   'historica',coalesce(r.historica,false),'contraparte',otra.id,'ultimaRevision',r.creado,
   'candidatos',k.ids,'referenciaRepetida',k.repetida,'cantidadAplicaciones',a.cantidad,
   'cantidadReversas',a.reversas,'historial',a.historial,'historialTruncado',a.eventos>(h+1)*4,'totalHistorial',a.eventos,'paginaHistorial',h,
   'siguienteHistorial',CASE WHEN a.eventos>(h+1)*4 THEN h+1 END,'importeDecimal',e.importe::text)
 FROM LATERAL (
   SELECT v.* FROM public.banco_revision v WHERE v.evidencia_id=e.id ORDER BY v.id DESC LIMIT 1
 ) r
 RIGHT JOIN (SELECT 1) AS fila ON true
 LEFT JOIN public.banco_evidencias otra ON otra.id=r.contraparte AND otra.organization_id=e.organization_id
 CROSS JOIN LATERAL (
   SELECT count(*) FILTER(WHERE vigente) cantidad, coalesce(sum(importe) FILTER(WHERE vigente),0) aplicado,
     count(*) FILTER(WHERE reverso IS NOT NULL) reversas,count(*) eventos,
     coalesce(bool_or(reverso IS NULL AND NOT revertida AND NOT movimiento_valido),false) inconsistente,
     coalesce(jsonb_agg(jsonb_build_object('id',id,'movimiento',movimiento,'importe',importe,'creado',creado,
     'estado',CASE WHEN reverso IS NOT NULL THEN 'reversa' WHEN revertida THEN 'revertida'
         WHEN vigente THEN 'vigente' ELSE 'movimiento_inconsistente' END,
       'documentos',documentos,'documentosTruncados',documentos_truncados,'siguienteDocumentos',CASE WHEN documentos_truncados THEN pagina_docs+1 END)
     ORDER BY orden) FILTER(WHERE orden BETWEEN h*4+1 AND h*4+4),'[]') historial
   FROM (
     SELECT q.*,q.reverso IS NULL AND NOT q.revertida AND q.movimiento_valido AS vigente,
       d.docs documentos,d.truncado documentos_truncados,CASE WHEN q.id=event_ THEN dpage ELSE 0 END pagina_docs
     FROM (
       SELECT x.id,x.importe,x.creado,x.reverso,
         (m.id IS NOT NULL AND m.deleted_at IS NULL AND sign(m.abono-m.cargo)=sign(e.importe)) movimiento_valido,
         EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=x.id) revertida,
         m.id movimiento,m.pago_factura_id,m.pago_factura_lote_id,m.pago_proveedor_id,m.pago_proveedor_lote_id,
         row_number() OVER(ORDER BY x.creado DESC,x.id DESC) orden
       FROM public.banco_aplicaciones x LEFT JOIN public.bbva_movimientos m ON m.id=x.movimiento_id
         AND m.organization_id=e.organization_id AND m.cuenta_bancaria_id=e.cuenta_id
       WHERE x.evidencia_id=e.id
     ) q
     LEFT JOIN LATERAL (
       SELECT coalesce(jsonb_agg(t.dato ORDER BY t.id) FILTER(WHERE t.n<=3),'[]') docs,
         count(*)>3 truncado
       FROM (
         SELECT s.*,row_number() OVER(ORDER BY s.id) n FROM (
           SELECT p.id,jsonb_build_object('clase','cobro','pago',p.id,'documento',f.id,'folio',f.numero,
             'moneda',p.moneda,'importe',p.monto,'embarque',b.id,'repEsperado',f.metodo_pago='PPD',
             'uuid',f.uuid_fiscal,'metodo',f.metodo_pago,'fechaPago',p.fecha_pago,'aplicadoFactura',p.monto_aplicado_factura::text,
             'repUuid',p.uuid_rep,'repFolio',CASE WHEN p.folio_rep IS NOT NULL THEN concat(p.serie_rep,p.folio_rep) END,
             'repTimbrado',p.timbrado_rep_en,'sustituyeA',f.sustituye_a,'sustituidaPor',f.sustituida_por,
             'refacturacion',(SELECT jsonb_build_object('original',r.factura_original_id,'nueva',r.factura_nueva_id,
               'clienteOrigen',r.cliente_origen_id,'clienteDestino',r.cliente_destino_id,'estado',r.estado)
               FROM public.refacturaciones r WHERE r.organization_id=e.organization_id AND r.id=p.refacturacion_id),
             'repEstado',p.estado_rep,'repEmitido',p.uuid_rep IS NOT NULL) dato
           FROM public.pagos_factura p
           JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=e.organization_id AND f.deleted_at IS NULL
           LEFT JOIN public.embarques b ON b.id=coalesce(p.embarque_id,f.embarque_id)
             AND b.organization_id=e.organization_id AND b.deleted_at IS NULL
           WHERE p.organization_id=e.organization_id AND p.deleted_at IS NULL AND q.orden BETWEEN h*4+1 AND h*4+4
             AND (p.id=q.pago_factura_id OR p.lote_id=q.pago_factura_lote_id)
           UNION ALL
           SELECT p.id,jsonb_build_object('clase','pago','pago',p.id,'documento',f.id,'folio',f.folio_interno,
             'moneda',p.moneda,'importe',p.monto,'embarque',b.id,
             'uuid',f.uuid_fiscal,'folioProveedor',f.folio_proveedor,'fechaPago',p.fecha_pago,'tipoDocumento',CASE WHEN v.origen_proveedor::text='Extranjero' THEN 'invoice_extranjera'
               WHEN f.uuid_fiscal IS NOT NULL THEN 'cfdi' ELSE 'por_identificar' END,
             'expedienteInvoice',EXISTS(SELECT FROM public.invoice_expediente i WHERE i.factura_id=f.id))
           FROM public.pagos_proveedor p
           JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id
             AND f.organization_id=e.organization_id AND f.deleted_at IS NULL
           LEFT JOIN public.proveedores v ON v.id=f.proveedor_id AND v.organization_id=e.organization_id
           LEFT JOIN public.embarques b ON b.id=f.embarque_id AND b.organization_id=e.organization_id
             AND b.deleted_at IS NULL
           WHERE p.organization_id=e.organization_id AND p.deleted_at IS NULL AND q.orden BETWEEN h*4+1 AND h*4+4
             AND (p.id=q.pago_proveedor_id OR p.lote_id=q.pago_proveedor_lote_id)
           ORDER BY id LIMIT 4 OFFSET CASE WHEN q.id=event_ THEN dpage*3 ELSE 0 END
         ) s
       ) t
     ) d ON q.orden BETWEEN h*4+1 AND h*4+4
   ) z
 ) a
 CROSS JOIN LATERAL (
   SELECT coalesce((SELECT jsonb_agg(m.id ORDER BY m.id) FROM (
     SELECT b.id FROM public.bbva_movimientos b WHERE b.organization_id=e.organization_id
       AND b.cuenta_bancaria_id=e.cuenta_id AND b.deleted_at IS NULL AND b.fecha=e.fecha
       AND b.abono-b.cargo=e.importe AND trim(e.referencia)<>''
       AND lower(trim(b.referencia))=lower(trim(e.referencia)) ORDER BY b.id LIMIT 3
   ) m),'[]') ids,
   EXISTS (SELECT FROM public.banco_evidencias b WHERE b.organization_id=e.organization_id
     AND b.cuenta_id=e.cuenta_id AND b.id<>e.id AND b.fecha=e.fecha AND b.importe=e.importe
     AND trim(e.referencia)<>'' AND lower(trim(b.referencia))=lower(trim(e.referencia))) repetida
 ) k
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_linea_pagina(public.banco_evidencias,int,int,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_detalle_bancario(p_org uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
 cuenta uuid:=(p_datos->>'cuenta')::uuid; documento uuid:=(p_datos->>'statementId')::uuid;
 pedida int:=(p_datos->>'version')::int; cursor_recibido text:=p_datos->>'cursor'; cursor_id uuid;
 linea uuid:=(p_datos->>'linea')::uuid; e public.banco_estados; v public.banco_versiones;
 vinculo public.lp_connections; fecha_cursor date; datos jsonb; siguiente uuid; total int; proyectadas int;
 alcance_cursor text; h int:=coalesce((p_datos->>'paginaHistorial')::int,0);
 dp int:=coalesce((p_datos->>'paginaDocumentos')::int,0); ev uuid:=(p_datos->>'aplicacion')::uuid;
 compact boolean:=p_datos->>'vista'='resumen_bancario'; cap int:=CASE WHEN compact THEN 100 ELSE 10 END;
BEGIN
 IF cuenta IS NULL OR documento IS NULL OR coalesce(pedida,0)<1
   OR (cursor_recibido IS NOT NULL AND linea IS NOT NULL)
   OR (p_datos ? 'cursor' AND jsonb_typeof(p_datos->'cursor') IS DISTINCT FROM 'string')
   OR h NOT BETWEEN 0 AND 9999 OR dp NOT BETWEEN 0 AND 9999
   OR ((linea IS NULL OR compact) AND p_datos ?| ARRAY['paginaHistorial','aplicacion','paginaDocumentos'])
   OR (p_datos?'paginaDocumentos')<>(ev IS NOT NULL)
   OR p_datos-ARRAY['paginaHistorial','aplicacion','paginaDocumentos','vista','cuenta','statementId','version','cursor','linea']<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT d.* INTO e FROM public.banco_estados d JOIN public.cuentas_bancarias c ON c.id=d.cuenta_id
 WHERE d.id=documento AND d.organization_id=p_org AND d.cuenta_id=cuenta AND c.organization_id=p_org
   AND c.activa AND c.deleted_at IS NULL AND c.moneda::text=d.moneda;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF pedida<>e.version THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 -- Un UUID de renglón puede sobrevivir una rectificación. El cursor identifica el corte exacto.
 alcance_cursor:=jsonb_build_array(p_org,cuenta,documento,e.version,compact)::text||'/';
 IF cursor_recibido IS NOT NULL THEN
   IF cursor_recibido !~ '^[0-9a-f]{64}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   cursor_id:=split_part(cursor_recibido,':',2)::uuid;
   IF split_part(cursor_recibido,':',1)<>encode(sha256(convert_to(alcance_cursor||cursor_id::text,'UTF8')),'hex')
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 END IF;
 SELECT * INTO STRICT v FROM public.banco_versiones x WHERE x.estado_id=e.id AND x.version=e.version;
 SELECT * INTO STRICT vinculo FROM public.lp_connections p WHERE p.org=p_org;
 IF v.estado='verified' THEN
   total:=jsonb_array_length(v.lectura->'lines');
   SELECT count(*) INTO proyectadas FROM public.banco_evidencias b
     WHERE b.organization_id=p_org AND b.cuenta_id=cuenta AND b.origen=e.digest AND b.moneda=e.moneda;
   IF proyectadas<>total OR EXISTS (
     SELECT FROM jsonb_to_recordset(v.lectura->'lines') x(id uuid,date date,amount numeric)
     LEFT JOIN public.banco_evidencias b ON b.id=x.id AND b.organization_id=p_org
       AND b.cuenta_id=cuenta AND b.origen=e.digest AND b.moneda=e.moneda
       AND b.fecha=x.date AND b.importe=x.amount
     WHERE b.id IS NULL
   ) THEN RAISE EXCEPTION 'MCP_PROYECCION'; END IF;
   IF cursor_id IS NOT NULL OR linea IS NOT NULL THEN
     SELECT b.fecha INTO fecha_cursor FROM public.banco_evidencias b
     WHERE b.id=coalesce(cursor_id,linea) AND b.organization_id=p_org AND b.cuenta_id=cuenta
       AND b.origen=e.digest AND b.moneda=e.moneda;
     IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   END IF;
   -- Leer la proyección que coincide con el documento y preservar ocurrencias, aunque repitan fecha y monto.
   WITH pagina AS (
     SELECT b,row_number() OVER(ORDER BY b.fecha,b.id) AS n,b.id
     FROM public.banco_evidencias b
     WHERE b.organization_id=p_org AND b.cuenta_id=cuenta AND b.origen=e.digest AND b.moneda=e.moneda
       AND (linea IS NULL OR b.id=linea)
       AND (cursor_id IS NULL OR (b.fecha,b.id)>(fecha_cursor,cursor_id))
     ORDER BY b.fecha,b.id LIMIT cap+1
   )
   SELECT jsonb_agg(CASE WHEN compact THEN jsonb_build_object(
       'source_id',p.id,'fecha',(p.b).fecha,'importe',(p.b).importe::text,
       'aplicado',ap.s::text,'pendiente',(abs((p.b).importe)-ap.s)::text,'revisar',ap.invalida OR ap.s>abs((p.b).importe))
       ELSE public._mcp_linea_pagina(p.b,h,dp,ev) END
     ||jsonb_build_object('fechaLiquidacion',x."settlementDate") ORDER BY p.n) FILTER(WHERE p.n<=cap),
     CASE WHEN count(*)>cap THEN (array_agg(p.id) FILTER(WHERE p.n=cap))[1] END
   INTO datos,siguiente FROM pagina p
   LEFT JOIN LATERAL (
     SELECT coalesce(sum(a.importe) FILTER(WHERE m.id IS NOT NULL AND sign(m.abono-m.cargo)=sign((p.b).importe)),0) s,
       coalesce(bool_or(m.id IS NULL OR sign(m.abono-m.cargo)<>sign((p.b).importe)),false) invalida
     FROM public.banco_aplicaciones a LEFT JOIN public.bbva_movimientos m
       ON m.id=a.movimiento_id AND m.organization_id=p_org AND m.cuenta_bancaria_id=cuenta AND m.deleted_at IS NULL
     WHERE compact AND a.evidencia_id=p.id AND a.reverso IS NULL
       AND NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=a.id)
   ) ap ON compact
   LEFT JOIN jsonb_to_recordset(v.lectura->'lines') x(id uuid,"settlementDate" date) ON x.id=p.id;
   IF ev IS NOT NULL AND NOT EXISTS(SELECT FROM jsonb_array_elements(datos#>'{0,historial}') x WHERE x->>'id'=ev::text)
     THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 ELSIF cursor_id IS NOT NULL OR linea IS NOT NULL THEN
   RAISE EXCEPTION 'MCP_VERSION';
 END IF;
 RETURN public._mcp_estado_bancario(e,v,vinculo)||jsonb_build_object('cuenta',e.cuenta_id,
   'moneda',e.moneda,'corteDatos',statement_timestamp(),'renglones',coalesce(datos,'[]'),'truncado',siguiente IS NOT NULL,
   'siguienteCursor',CASE WHEN siguiente IS NOT NULL THEN
     encode(sha256(convert_to(alcance_cursor||siguiente::text,'UTF8')),'hex')||':'||siguiente::text END,'total',total);
END $function$;
--> statement-breakpoint
-- Previsualización sin DML. La pantalla de Tesorería vuelve a comprobar el movimiento antes de decidir.
CREATE FUNCTION public._mcp_correccion_cobro(org_ uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE detail_ jsonb; pay public.pagos_factura; row_ jsonb; result jsonb; target_ uuid:=(args->>'cuenta')::uuid;
BEGIN
 IF args-ARRAY['vista','cuenta','statementId','version','linea','pago']<>'{}' OR args->>'linea' IS NULL
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 detail_:=public._mcp_detalle_bancario(org_,(args-'pago')||'{"vista":"detalle_bancario"}');
 row_:=detail_#>'{renglones,0}';
 SELECT p.* INTO pay FROM public.pagos_factura p JOIN public.facturas f
   ON f.organization_id=org_ AND f.id=p.factura_id AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Sustituida','Borrador','Por timbrar')
    AND NOT EXISTS (SELECT FROM public.embarques e WHERE e.organization_id=org_ AND e.id=f.embarque_id AND e.estado='Por liquidar')
   WHERE p.id=(args->>'pago')::uuid AND p.organization_id=org_ AND p.deleted_at IS NULL;
 IF NOT FOUND OR row_ IS NULL OR row_->>'estado'<>'sin_aplicar' OR pay.monto IS DISTINCT FROM (row_->>'importe')::numeric
    OR pay.fecha_pago IS DISTINCT FROM (row_->>'fecha')::date OR pay.moneda::text IS DISTINCT FROM detail_->>'moneda'
    OR pay.lote_id IS NOT NULL OR pay.rep_cancelado_en IS NOT NULL OR pay.estado_rep NOT IN ('Timbrado','NoAplica','Pendiente')
    OR pay.facturapi_rep_claim_at IS NOT NULL OR pay.facturapi_rep_pendiente_id IS NOT NULL
    OR pay.rep_cancellation_status<>'none' OR lower(trim(pay.forma_pago)) IN ('01','efectivo')
    OR pay.fecha_pago>public.fecha_negocio_mx() OR pay.fecha_pago<=public.cierre_periodo_fecha(org_)
    OR NOT EXISTS(SELECT FROM public.lp_connections l WHERE l.org=org_ AND l.state='paused'
       AND l.conciliacion_2027 AND l.history_month IS NULL)
    OR EXISTS(SELECT FROM public.lp_outbox q WHERE q.org=org_ AND q.kind IN ('receipt','rep') AND q.source=pay.id::text
       AND (q.attempts<>0 OR q.status<>'queued' OR q.payload IS NOT NULL OR q.poliza_id IS NOT NULL))
    OR NOT EXISTS(SELECT FROM public.cuentas_bancarias b WHERE b.id=target_ AND b.organization_id=org_
       AND b.activa AND b.deleted_at IS NULL AND b.fecha_saldo_inicial<=pay.fecha_pago)
    OR EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.organization_id=org_ AND m.cuenta_bancaria_id=target_
       AND m.deleted_at IS NULL AND m.fecha=pay.fecha_pago AND m.abono=pay.monto AND m.origen='estado_cuenta') OR pay.cuenta_bancaria_id=target_ OR public.pago_rep_anulado(pay.estado_rep)
    OR EXISTS(SELECT FROM public.bbva_movimientos m JOIN public.banco_aplicaciones a ON a.movimiento_id=m.id
       WHERE m.organization_id=org_ AND m.pago_factura_id=pay.id AND a.reverso IS NULL
         AND NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=a.id))
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 result:=jsonb_build_object('pago',pay.id,'factura',pay.factura_id,'cuentaAnterior',pay.cuenta_bancaria_id,
   'cuenta',target_,'statementId',args->>'statementId','version',args->'version','linea',row_->>'source_id',
   'fecha',pay.fecha_pago,'desde',detail_->>'desde','moneda',pay.moneda,'importe',pay.monto::text,
   'estado','vista_previa','requiereConfirmacion',true,'accion','revisar_cuenta_cobro');
 RETURN result||jsonb_build_object('revisionDatos',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_correccion_cobro(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_consulta_0220(p_org uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
#variable_conflict use_variable
DECLARE
 cuenta uuid:=(p_datos->>'cuenta')::uuid; inicio date:=(p_datos->>'inicio')::date;
 fin date:=(p_datos->>'fin')::date; pagina int:=coalesce((p_datos->>'pagina')::int,0);
 moneda text; resumen jsonb; lineas jsonb; folio text:=trim(p_datos->>'folio');
BEGIN
 IF cuenta IS NULL THEN
   RETURN jsonb_build_object('cuentas',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'banco',c.banco,'alias',c.alias,
     'moneda',c.moneda,'ultimos',right(coalesce(c.numero_cuenta,c.clabe,''),4)) ORDER BY c.id)
     FROM public.cuentas_bancarias c WHERE c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL),'[]'));
 END IF;
 SELECT c.moneda::text INTO moneda FROM public.cuentas_bancarias c WHERE c.id=cuenta
   AND c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF inicio IS NULL OR fin IS NULL OR fin-inicio NOT BETWEEN 0 AND 365 OR pagina NOT BETWEEN 0 AND 9999
 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 SELECT jsonb_agg(to_jsonb(x) ORDER BY x.mes) INTO resumen FROM (
   SELECT to_char(e.fecha,'YYYY-MM') AS mes,count(*) AS filas,
     coalesce(sum(e.importe) FILTER(WHERE e.importe>0),0) AS abonos,
     coalesce(sum(-e.importe) FILTER(WHERE e.importe<0),0) AS cargos
   FROM public.banco_evidencias e WHERE e.cuenta_id=cuenta AND e.organization_id=p_org AND e.fecha BETWEEN inicio AND fin GROUP BY 1
 ) x;
 SELECT jsonb_agg(to_jsonb(x) ORDER BY x.fecha,x.id) INTO lineas FROM (
   SELECT e.id,e.fecha,e.referencia,e.importe,e.importe::text AS "importeDecimal",
      d.info->>'estado' AS estado,d.info->>'pendiente' AS pendiente,d.info->'cantidadAplicaciones' AS aplicaciones,
      coalesce((SELECT jsonb_agg(a->'movimiento') FROM jsonb_array_elements(d.info->'historial') a WHERE a->>'estado'='vigente'),'[]') AS vigentes,
      d.info->'historialTruncado' AS "historialTruncado",
     (SELECT r.aclaracion FROM public.banco_revision r WHERE r.evidencia_id=e.id ORDER BY r.id DESC LIMIT 1) AS aclaracion,
     (SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
       FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id) AS vinculado,
     (SELECT jsonb_agg(to_jsonb(k)) FROM (
       SELECT m.id,p.estado_rep AS rep FROM public.bbva_movimientos m
       LEFT JOIN public.pagos_factura p ON p.id=m.pago_factura_id AND p.organization_id=p_org AND p.deleted_at IS NULL
       WHERE m.organization_id=p_org AND m.cuenta_bancaria_id=cuenta AND m.deleted_at IS NULL
         AND m.fecha=e.fecha AND m.abono-m.cargo=e.importe AND trim(e.referencia)<>''
         AND lower(trim(m.referencia))=lower(trim(e.referencia)) ORDER BY m.id LIMIT 5
     ) k) AS coincidencias
   FROM public.banco_evidencias e CROSS JOIN LATERAL (SELECT public._mcp_linea_pagina(e,0,0,NULL) info OFFSET 0) d WHERE e.cuenta_id=cuenta AND e.organization_id=p_org
   AND e.fecha BETWEEN inicio AND fin ORDER BY e.fecha,e.id LIMIT 50 OFFSET pagina*50
 ) x;
 RETURN jsonb_build_object('meses',coalesce(resumen,'[]'),'filas',coalesce(lineas,'[]'),'pagina',pagina,'siguientePagina',CASE WHEN (SELECT sum((r->>'filas')::int) FROM jsonb_array_elements(resumen) r)>50*(pagina+1) THEN pagina+1 END,'moneda',moneda,'cuenta',cuenta);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_consulta(p_org uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 CASE p_datos->>'vista'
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
END $function$;
