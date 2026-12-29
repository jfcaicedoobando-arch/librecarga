-- Controles compartidos de Tesorería y MCP. Todos los lectores y validadores
-- son privados y reciben la organización resuelta por la RPC autorizada.
CREATE FUNCTION public._ag09_apunte(m public.bbva_movimientos, aplicado numeric)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH detalle AS (
   SELECT count(*) FILTER (WHERE NOT public.pago_rep_anulado(p.estado_rep))::int cobros,
     coalesce(bool_and(f.id IS NOT NULL AND f.cliente_id IS NOT NULL
       AND p.rep_cancelado_en IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
       AND (p.cuenta_bancaria_id=m.cuenta_bancaria_id OR
            (p.cuenta_bancaria_id IS NULL AND p.lote_id IS NOT NULL))),false) valido,
     sum(p.monto) suma
   FROM public.pagos_factura p
   LEFT JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=m.organization_id
     AND f.deleted_at IS NULL
   WHERE (m.pago_factura_id IS NOT NULL OR m.pago_factura_lote_id IS NOT NULL)
     AND p.organization_id=m.organization_id AND p.deleted_at IS NULL
     AND (p.id=m.pago_factura_id OR p.lote_id=m.pago_factura_lote_id)
 ), clasificacion AS (
   SELECT cobros,CASE
     WHEN m.estado_conciliacion='Ignorado' THEN 'ignorado'
     WHEN abs(m.abono-m.cargo)<=aplicado THEN 'sin_saldo'
     WHEN num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id)>0
       AND (NOT valido OR suma IS DISTINCT FROM m.abono OR cobros=0 OR
         public._lote_pendiente(m.organization_id,m.pago_factura_lote_id,m.pago_factura_id)) THEN 'revisar_cobro'
     ELSE 'disponible' END motivo
   FROM detalle
 )
 SELECT jsonb_build_object('estadoConciliacion',m.estado_conciliacion,'cobros',cobros,
   'tipoRegistro',CASE WHEN m.pago_factura_lote_id IS NOT NULL THEN 'lote_cobro'
      WHEN m.pago_factura_id IS NOT NULL THEN 'cobro' WHEN m.traspaso_id IS NOT NULL THEN 'traspaso'
      WHEN num_nonnulls(m.pago_proveedor_id,m.pago_proveedor_lote_id,m.anticipo_proveedor_id)>0 THEN 'pago'
      ELSE 'otro' END,'disponible',abs(m.abono-m.cargo)-aplicado,
   'elegible',motivo='disponible','motivoElegibilidad',motivo,
   'ajusteElegible',CASE WHEN m.estado_conciliacion='Ignorado' AND m.origen='estado_cuenta'
     AND m.cargo>0 AND m.abono=0 AND aplicado=0 AND m.deleted_at IS NULL
     AND num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,m.pago_proveedor_id,
       m.pago_proveedor_lote_id,m.anticipo_proveedor_id,m.traspaso_id)=0 THEN
     NOT EXISTS(SELECT FROM public.banco_evidencias e WHERE e.organization_id=m.organization_id
       AND e.cuenta_id=m.cuenta_bancaria_id AND e.fecha=m.fecha AND e.importe=-m.cargo)
     ELSE false END)
 FROM clasificacion
