-- Consultar el documento y su proyección sin crear registros financieros.
CREATE FUNCTION public._mcp_estado_bancario(e public.banco_estados,v public.banco_versiones,vinculo public.lp_connections)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object(
   'statementId',e.id,'version',e.version,'desde',e.desde,'hasta',e.hasta,'huella','sha256:'||e.digest,
   'estado',CASE v.estado WHEN 'received' THEN 'recibido' WHEN 'review' THEN 'en_revision'
     WHEN 'withdrawn' THEN 'retirado' WHEN 'verified' THEN CASE WHEN jsonb_array_length(v.lectura->'lines')=0
       THEN 'verificado_sin_movimientos' ELSE 'verificado_con_movimientos' END END,
   'abonos',CASE WHEN v.estado='verified' THEN v.lectura->'credits' END,
   'cargos',CASE WHEN v.estado='verified' THEN v.lectura->'debits' END,
   'apertura',CASE WHEN v.estado='verified' THEN v.lectura->'opening' END,
   'cierre',CASE WHEN v.estado='verified' THEN v.lectura->'closing' END,
   'cantidadAbonos',CASE WHEN v.estado='verified' THEN v.lectura->'creditCount' END,
   'cantidadCargos',CASE WHEN v.estado='verified' THEN v.lectura->'debitCount' END,
   'filas',CASE WHEN v.estado='verified' THEN jsonb_array_length(v.lectura->'lines') END,
   'actualizado',v.creado,'versionEntregada',e.entregada,
   'acuse',CASE WHEN e.entregada=e.version AND e.destino=vinculo.company AND e.rfc=vinculo.rfc
     AND e.enlace=sha256(convert_to(vinculo.credential,'UTF8')) THEN v.acuse END)
