-- El extracto y los REP pueden cubrir cobros completos a dos días naturales
-- del abono. La tolerancia no cambia la fecha contable ni el comprobante.
CREATE FUNCTION public._ag09_extracto_rep(e public.banco_evidencias, seleccion jsonb, detalle jsonb) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
 -- El desglose es el obtenido del servidor bajo bloqueo, nunca del JSON del cliente.
 -- Los días se cuentan por cada pago contra el abono, no contra el primer REP.
 WITH partidas AS (
   SELECT * FROM jsonb_to_recordset(seleccion) r(movimiento uuid,importe numeric)
 ), cobros AS (
   SELECT * FROM jsonb_to_recordset(detalle) r(movimiento uuid,pago uuid,cliente uuid,
     folio text,monto numeric,abono numeric,dia date)
 )
 SELECT e.importe>0 AND jsonb_array_length(detalle)>=2
   AND (SELECT count(DISTINCT cliente) FROM cobros)=1
   AND (SELECT count(DISTINCT pago) FROM cobros)=jsonb_array_length(detalle)
   AND (SELECT sum(importe) FROM partidas)=e.importe
   AND NOT EXISTS (
     SELECT FROM partidas s FULL JOIN (
        SELECT movimiento,sum(monto) total,max(abono) abono FROM cobros GROUP BY movimiento
     ) c USING (movimiento)
     WHERE s.importe IS DISTINCT FROM c.total OR s.importe IS DISTINCT FROM c.abono)
   AND NOT EXISTS (
     SELECT FROM cobros c LEFT JOIN public.pagos_factura p
       ON p.id=c.pago AND p.organization_id=e.organization_id AND p.deleted_at IS NULL
     WHERE p.id IS NULL OR c.cliente IS NULL OR nullif(btrim(c.folio),'') IS NULL
       OR p.fecha_pago IS DISTINCT FROM c.dia OR p.fecha_pago NOT BETWEEN e.fecha-2 AND e.fecha+2
       OR p.moneda::text<>e.moneda OR p.monto<=0 OR p.monto<>round(p.monto,2)
       OR p.estado_rep<>'Timbrado' OR p.folio_rep IS NULL
       OR coalesce(p.uuid_rep,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       OR p.rep_cancelado_en IS NOT NULL OR p.rep_cancellation_status NOT IN ('none','rejected','expired')
       OR (p.cuenta_bancaria_id IS DISTINCT FROM e.cuenta_id AND NOT (
         p.cuenta_bancaria_id IS NULL AND EXISTS (
           SELECT FROM public.pagos_factura_lote l WHERE l.id=p.lote_id AND l.organization_id=e.organization_id
             AND l.cuenta_bancaria_id=e.cuenta_id AND l.deleted_at IS NULL))))
$$;
REVOKE ALL ON FUNCTION public._ag09_extracto_rep(public.banco_evidencias,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._ag09_aviso(e public.banco_evidencias, seleccion jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
DECLARE aviso uuid; vigente boolean; numero int; ids uuid[]; normal jsonb; extracto boolean; desglose jsonb;
BEGIN
 SELECT array_agg(r.movimiento ORDER BY r.movimiento),
   jsonb_agg(jsonb_build_object('movimiento',r.movimiento,'importe',r.importe) ORDER BY r.movimiento)
 INTO ids,normal FROM jsonb_to_recordset(seleccion) r(movimiento uuid,importe numeric);
 SELECT h.id,d.version,h.version=d.version AND h.partidas=normal
   AND h.desglose=public._ag09_desglose(e.cuenta_id,e.organization_id,ids),
   starts_with(h.motivo,'[Extracto bancario + REP] '),h.desglose
 INTO aviso,numero,vigente,extracto,desglose
 FROM public.banco_estados d
 JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
 JOIN public.banco_expedientes_cobro h ON h.linea=e.id AND h.estado_id=d.id
    AND h.organization_id=e.organization_id AND h.cuenta_id=e.cuenta_id
 WHERE d.organization_id=e.organization_id AND d.cuenta_id=e.cuenta_id AND d.digest=e.origen
   AND d.motivo_retiro IS NULL AND d.moneda=e.moneda AND e.importe>0 AND EXISTS (
     SELECT FROM jsonb_to_recordset(v.lectura->'lines') z(id uuid,date date,amount numeric)
       WHERE z.id=e.id AND z.date=e.fecha AND z.amount=e.importe)
 ORDER BY h.creado DESC,h.id DESC LIMIT 1;
 -- Sólo el expediente vigente puede autorizar la diferencia de fechas.
 IF vigente AND extracto THEN
   vigente:=public._ag09_extracto_rep(e,normal,desglose) IS TRUE;
 END IF;
 RETURN jsonb_build_object('extractoRep',coalesce(vigente AND extracto,false),'requiereAviso',true,'avisoId',CASE WHEN vigente THEN aviso END,
   'versionAviso',CASE WHEN vigente THEN numero END,
   'estadoAviso',CASE WHEN vigente THEN 'vigente' WHEN aviso IS NULL THEN 'faltante' ELSE 'desactualizado' END);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._ag09_reparto(empresa uuid, cuenta uuid, datos jsonb, preparar boolean) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
 pedido uuid:=(datos->>'solicitud')::uuid; conjunto jsonb:=datos->'partidas';
 e public.banco_evidencias; g record; previo record; docs jsonb; partes jsonb:='[]';
 soporte jsonb; encabezado jsonb:='{"requiereAviso":false,"estadoAviso":"no_requerido"}';
 sin_aviso text:=CASE WHEN preparar THEN 'MCP_AVISO' ELSE 'LC_BANCO_AVISO' END;
BEGIN
 -- Repetir una solicitud idéntica no es un reparto nuevo. Nunca se reutiliza
 -- su ID para completar una solicitud parcial o cambiar los importes.
 IF pedido IS NOT NULL AND EXISTS(SELECT FROM public.banco_aplicaciones a
     JOIN public.banco_evidencias b ON b.id=a.evidencia_id AND b.organization_id=empresa AND b.cuenta_id=cuenta
     WHERE a.solicitud=pedido) THEN
   IF EXISTS(
     WITH guardadas AS (
       SELECT a.evidencia_id,a.movimiento_id,a.importe,a.motivo,a.autor,a.reverso
       FROM public.banco_aplicaciones a JOIN public.banco_evidencias b ON b.id=a.evidencia_id
       WHERE a.solicitud=pedido AND b.organization_id=empresa AND b.cuenta_id=cuenta
     ), recibidas AS (
       SELECT j.linea,j.movimiento,j.importe,btrim(j.motivo),auth.uid(),NULL::uuid
       FROM jsonb_to_recordset(conjunto) j(linea uuid,movimiento uuid,importe numeric,motivo text)
     )
     (SELECT * FROM guardadas EXCEPT ALL SELECT * FROM recibidas)
     UNION ALL
     (SELECT * FROM recibidas EXCEPT ALL SELECT * FROM guardadas)
   ) THEN RAISE EXCEPTION 'LC_BANCO_SOLICITUD'; END IF;
   RETURN encabezado;
 END IF;
 -- Tampoco aceptar una primera solicitud que el bucle de inserción
 -- reduciría a menos partidas al reencontrar el mismo vínculo.
 IF EXISTS(SELECT FROM jsonb_to_recordset(conjunto) j(linea uuid,movimiento uuid)
   GROUP BY j.linea,j.movimiento HAVING count(*)>1)
 THEN RAISE EXCEPTION 'LC_BANCO_SOLICITUD'; END IF;
 PERFORM b.id FROM public.bbva_movimientos b
   JOIN jsonb_to_recordset(conjunto) j(movimiento uuid) ON j.movimiento=b.id
   WHERE b.organization_id=empresa AND b.cuenta_bancaria_id=cuenta ORDER BY b.id FOR UPDATE OF b;
 PERFORM p.id FROM public.bbva_movimientos b
   JOIN jsonb_to_recordset(conjunto) j(movimiento uuid) ON j.movimiento=b.id
   JOIN public.pagos_factura p ON (p.id=b.pago_factura_id OR p.lote_id=b.pago_factura_lote_id)
     AND p.organization_id=empresa AND p.deleted_at IS NULL
   JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=empresa
   WHERE b.organization_id=empresa AND b.cuenta_bancaria_id=cuenta ORDER BY f.id,p.id FOR SHARE OF p,f;
 docs:=public._ag09_partidas(empresa,cuenta,conjunto);
 IF jsonb_array_length(docs)<>jsonb_array_length(conjunto) THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(docs) j WHERE j->>'estadoConciliacion'='Ignorado') THEN
   IF preparar THEN RAISE EXCEPTION 'MCP_IGNORADO'; END IF;
   RAISE EXCEPTION 'LC_BANCO_IGNORADO';
 END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(docs) j WHERE j->>'motivoElegibilidad'='revisar_cobro') THEN
   IF preparar THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   RAISE EXCEPTION 'LC_BANCO_REVISAR';
 END IF;
 FOR g IN SELECT (j->>'linea')::uuid linea,jsonb_agg(j ORDER BY j->>'movimiento') filas,
     sum((j->>'cobros')::int) cobros,sum((j->>'importe')::numeric) total,
     array_agg((j->>'movimiento')::uuid) ids
   FROM jsonb_array_elements(docs) j GROUP BY 1 ORDER BY 1 LOOP
   SELECT * INTO STRICT e FROM public.banco_evidencias b WHERE b.id=g.linea
     AND b.organization_id=empresa AND b.cuenta_id=cuenta;
   IF e.importe>0 AND g.cobros>0 THEN
     -- También cuenta el cobro previamente aplicado a esta línea. Dividir
     -- el reparto en varios intentos no elimina el cotejo del remanente.
     SELECT coalesce(sum(a.importe),0) aplicado,
       bool_or(NOT (a.movimiento_id=ANY(g.ids)) AND num_nonnulls(b.pago_factura_id,b.pago_factura_lote_id)>0) otro
     INTO previo FROM public.banco_aplicaciones a
       JOIN public.bbva_movimientos b ON b.id=a.movimiento_id AND b.organization_id=empresa AND b.cuenta_bancaria_id=cuenta
       WHERE a.evidencia_id=e.id AND a.reverso IS NULL
         AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id);
     IF NOT preparar AND g.total>e.importe-previo.aplicado THEN RAISE EXCEPTION 'LC_BANCO_EXCESO'; END IF;
     IF g.cobros>=2 OR previo.otro THEN
       -- Una corrección de lote ya validó el aviso ANTES de rectificar el
       -- monto. Sólo se reconoce la fila privada de la misma transacción.
       IF NOT preparar AND cardinality(g.ids)=1 AND g.total=e.importe AND EXISTS (
         SELECT FROM public.banco_correcciones_lote c WHERE c.transaccion=pg_current_xact_id_if_assigned()
           AND c.organization_id=empresa AND c.linea=e.id AND c.solicitud=pedido
           AND c.movimiento=g.ids[1] AND c.autor=auth.uid() AND c.resumen->>'estado'='registrado')
       THEN CONTINUE; END IF;
       soporte:=public._ag09_aviso(e,g.filas);
       IF cardinality(g.ids)>50 OR g.total IS DISTINCT FROM e.importe-previo.aplicado
         OR (SELECT count(DISTINCT j->>'movimiento') FROM jsonb_array_elements(g.filas) j)<>cardinality(g.ids)
         OR (SELECT count(DISTINCT j->>'cliente') FROM jsonb_array_elements(g.filas) j)<>1
         OR EXISTS(SELECT FROM jsonb_array_elements(g.filas) j WHERE
            ((j->>'coincideCobro')::boolean IS NOT TRUE AND soporte->>'extractoRep' IS DISTINCT FROM 'true')
            OR nullif(j->>'versionLinea','') IS NULL OR nullif(j->>'versionSaldo','') IS NULL)
       THEN RAISE EXCEPTION '%',sin_aviso; END IF;
       IF soporte->>'estadoAviso' IS DISTINCT FROM 'vigente'
          OR (NOT preparar AND EXISTS(SELECT FROM jsonb_array_elements(g.filas) j
            WHERE coalesce(j->>'avisoId',datos->>'avisoId') IS DISTINCT FROM soporte->>'avisoId'))
       THEN RAISE EXCEPTION '%',sin_aviso; END IF;
       soporte:=soporte-'extractoRep';
       IF encabezado->>'requiereAviso'='false' THEN encabezado:=soporte;
       ELSE encabezado:='{"requiereAviso":true,"estadoAviso":"vigente"}'; END IF;
       SELECT jsonb_agg(j||soporte ORDER BY j->>'movimiento') INTO g.filas FROM jsonb_array_elements(g.filas) j;
     END IF;
   END IF;
   partes:=partes||g.filas;
 END LOOP;
 RETURN encabezado||jsonb_build_object('partidas',partes);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.banco_expediente_cobro(p_linea uuid, p_accion text, p_datos jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
       OR j->>'moneda' IS DISTINCT FROM e.moneda OR (j->>'fecha')::date IS DISTINCT FROM (j->>'dia')::date
       OR public.pago_rep_anulado(j->>'estadoRep') OR (j->>'monto')::numeric<=0)
     OR (EXISTS (SELECT FROM jsonb_array_elements(detalle) j WHERE (j->>'dia')::date IS DISTINCT FROM e.fecha)
         AND public._ag09_aviso(e,seleccion)->>'extractoRep' IS DISTINCT FROM 'true')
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
 IF starts_with(nota,'[Extracto bancario + REP] ') AND public._ag09_extracto_rep(e,seleccion,detalle) IS NOT TRUE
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcp_privado.deposito(empresa uuid,ct uuid,d jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 e public.banco_evidencias; partes jsonb; detalle jsonb; opcion jsonb; aviso jsonb;
 usado numeric; reparto numeric; previo boolean; requiere boolean; apto boolean; completo boolean;
 clientes int; cobros int; estado text:='no_requerido';
BEGIN
 e:=public._ag09_linea(empresa,d||jsonb_build_object('cuenta',ct));
 IF e.importe<=0 OR d-ARRAY['linea','statementId','version','aviso','partidas']<>'{}'
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('linea',e.id,'movimiento',x.movimiento,'importe',x.importe)
      ORDER BY x.movimiento),'[]'),coalesce(sum(x.importe),0)
 INTO partes,reparto FROM jsonb_to_recordset(coalesce(d->'partidas','[]')) x(movimiento uuid,importe numeric);
 IF EXISTS(SELECT FROM jsonb_to_recordset(partes) x(movimiento uuid,importe numeric)
     WHERE x.importe IS NULL OR x.importe<=0 OR x.importe<>round(x.importe,2) OR x.movimiento IS NULL)
   OR (SELECT count(DISTINCT j->>'movimiento') FROM jsonb_array_elements(partes) j)<>jsonb_array_length(partes)
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT coalesce(sum(b.importe),0),coalesce(bool_or(num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id)>0
    AND NOT partes @> jsonb_build_array(jsonb_build_object('movimiento',m.id))),false)
 INTO usado,previo FROM public.banco_aplicaciones b
 LEFT JOIN public.bbva_movimientos m ON m.id=b.movimiento_id AND m.organization_id=empresa AND m.cuenta_bancaria_id=ct
 WHERE b.evidencia_id=e.id AND b.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=b.id);
 SELECT e.fecha>=c.fecha_saldo_inicial AND e.fecha<=mcp_privado.hoy()
    AND NOT coalesce(e.fecha<=public.cierre_periodo_fecha(empresa),false)
    AND NOT coalesce(r.aclaracion OR r.historica OR r.contraparte IS NOT NULL,false)
 INTO apto FROM public.cuentas_bancarias c LEFT JOIN LATERAL (
   SELECT * FROM public.banco_revision WHERE evidencia_id=e.id ORDER BY id DESC LIMIT 1
 ) r ON true WHERE c.id=ct AND c.organization_id=empresa;
 IF partes='[]' THEN
   -- Sin selección explícita no se reparte nada. Basta con detectar el excedente.
   SELECT jsonb_build_object('incompleta',count(*)>12,
     'candidatos',coalesce(jsonb_agg(q.id ORDER BY q.id) FILTER(WHERE q.n<=12),'[]'),
     'ambigua',count(*)>1 OR trim(e.referencia)='') INTO opcion FROM (
       SELECT m.id,row_number() OVER(ORDER BY m.id) n FROM public.bbva_movimientos m
       WHERE m.organization_id=empresa AND m.cuenta_bancaria_id=ct AND m.deleted_at IS NULL
         AND m.fecha=e.fecha AND m.abono>0 AND m.cargo=0 AND m.estado_conciliacion<>'Ignorado'
       ORDER BY m.id LIMIT 13
   ) q;
   apto:=false;
 END IF;
 detalle:=public._ag09_partidas(empresa,ct,partes);
 IF jsonb_array_length(detalle)<>jsonb_array_length(partes) THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT coalesce(sum((j->>'cobros')::int),0),count(DISTINCT j->>'cliente'),
    NOT coalesce(bool_or((j->>'documentosTruncados')::boolean),false)
 INTO cobros,clientes,completo FROM jsonb_array_elements(detalle) j;
 requiere:=cobros>=2 OR (cobros>0 AND previo) OR d?'aviso';
 IF requiere THEN
   aviso:=public._ag09_aviso(e,partes);
   estado:=aviso->>'estadoAviso';
   IF estado='vigente' AND d?'aviso' AND d->>'aviso' IS DISTINCT FROM aviso->>'avisoId' THEN estado:='desactualizado'; END IF;
   apto:=apto AND estado='vigente' AND clientes=1 AND reparto=e.importe-usado;
 END IF;
 apto:=apto AND completo AND reparto<=e.importe-usado AND NOT EXISTS (
   SELECT FROM jsonb_array_elements(detalle) j JOIN public.bbva_movimientos m ON m.id=(j->>'movimiento')::uuid
   WHERE j->>'elegible'<>'true' OR m.abono<=0 OR m.cargo<>0
    OR (aviso->>'extractoRep' IS DISTINCT FROM 'true' AND (m.fecha<>e.fecha
      OR (((j->>'cobros')::int>0 OR requiere) AND j->>'coincideCobro'<>'true')))
 );
 RETURN jsonb_build_object('linea',e.id,'fecha',e.fecha,'statementId',d->'statementId','version',d->'version',
   'moneda',e.moneda,'banco',e.importe::text,'disponible',(e.importe-usado)::text,'simulado',reparto::text,
   'remanente',greatest(e.importe-usado-reparto,0)::text,'exceso',greatest(reparto+usado-e.importe,0)::text,
   'elegible',coalesce(apto,false),'requiereAviso',requiere,'estadoAviso',estado,'aviso',CASE WHEN estado='vigente' THEN aviso->'avisoId' END,
   'partidas',detalle,'incompleta',NOT completo,'versionLinea',public.banco_version_linea(e))||coalesce(opcion,'{}');
END $$;