$$;
REVOKE ALL ON FUNCTION public._ag09_apunte(public.bbva_movimientos,numeric) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Una misma proyección por partida para búsqueda, propuesta y acuse. Los
-- nombres del ordenante, referencias, notas y rutas de archivos no viajan.
CREATE FUNCTION public._ag09_partidas(empresa uuid,cuenta uuid,partidas jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH movimientos AS MATERIALIZED (
   SELECT j.dato,j.pos,m,e.referencia ref,e.fecha dia,e.moneda,
     coalesce((SELECT sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END)
       FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id),0) usado
   FROM jsonb_array_elements(partidas) WITH ORDINALITY j(dato,pos)
   JOIN public.bbva_movimientos m ON m.id=(j.dato->>'movimiento')::uuid
     AND m.organization_id=empresa AND m.cuenta_bancaria_id=cuenta AND m.deleted_at IS NULL
   JOIN public.banco_evidencias e ON e.id=(j.dato->>'linea')::uuid AND e.organization_id=empresa AND e.cuenta_id=cuenta
 ), documentos AS (
   SELECT t.pos,p.id pago,f.id factura,f.numero folio,p.estado_rep,
     CASE WHEN p.folio_rep IS NOT NULL THEN concat(p.serie_rep,p.folio_rep) END folio_rep,
     p.monto,f.cliente_id,p.fecha_pago=t.dia AND p.moneda::text=t.moneda AND (t.m).fecha=t.dia
       AND nullif(btrim(f.numero),'') IS NOT NULL coincide,
     row_number() OVER(PARTITION BY t.pos ORDER BY p.id) n
   FROM movimientos t
   JOIN public.pagos_factura p ON p.organization_id=empresa AND p.deleted_at IS NULL
      AND (p.id=(t.m).pago_factura_id OR p.lote_id=(t.m).pago_factura_lote_id)
      AND (p.cuenta_bancaria_id=cuenta OR (p.cuenta_bancaria_id IS NULL AND EXISTS (
        SELECT FROM public.pagos_factura_lote l WHERE l.id=p.lote_id AND l.organization_id=empresa
          AND l.cuenta_bancaria_id=cuenta AND l.deleted_at IS NULL)))
   JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=empresa AND f.deleted_at IS NULL
 ), sumas AS (
   SELECT pos, jsonb_agg(jsonb_build_object('factura',factura,'pago',pago,'folio',folio,
      'folioRep',folio_rep,'estadoRep',estado_rep,'monto',monto) ORDER BY n) FILTER(WHERE n<=50) docs,
     count(*)>50 truncado, count(*) cantidad, bool_and(coincide) coincide,
     CASE WHEN count(DISTINCT cliente_id)=1 THEN min(cliente_id::text) END cliente
   FROM documentos GROUP BY pos
 )
 SELECT coalesce(jsonb_agg(t.dato||resumen.info||jsonb_build_object(
   'fechaMovimiento',(t.m).fecha,'referenciaCoincide',coalesce(trim(t.ref)<>'' AND
      lower(trim(t.ref))=lower(trim((t.m).referencia)),false),
   'cliente',s.cliente,'documentos',coalesce(s.docs,'[]'::jsonb),'documentosTruncados',coalesce(s.truncado,false),
   'coincideCobro',coalesce(s.coincide AND s.cliente IS NOT NULL AND s.cantidad=
     (resumen.info->>'cobros')::int,false)) ORDER BY t.pos),'[]'::jsonb)
 FROM movimientos t LEFT JOIN sumas s ON s.pos=t.pos
 CROSS JOIN LATERAL (SELECT public._ag09_apunte(t.m,t.usado) info OFFSET 0) resumen