$$;
REVOKE ALL ON FUNCTION public._mcp_estado_bancario(public.banco_estados,public.banco_versiones,public.lp_connections)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._mcp_cobertura_bancaria(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 inicio date:=(p_datos->>'inicio')::date; fin date:=(p_datos->>'fin')::date;
 cuenta uuid:=(p_datos->>'cuenta')::uuid; vinculo public.lp_connections;
BEGIN
 IF inicio IS NULL OR fin IS NULL OR fin-inicio NOT BETWEEN 0 AND 365
   OR p_datos-ARRAY['vista','cuenta','inicio','fin']<>'{}'
 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 IF cuenta IS NOT NULL AND NOT EXISTS(SELECT FROM public.cuentas_bancarias c
   WHERE c.id=cuenta AND c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM public.cuentas_bancarias c
   WHERE c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL
     AND (cuenta IS NULL OR c.id=cuenta))*(
   SELECT count(*) FROM generate_series(date_trunc('month',inicio::timestamp),
     date_trunc('month',fin::timestamp),interval '1 month'))>144
 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 SELECT * INTO STRICT vinculo FROM public.lp_connections p WHERE p.org=p_org;
 RETURN jsonb_build_object('corteDatos',statement_timestamp(),'inicioIntercambio',vinculo.cutoff,
   'pausaContable',vinculo.state='paused','meses',coalesce((
   SELECT jsonb_agg(jsonb_build_object('cuenta',c.id,'banco',c.banco,'moneda',c.moneda,
     'ultimos',right(regexp_replace(coalesce(c.numero_cuenta,c.clabe,''),'[^0-9]','','g'),4),
     'mes',to_char(p.mes,'YYYY-MM'),'desde',d.inicio,'hasta',d.fin,'inicioAuxiliar',c.fecha_saldo_inicial,
     'estado',CASE WHEN s.verificados=0 AND s.en_revision>0 THEN 'en_revision'
       WHEN s.verificados=0 AND s.recibidos>0 THEN 'recibido'
       WHEN s.verificados=0 AND s.retirados>0 THEN 'retirado'
       WHEN s.verificados=0 THEN 'sin_evidencia'
       WHEN NOT (s.dias @> daterange(d.inicio,d.fin,'[]')) THEN 'verificado_parcial'
       WHEN s.movimientos=0 THEN 'verificado_sin_movimientos' ELSE 'verificado_con_movimientos' END,
     'coberturaCompleta',coalesce(s.dias @> daterange(d.inicio,d.fin,'[]'),false),
     'cantidadDocumentos',s.total,'documentosTruncados',s.total>4,'documentos',s.documentos)
     ORDER BY p.mes,c.id)
   FROM public.cuentas_bancarias c
   CROSS JOIN generate_series(date_trunc('month',inicio::timestamp),date_trunc('month',fin::timestamp),
     interval '1 month') AS p(mes)
   CROSS JOIN LATERAL (SELECT greatest(p.mes::date,inicio) inicio,
     least((p.mes+interval '1 month')::date-1,fin) fin) d
   CROSS JOIN LATERAL (
     SELECT count(*) total, count(*) FILTER(WHERE estado='verified') verificados,
       count(*) FILTER(WHERE estado='review') en_revision, count(*) FILTER(WHERE estado='received') recibidos,
       count(*) FILTER(WHERE estado='withdrawn') retirados,
       range_agg(daterange(desde,hasta,'[]')) FILTER(WHERE estado='verified') dias,
       -- Sólo los movimientos dentro de los días solicitados afectan el estado de este mes.
       coalesce(sum((SELECT count(*) FROM jsonb_array_elements(
         CASE WHEN estado='verified' THEN x.lectura->'lines' ELSE '[]' END) b
         WHERE (b->>'date')::date BETWEEN d.inicio AND d.fin)),0) movimientos,
       coalesce(jsonb_agg(documento ORDER BY n) FILTER(WHERE n<=4),'[]') documentos
     FROM (
       SELECT e.desde,e.hasta,v.lectura,v.estado,public._mcp_estado_bancario(e,v,vinculo) documento,
         row_number() OVER(ORDER BY (v.estado='withdrawn'),e.desde,e.id) n
       FROM public.banco_estados e JOIN public.banco_versiones v ON v.estado_id=e.id AND v.version=e.version
       WHERE e.organization_id=p_org AND e.cuenta_id=c.id AND e.moneda=c.moneda::text
         AND e.desde<=d.fin AND e.hasta>=d.inicio
     ) x
   ) s
   WHERE c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL AND (cuenta IS NULL OR c.id=cuenta)
 ),'[]'));
END $$;
REVOKE ALL ON FUNCTION public._mcp_cobertura_bancaria(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Explicar los cruces confirmados y los movimientos candidatos sin revelar texto bancario libre.
CREATE FUNCTION public._mcp_detalle_linea_bancaria(e public.banco_evidencias)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object(
   'source_id',e.id,'fecha',e.fecha,'fechaLiquidacion',NULL,'importe',e.importe,
   'referencia',CASE WHEN trim(e.referencia)<>'' THEN '••••' END,'ocurrencia',e.ocurrencia,
   'aplicado',a.aplicado,'pendiente',abs(e.importe)-a.aplicado,
   'estado',CASE WHEN a.inconsistente OR a.aplicado>abs(e.importe) THEN 'revisar'
     WHEN a.aplicado=abs(e.importe) THEN 'completo' WHEN a.aplicado>0 THEN 'parcial' ELSE 'sin_aplicar' END,
   'naturaleza',r.naturaleza,'soporte',r.soporte,'requiereAclaracion',coalesce(r.aclaracion,false),
   'historica',coalesce(r.historica,false),'contraparte',otra.id,'ultimaRevision',r.creado,
   'candidatos',k.ids,'referenciaRepetida',k.repetida,'cantidadAplicaciones',a.cantidad,
   'cantidadReversas',a.reversas,'historial',a.historial,'historialTruncado',a.eventos>4)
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
       'documentos',documentos,'documentosTruncados',documentos_truncados)
     ORDER BY orden) FILTER(WHERE orden<=4),'[]') historial
   FROM (
     SELECT q.*,q.reverso IS NULL AND NOT q.revertida AND q.movimiento_valido AS vigente,
       d.docs documentos,d.truncado documentos_truncados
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
             'repEstado',p.estado_rep,'repEmitido',p.uuid_rep IS NOT NULL) dato
           FROM public.pagos_factura p
           JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=e.organization_id AND f.deleted_at IS NULL
           LEFT JOIN public.embarques b ON b.id=coalesce(p.embarque_id,f.embarque_id)
             AND b.organization_id=e.organization_id AND b.deleted_at IS NULL
           WHERE p.organization_id=e.organization_id AND p.deleted_at IS NULL AND q.orden<=4
             AND (p.id=q.pago_factura_id OR p.lote_id=q.pago_factura_lote_id)
           UNION ALL
           SELECT p.id,jsonb_build_object('clase','pago','pago',p.id,'documento',f.id,'folio',f.folio_interno,
             'moneda',p.moneda,'importe',p.monto,'embarque',b.id,
             'tipoDocumento',CASE WHEN v.origen_proveedor::text='Extranjero' THEN 'invoice_extranjera'
               WHEN f.uuid_fiscal IS NOT NULL THEN 'cfdi' ELSE 'por_identificar' END,
             'expedienteInvoice',EXISTS(SELECT FROM public.invoice_expediente i WHERE i.factura_id=f.id))
           FROM public.pagos_proveedor p
           JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id
             AND f.organization_id=e.organization_id AND f.deleted_at IS NULL
           LEFT JOIN public.proveedores v ON v.id=f.proveedor_id AND v.organization_id=e.organization_id
           LEFT JOIN public.embarques b ON b.id=f.embarque_id AND b.organization_id=e.organization_id
             AND b.deleted_at IS NULL
           WHERE p.organization_id=e.organization_id AND p.deleted_at IS NULL AND q.orden<=4
             AND (p.id=q.pago_proveedor_id OR p.lote_id=q.pago_proveedor_lote_id)
           ORDER BY id LIMIT 4
         ) s
       ) t
     ) d ON q.orden<=4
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
$$;
REVOKE ALL ON FUNCTION public._mcp_detalle_linea_bancaria(public.banco_evidencias)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._mcp_detalle_bancario(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 cuenta uuid:=(p_datos->>'cuenta')::uuid; documento uuid:=(p_datos->>'statementId')::uuid;
 pedida int:=(p_datos->>'version')::int; cursor_recibido text:=p_datos->>'cursor'; cursor_id uuid;
 linea uuid:=(p_datos->>'linea')::uuid; e public.banco_estados; v public.banco_versiones;
 vinculo public.lp_connections; fecha_cursor date; datos jsonb; siguiente uuid; total int; proyectadas int;
 alcance_cursor text;
BEGIN
 IF cuenta IS NULL OR documento IS NULL OR coalesce(pedida,0)<1
   OR (cursor_recibido IS NOT NULL AND linea IS NOT NULL)
   OR (p_datos ? 'cursor' AND jsonb_typeof(p_datos->'cursor') IS DISTINCT FROM 'string')
   OR p_datos-ARRAY['vista','cuenta','statementId','version','cursor','linea']<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT d.* INTO e FROM public.banco_estados d JOIN public.cuentas_bancarias c ON c.id=d.cuenta_id
 WHERE d.id=documento AND d.organization_id=p_org AND d.cuenta_id=cuenta AND c.organization_id=p_org
   AND c.activa AND c.deleted_at IS NULL AND c.moneda::text=d.moneda;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF pedida<>e.version THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 -- Un UUID de renglón puede sobrevivir una rectificación. El cursor identifica el corte exacto.
 alcance_cursor:=jsonb_build_array(p_org,cuenta,documento,e.version)::text||'/';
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
     ORDER BY b.fecha,b.id LIMIT 11
   )
   SELECT jsonb_agg(public._mcp_detalle_linea_bancaria(p.b) ORDER BY p.n) FILTER(WHERE p.n<=10),
     CASE WHEN count(*)>10 THEN (array_agg(p.id) FILTER(WHERE p.n=10))[1] END
   INTO datos,siguiente FROM pagina p;
 ELSIF cursor_id IS NOT NULL OR linea IS NOT NULL THEN
   RAISE EXCEPTION 'MCP_VERSION';
 END IF;
 RETURN public._mcp_estado_bancario(e,v,vinculo)||jsonb_build_object('cuenta',e.cuenta_id,
   'moneda',e.moneda,'corteDatos',statement_timestamp(),'renglones',coalesce(datos,'[]'),'truncado',siguiente IS NOT NULL,
   'siguienteCursor',CASE WHEN siguiente IS NOT NULL THEN
     encode(sha256(convert_to(alcance_cursor||siguiente::text,'UTF8')),'hex')||':'||siguiente::text END,'total',total);
END $$;
REVOKE ALL ON FUNCTION public._mcp_detalle_bancario(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Conservar la lectura previa para clientes con claves. La empresa la fija mcp_servicio.
ALTER FUNCTION public._mcp_consulta(uuid,jsonb) RENAME TO _mcp_consulta_0220;
CREATE FUNCTION public._mcp_consulta(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 CASE p_datos->>'vista'
   WHEN 'cobertura' THEN RETURN public._mcp_cobertura_bancaria(p_org,p_datos);
   WHEN 'detalle_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   ELSE
     IF p_datos ? 'vista' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     RETURN public._mcp_consulta_0220(p_org,p_datos);
 END CASE;
END $$;
REVOKE ALL ON FUNCTION public._mcp_consulta(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