$$;
REVOKE ALL ON FUNCTION public._ag09_partidas(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El último aviso se compara por línea, documento, versión y reparto en
-- orden canónico. El desglose se obtiene del servidor, nunca del navegador.
CREATE FUNCTION public._ag09_aviso(e public.banco_evidencias,seleccion jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE aviso uuid; vigente boolean; numero int; ids uuid[]; normal jsonb;
BEGIN
 SELECT array_agg(r.movimiento ORDER BY r.movimiento),
   jsonb_agg(jsonb_build_object('movimiento',r.movimiento,'importe',r.importe) ORDER BY r.movimiento)
 INTO ids,normal FROM jsonb_to_recordset(seleccion) r(movimiento uuid,importe numeric);
 SELECT h.id,d.version,h.version=d.version AND h.partidas=normal
   AND h.desglose=public._ag09_desglose(e.cuenta_id,e.organization_id,ids)
 INTO aviso,numero,vigente
 FROM public.banco_estados d
 JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
 JOIN public.banco_expedientes_cobro h ON h.linea=e.id AND h.estado_id=d.id
    AND h.organization_id=e.organization_id AND h.cuenta_id=e.cuenta_id
 WHERE d.organization_id=e.organization_id AND d.cuenta_id=e.cuenta_id AND d.digest=e.origen
   AND d.motivo_retiro IS NULL AND d.moneda=e.moneda AND e.importe>0 AND EXISTS (
     SELECT FROM jsonb_to_recordset(v.lectura->'lines') z(id uuid,date date,amount numeric)
       WHERE z.id=e.id AND z.date=e.fecha AND z.amount=e.importe)
 ORDER BY h.creado DESC,h.id DESC LIMIT 1;
 RETURN jsonb_build_object('requiereAviso',true,'avisoId',CASE WHEN vigente THEN aviso END,
   'versionAviso',CASE WHEN vigente THEN numero END,
   'estadoAviso',CASE WHEN vigente THEN 'vigente' WHEN aviso IS NULL THEN 'faltante' ELSE 'desactualizado' END);
END $$;
REVOKE ALL ON FUNCTION public._ag09_aviso(public.banco_evidencias,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El llamador ya tomó la cuenta FOR UPDATE. Mantener ese bloqueo y el de
-- los movimientos, pagos y facturas hasta decidir, nunca entre solicitudes.
-- Preparar hace la misma comprobación, sin requerir una sesión humana en MCP.
CREATE FUNCTION public._ag09_reparto(empresa uuid,cuenta uuid,datos jsonb,preparar boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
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
       IF cardinality(g.ids)>50 OR g.total IS DISTINCT FROM e.importe-previo.aplicado
         OR (SELECT count(DISTINCT j->>'movimiento') FROM jsonb_array_elements(g.filas) j)<>cardinality(g.ids)
         OR (SELECT count(DISTINCT j->>'cliente') FROM jsonb_array_elements(g.filas) j)<>1
         OR EXISTS(SELECT FROM jsonb_array_elements(g.filas) j WHERE (j->>'coincideCobro')::boolean IS NOT TRUE
            OR nullif(j->>'versionLinea','') IS NULL OR nullif(j->>'versionSaldo','') IS NULL)
       THEN RAISE EXCEPTION '%',sin_aviso; END IF;
       soporte:=public._ag09_aviso(e,g.filas);
       IF soporte->>'estadoAviso' IS DISTINCT FROM 'vigente'
          OR (NOT preparar AND EXISTS(SELECT FROM jsonb_array_elements(g.filas) j
            WHERE coalesce(j->>'avisoId',datos->>'avisoId') IS DISTINCT FROM soporte->>'avisoId'))
       THEN RAISE EXCEPTION '%',sin_aviso; END IF;
       IF encabezado->>'requiereAviso'='false' THEN encabezado:=soporte;
       ELSE encabezado:='{"requiereAviso":true,"estadoAviso":"vigente"}'; END IF;
       SELECT jsonb_agg(j||soporte ORDER BY j->>'movimiento') INTO g.filas FROM jsonb_array_elements(g.filas) j;
     END IF;
   END IF;
   partes:=partes||g.filas;
 END LOOP;
 RETURN encabezado||jsonb_build_object('partidas',partes);
END $$;
REVOKE ALL ON FUNCTION public._ag09_reparto(uuid,uuid,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La proyección del historial sigue disponible incluso si el auxiliar está
-- agotado. En la lista los ignorados se muestran para revisar su motivo.
DO $banco$
DECLARE cuerpo text:=pg_get_functiondef('public.banco_operar(uuid,text,jsonb)'::regprocedure); paso record;
BEGIN
 FOR paso IN SELECT * FROM (VALUES
   ($a$'versionLinea',public.banco_version_linea(b),'revision',r.info,$a$,
    $b$'versionLinea',public.banco_version_linea(b),'statementId',doc.estado_id,'version',doc.version,'revision',r.info,$b$),
   ($a$FROM public.banco_evidencias b
       LEFT JOIN LATERAL (SELECT to_jsonb(v)-'autor'$a$,
    $b$FROM public.banco_evidencias b
       LEFT JOIN (
         SELECT d.id estado_id,d.version,d.digest,d.moneda,l.id,l.date,l.amount
         FROM public.banco_estados d JOIN public.banco_versiones v ON v.estado_id=d.id
           AND v.version=d.version AND v.estado='verified'
         CROSS JOIN LATERAL jsonb_to_recordset(v.lectura->'lines') l(id uuid,date date,amount numeric)
         WHERE d.organization_id=org AND d.cuenta_id=p_cuenta AND d.motivo_retiro IS NULL
           AND d.desde<=fin AND d.hasta>=inicio
       ) doc ON doc.id=b.id AND doc.digest=b.origen AND doc.moneda=b.moneda
         AND doc.date=b.fecha AND doc.amount=b.importe
       LEFT JOIN LATERAL (SELECT to_jsonb(v)-'autor'$b$),
   ($a$'importe',z.importe,'motivo',z.motivo))$a$,
    $b$'importe',z.importe,'motivo',z.motivo,
       'cobros',CASE WHEN num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id)>0 THEN 1 ELSE 0 END))$b$),
   ($a$'repeticiones',k.n) ORDER BY m.fecha,m.id$a$,
    $b$'repeticiones',k.n,'motivoIgnorar',CASE WHEN m.estado_conciliacion='Ignorado' THEN nullif(m.motivo_ignorar,'') END)
       ||public._ag09_apunte(m,coalesce(u.total,0)) ORDER BY m.fecha,m.id$b$),
   ($a$FOR fila IN SELECT value FROM jsonb_array_elements(p_datos->'partidas') LOOP$a$,
    $b$IF p_accion='confirmar' THEN PERFORM public._ag09_reparto(org,p_cuenta,p_datos,false); END IF;
   FOR fila IN SELECT value FROM jsonb_array_elements(p_datos->'partidas') LOOP$b$)
 ) AS pasos(antes,despues) LOOP
   IF cardinality(string_to_array(cuerpo,paso.antes))<>2 THEN RAISE EXCEPTION 'LC_0258_BANCO'; END IF;
   cuerpo:=replace(cuerpo,paso.antes,paso.despues);
 END LOOP;
 EXECUTE cuerpo;
END $banco$;
--> statement-breakpoint
-- Un solo remanente de la remesa. Las partidas mantienen los saldos de sus
-- respectivos movimientos. El hash de revisión abarca el aviso y los folios.
DO $propuesta$
DECLARE cuerpo text; ancla text;
BEGIN
 cuerpo:=pg_get_functiondef('public._mcp_resumen_vinculos(uuid,jsonb)'::regprocedure);
 ancla:=$a$'partidas',fotografia);$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0258_PROPUESTA'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$'partidas',fotografia)
   ||public._ag09_reparto(p_org,cuenta,jsonb_build_object('partidas',
      CASE WHEN modo='remesa' THEN (SELECT jsonb_agg(j||jsonb_build_object('remanenteBanco',abs(e.importe)-usado-total))
        FROM jsonb_array_elements(fotografia) j) ELSE fotografia END),true);$b$);

 -- La herramienta anterior para un solo exacto también puede seleccionar un
 -- lote indivisible. Tratar sus cobros con la misma regla y sin cambiar la RPC.
 cuerpo:=pg_get_functiondef('public._mcp_resumen(uuid,jsonb)'::regprocedure);
 ancla:=$a$RETURN public._mcp_resumen_0220(p_org,p_datos);$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0258_EXACTO'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$v:=public._mcp_resumen_0220(p_org,p_datos);
 IF p_datos->>'accion'='vincular' THEN
   v:=v||public._ag09_reparto(p_org,(v->>'cuenta')::uuid,jsonb_build_object('partidas',jsonb_build_array(
     (SELECT jsonb_build_object('linea',e.id,'movimiento',m.id,'importe',abs(e.importe),
        'fecha',e.fecha,'importeBanco',e.importe,'remanenteBanco',0,'remanenteAuxiliar',0,
        'versionLinea',public.banco_version_linea(e),'versionSaldo',public.banco_version_saldo(m,0))
      FROM public.banco_evidencias e JOIN public.bbva_movimientos m ON m.organization_id=e.organization_id
       AND m.cuenta_bancaria_id=e.cuenta_id AND m.id=(v->>'destino')::uuid
      WHERE e.id=(v->>'linea')::uuid AND e.organization_id=p_org))),true);
 END IF;
 RETURN v;$b$);

 cuerpo:=pg_get_functiondef('public._mcp_aplicar_0220(public.mcp_solicitudes)'::regprocedure);
 ancla:=$a$'solicitud',p_s.id,'partidas',$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0258_INDIVIDUAL'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$'solicitud',p_s.id,'avisoId',d->'avisoId','partidas',$b$);

 cuerpo:=pg_get_functiondef('public._mcp_aplicar(public.mcp_solicitudes)'::regprocedure);
 ancla:=$a$'id',a.id,'linea',a.evidencia_id,'movimiento',a.movimiento_id,'importe',a.importe) ORDER BY a.id)$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0258_ACUSE'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$'id',a.id,'linea',a.evidencia_id,'movimiento',a.movimiento_id,'importe',a.importe)
     ||(SELECT j-ARRAY['motivo','version','versionLinea','versionSaldo'] FROM jsonb_array_elements(r->'partidas') j
          WHERE j->>'movimiento'=a.movimiento_id::text AND j->>'linea'=a.evidencia_id::text) ORDER BY a.id)$b$);
END $propuesta$;
--> statement-breakpoint
-- Las coincidencias anteriores conservan fecha, importe y referencia. Un
-- registro ignorado nunca aparece como recomendación ordinaria.
DO $exactos$
DECLARE cuerpo text; ancla text;
BEGIN
 cuerpo:=pg_get_functiondef('public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid)'::regprocedure);
 ancla:='AND b.abono-b.cargo=e.importe AND trim(e.referencia)';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0258_LINEA'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$AND b.estado_conciliacion<>'Ignorado' AND b.abono-b.cargo=e.importe AND trim(e.referencia)$b$);
 cuerpo:=pg_get_functiondef('public._mcp_consulta_0220(uuid,jsonb)'::regprocedure);
 ancla:='AND m.fecha=e.fecha AND m.abono-m.cargo=e.importe AND trim(e.referencia)';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'LC_0258_MES'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$AND m.estado_conciliacion<>'Ignorado' AND m.fecha=e.fecha AND m.abono-m.cargo=e.importe AND trim(e.referencia)$b$);
END $exactos$;
--> statement-breakpoint
-- Filtro de procedencia previo tanto al doble cuadre como a la búsqueda.
-- La línea debe seguir en la versión verificada y pertenecer a la cuenta.
CREATE FUNCTION public._ag09_linea(empresa uuid,args jsonb)
RETURNS public.banco_evidencias LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e public.banco_evidencias; d public.banco_estados;
BEGIN
 IF num_nonnulls(args->>'statementId',args->>'version',args->>'linea')<>3 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT b.* INTO d FROM public.banco_estados b JOIN public.cuentas_bancarias c
   ON c.id=b.cuenta_id AND c.organization_id=b.organization_id AND c.deleted_at IS NULL
   AND c.activa AND c.moneda::text=b.moneda
   WHERE b.id=(args->>'statementId')::uuid AND b.cuenta_id=(args->>'cuenta')::uuid
     AND b.organization_id=empresa AND b.motivo_retiro IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF d.version IS DISTINCT FROM (args->>'version')::int THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 SELECT b.* INTO e FROM public.banco_evidencias b
   JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
   WHERE b.organization_id=empresa AND b.cuenta_id=d.cuenta_id AND b.moneda=d.moneda AND b.origen=d.digest
     AND b.id=(args->>'linea')::uuid
     AND EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') x(id uuid,date date,amount numeric)
       WHERE x.id=b.id AND x.date=b.fecha AND x.amount=b.importe);
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN e;
END $$;
REVOKE ALL ON FUNCTION public._ag09_linea(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag09_comparar_lote(empresa uuid,args jsonb,lote jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e public.banco_evidencias; aplicado numeric; diferencia numeric; ajustes jsonb;
BEGIN
 IF args->>'lote' IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 e:=public._ag09_linea(empresa,args);
 IF e.importe<=0 OR e.fecha IS DISTINCT FROM (lote->>'fecha')::date OR e.moneda IS DISTINCT FROM lote->>'moneda'
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
 INTO aplicado FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
 diferencia:=(lote->>'auxiliar')::numeric-e.importe;
 -- Un cargo por la diferencia es un antecedente, nunca una compensación.
 SELECT coalesce(jsonb_agg(jsonb_build_object('movimiento',q.id,'importe',-q.cargo,
   'estadoConciliacion',q.estado_conciliacion,'ajusteElegible',q.ajustable) ORDER BY q.id),'[]')
 INTO ajustes FROM (
   SELECT m.id,m.cargo,m.estado_conciliacion,aplicado=0 AND
     (public._ag09_apunte(m,coalesce((SELECT sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END)
       FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id),0))->>'ajusteElegible')::boolean ajustable
   FROM public.bbva_movimientos m WHERE diferencia>0 AND m.organization_id=empresa AND m.cuenta_bancaria_id=e.cuenta_id
     AND m.deleted_at IS NULL AND m.fecha=e.fecha AND m.cargo=diferencia AND m.abono=0
   ORDER BY m.id LIMIT 50
 ) q;
 RETURN lote||jsonb_build_object('linea',e.id,'statementId',args->'statementId','version',args->'version',
   'importeBanco',e.importe,'remanenteBanco',e.importe-aplicado,'diferenciaBanco',diferencia,'ajustes',ajustes);
END $$;
REVOKE ALL ON FUNCTION public._ag09_comparar_lote(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La búsqueda opcional trabaja con una sola fecha y cuenta. Se consultan
-- los documentos por conjunto antes de acotar la exploración por cliente.
CREATE FUNCTION public._ag09_posibilidades(e public.banco_evidencias,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 pendientes numeric; entradas jsonb; opciones jsonb; individuales jsonb; aclaraciones jsonb;
 grupos jsonb:='[]'; incompleta boolean:=false; intentos int:=0; c record; mascara int;
 suma numeric; grupo jsonb; maximo int; revisar boolean; previos uuid[];
BEGIN
 SELECT abs(e.importe)-coalesce(sum(a.importe),0),array_agg(a.movimiento_id) FILTER(
   WHERE num_nonnulls(m.pago_factura_lote_id,m.pago_factura_id)>0)
 INTO pendientes,previos FROM public.banco_aplicaciones a
   LEFT JOIN public.bbva_movimientos m ON m.id=a.movimiento_id AND m.organization_id=e.organization_id
     AND m.cuenta_bancaria_id=e.cuenta_id
   WHERE a.evidencia_id=e.id AND a.reverso IS NULL AND NOT EXISTS (
     SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id);
 SELECT coalesce((SELECT b.aclaracion OR b.historica OR b.contraparte IS NOT NULL
   FROM public.banco_revision b WHERE b.evidencia_id=e.id ORDER BY b.id DESC LIMIT 1),false)
   OR e.fecha>public.fecha_negocio_mx() OR coalesce(e.fecha<=public.cierre_periodo_fecha(e.organization_id),false)
   OR EXISTS(SELECT FROM public.cuentas_bancarias b WHERE b.id=e.cuenta_id AND e.fecha<b.fecha_saldo_inicial)
 INTO revisar;
 SELECT coalesce(jsonb_agg(jsonb_build_object('linea',e.id,'movimiento',q.id,'importe',q.importe)
    ORDER BY q.id) FILTER(WHERE q.n<=100),'[]'),count(*)>100
 INTO entradas,incompleta FROM (
   SELECT m.id,m.abono-m.cargo importe,row_number() OVER(ORDER BY m.id) n
   FROM public.bbva_movimientos m WHERE m.organization_id=e.organization_id AND m.cuenta_bancaria_id=e.cuenta_id
     AND m.deleted_at IS NULL AND m.fecha=e.fecha AND sign(m.abono-m.cargo)=sign(e.importe)
     AND e.importe>0 AND pendientes>0 ORDER BY m.id LIMIT 101
 ) q;
 SELECT coalesce(jsonb_agg(CASE WHEN revisar OR (j->>'cobros')::int>0 AND NOT (j->>'coincideCobro')::boolean
        THEN CASE WHEN j->>'motivoElegibilidad'='ignorado' THEN j ELSE j||'{"elegible":false,"motivoElegibilidad":"revisar_cobro"}'::jsonb END ELSE j END
        ORDER BY j->>'movimiento'),'[]')
 INTO opciones FROM jsonb_array_elements(public._ag09_partidas(e.organization_id,e.cuenta_id,entradas)) j;
 WITH opciones_fecha AS (
   SELECT j
   FROM jsonb_array_elements(opciones) j
   WHERE ((j->>'elegible')::boolean AND (j->>'disponible')::numeric=pendientes
           AND (j->>'cobros')::int<=1 AND NOT ((j->>'cobros')::int=1 AND
             EXISTS(SELECT FROM unnest(previos) x WHERE x<>(j->>'movimiento')::uuid)))
      OR (NOT (j->>'elegible')::boolean AND (j->>'importe')::numeric=pendientes)
      OR (j->>'tipoRegistro'='lote_cobro' AND (j->>'disponible')::numeric>pendientes)
 ), clases AS (
   SELECT j, (j->>'elegible')::boolean AND (j->>'disponible')::numeric=pendientes individual
   FROM opciones_fecha
 ), orden AS (
   SELECT j,individual,row_number() OVER(PARTITION BY individual ORDER BY j->>'movimiento') n FROM clases
 )
 SELECT coalesce(jsonb_agg(j ORDER BY n) FILTER(WHERE individual AND n<=5),'[]'),
   coalesce(jsonb_agg(j||jsonb_build_object('elegible',false,'motivoElegibilidad',
     CASE WHEN j->>'motivoElegibilidad'='disponible' THEN 'revisar_cobro' ELSE j->>'motivoElegibilidad' END) ORDER BY n) FILTER(WHERE NOT individual AND n<=5),'[]'),
   incompleta OR coalesce(max(n)>5,false)
 INTO individuales,aclaraciones,incompleta FROM orden;
 -- El orden por UUID es el mismo que en banco_operar.revisar para el día.
 <<clientes>>
 FOR c IN
   SELECT j->>'cliente' cliente,jsonb_agg(j ORDER BY j->>'movimiento') lista,
     min(j->>'movimiento') primero,count(*) n,
     array_agg((j->>'disponible')::numeric ORDER BY j->>'movimiento') importes
   FROM jsonb_array_elements(opciones) j
   WHERE (j->>'elegible')::boolean AND (j->>'coincideCobro')::boolean
     AND (j->>'disponible')::numeric BETWEEN 0.01 AND pendientes
   GROUP BY 1 ORDER BY primero
 LOOP
   IF c.n>12 THEN incompleta:=true; END IF;
   maximo:=least(12,c.n);
   FOR mascara IN 1..((1<<maximo)-1) LOOP
     intentos:=intentos+1;
     IF intentos>16384 OR jsonb_array_length(grupos)>=5 THEN incompleta:=true; EXIT clientes; END IF;
     suma:=0;
     FOR indice IN 1..maximo LOOP
       IF (mascara & (1<<(indice-1)))<>0 THEN suma:=suma+c.importes[indice]; END IF;
     END LOOP;
     IF suma<>pendientes THEN CONTINUE; END IF;
     SELECT jsonb_agg(x.j||jsonb_build_object('importe',x.j->'disponible') ORDER BY pos)
       INTO grupo FROM jsonb_array_elements(c.lista) WITH ORDINALITY x(j,pos)
       WHERE pos<=maximo AND (mascara & (1<<(pos::int-1)))<>0;
     IF jsonb_array_length(grupo)=1 AND (grupo#>>'{0,cobros}')::int=1
       AND NOT EXISTS(SELECT FROM unnest(previos) x WHERE x<>(grupo#>>'{0,movimiento}')::uuid)
       THEN CONTINUE; END IF;
     grupos:=grupos||jsonb_build_array(jsonb_build_object('partidas',grupo,
       'soloErp',jsonb_array_length(grupo)>10)||public._ag09_aviso(e,grupo));
   END LOOP;
 END LOOP clientes;
 RETURN jsonb_build_object('linea',e.id,'fecha',e.fecha,'statementId',args->'statementId',
   'version',args->'version','pendiente',pendientes,'incompleta',incompleta,
   'individuales',individuales,'aclaraciones',aclaraciones,'grupos',grupos);
END $$;
REVOKE ALL ON FUNCTION public._ag09_posibilidades(public.banco_evidencias,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Los clientes existentes conservan el contrato. El detalle ampliado va
-- junto a la página original, por solicitud explícita y con versión fijada.
CREATE OR REPLACE FUNCTION public._mcp_consulta(p_org uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE detalle jsonb; e public.banco_evidencias;
BEGIN
 IF p_datos ? 'posibilidades' THEN
   IF p_datos->'posibilidades' IS DISTINCT FROM 'true'::jsonb OR p_datos?'cursor' OR
      (p_datos?'vista' AND p_datos->>'vista' IS DISTINCT FROM 'detalle_bancario')
     THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   e:=public._ag09_linea(p_org,p_datos);
   IF p_datos?'vista' THEN
     detalle:=public._mcp_detalle_bancario(p_org,p_datos-'posibilidades');
   ELSE
     IF p_datos-ARRAY['cuenta','inicio','fin','pagina','linea','statementId','version','posibilidades']<>'{}'
       OR e.fecha NOT BETWEEN (p_datos->>'inicio')::date AND (p_datos->>'fin')::date THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     detalle:=public._mcp_consulta_0220(p_org,p_datos);
   END IF;
   RETURN detalle||jsonb_build_object('posibilidades',public._ag09_posibilidades(e,p_datos));
 END IF;
 CASE p_datos->>'vista'
   WHEN 'lote_cobro' THEN
     detalle:=public._lote_consultar(p_org,p_datos);
     IF p_datos ?| ARRAY['linea','statementId','version'] THEN RETURN public._ag09_comparar_lote(p_org,p_datos,detalle); END IF;
     RETURN detalle;
   WHEN 'cobertura' THEN RETURN public._mcp_cobertura_bancaria(p_org,p_datos);
   WHEN 'envios' THEN RETURN public._mcp_envios(p_org,p_datos);
   WHEN 'correccion_cobro' THEN RETURN public._mcp_correccion_cobro(p_org,p_datos);
   WHEN 'resumen_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   WHEN 'detalle_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   ELSE
     IF p_datos ? 'vista' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     IF p_datos ?| ARRAY['folio','folioRep','uuid'] THEN RETURN public._mcp_documentos(p_org,p_datos); END IF;
     RETURN public._mcp_consulta_0220(p_org,p_datos);
 END CASE;
END $$;
