-- Páginas del mismo corte. Todos los lectores trabajan sobre una única instantánea SQL.
-- La huella se calcula sólo con campos internos seleccionados y el alcance del permiso.
CREATE FUNCTION mcp_privado.ahora() RETURNS timestamptz
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT statement_timestamp() $$;

CREATE FUNCTION mcp_privado.hoy() RETURNS date
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT (mcp_privado.ahora() AT TIME ZONE 'America/Mexico_City')::date
$$;

CREATE FUNCTION mcp_privado.rango(p jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 IF coalesce((p->>'fin')::date-(p->>'inicio')::date,-1) NOT BETWEEN 0 AND 365
 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
END $$;

CREATE FUNCTION mcp_privado.pagina(a public.mcp_accesos, n text, p jsonb, filas jsonb,
  resumen jsonb DEFAULT '{}', limite integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 salto int:=coalesce(split_part(p->>'cursor',':',2)::int,0);
 total int:=coalesce(jsonb_array_length(filas),0);
 huella text:=encode(sha256(convert_to(jsonb_build_array(n,a.org,a.id,mcp_privado.hoy(),
   (SELECT revision FROM mcp_privado.permisos WHERE acceso=a.id),p-'cursor',resumen,filas)::text,'UTF8')),'hex');
BEGIN
 IF p?'cursor' AND ((p->>'cursor') IS DISTINCT FROM huella||':'||salto
   OR salto<1 OR salto>=total OR salto%limite<>0) THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 RETURN jsonb_build_object('corte',mcp_privado.hoy(),'zonaHoraria','America/Mexico_City',
   'total',total,'resumen',resumen,'filas',
   coalesce((SELECT jsonb_agg(filas->i ORDER BY i)
    FROM generate_series(salto,least(salto+limite,total)-1) i),'[]'),
   'siguienteCursor',CASE WHEN salto+limite<total THEN huella||':'||(salto+limite) END);
END $$;

-- Mismos criterios que resumen_bancario. Agrupar por evidencia antes de sumar,
-- sin multiplicar importes por revisiones, documentos de pago ni motivos.
CREATE FUNCTION mcp_privado.excepciones(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 ini date:=((p->>'mes')||'-01')::date; fin date:=(ini+interval '1 month')::date-1;
 meses jsonb; filas jsonb; resumen jsonb; detalle jsonb; linea uuid:=(p->>'linea')::uuid;
BEGIN
 IF p-ARRAY['mes','cuenta','moneda','causa','cursor','lote','linea','statementId','version','paginaHistorial','paginaDocumentos','aplicacion']<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT coalesce(jsonb_agg(m ORDER BY m->>'cuenta'),'[]') INTO meses
 FROM jsonb_array_elements(public._mcp_cobertura_bancaria(a.org,
   jsonb_build_object('inicio',ini,'fin',fin,'cuenta',p->'cuenta'))->'meses') m
 WHERE NOT p?'moneda' OR p->>'moneda'=m->>'moneda';
 IF linea IS NOT NULL THEN
   detalle:=public._mcp_detalle_bancario(a.org,p-'mes'-'moneda'-'causa'-'lote');
   IF (detalle#>>'{renglones,0,fecha}')::date NOT BETWEEN ini AND fin OR jsonb_array_length(detalle->'renglones')<>1
     OR (p?'moneda' AND p->>'moneda'<>detalle->>'moneda') THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 END IF;
 WITH docs AS MATERIALIZED (
   SELECT e.* FROM jsonb_array_elements(meses) m CROSS JOIN LATERAL jsonb_array_elements(m->'documentos') d
   JOIN public.banco_estados e ON e.organization_id=a.org AND e.id=(d->>'statementId')::uuid
     AND e.version=(d->>'version')::int AND e.cuenta_id=(m->>'cuenta')::uuid AND e.moneda=m->>'moneda'
   WHERE d->>'estado' IN ('verificado_con_movimientos','verificado_sin_movimientos')
 ), verificacion AS MATERIALIZED (
   SELECT d.id,d.version,d.cuenta_id,d.moneda,d.digest,x.id evidencia,b.id proyectada,x.date fecha,x.amount importe
   FROM docs d JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version
   CROSS JOIN LATERAL jsonb_to_recordset(v.lectura->'lines') x(id uuid,date date,amount numeric)
   LEFT JOIN public.banco_evidencias b ON b.id=x.id AND b.organization_id=a.org AND b.cuenta_id=d.cuenta_id
     AND b.moneda=d.moneda AND b.origen=d.digest AND b.fecha=x.date AND b.importe=x.amount
 ), banco AS MATERIALIZED (
   SELECT DISTINCT ON (evidencia) * FROM verificacion
   WHERE fecha BETWEEN ini AND fin AND (linea IS NULL OR evidencia=linea)
   ORDER BY evidencia,id
 ), aplicaciones AS (
   SELECT b.evidencia, sum(t.importe) FILTER (WHERE m.id IS NOT NULL) aplicado,
     bool_or(m.id IS NULL) inconsistente, count(DISTINCT m.pago_factura_id) cobros,
     jsonb_agg(DISTINCT m.pago_factura_lote_id) FILTER (WHERE m.pago_factura_lote_id IS NOT NULL) lotes
   FROM banco b JOIN public.banco_aplicaciones t ON t.evidencia_id=b.evidencia AND t.reverso IS NULL
   LEFT JOIN public.bbva_movimientos m ON m.organization_id=a.org AND m.cuenta_bancaria_id=b.cuenta_id
     AND m.id=t.movimiento_id AND m.deleted_at IS NULL AND sign(m.abono-m.cargo)=sign(b.importe)
   WHERE NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=t.id)
   GROUP BY b.evidencia
 ), lotes AS (
   SELECT m.pago_factura_lote_id lote,m.id,m.cuenta_bancaria_id cuenta,m.fecha,m.abono auxiliar,l.moneda,
     sum(q.monto) FILTER (WHERE q.moneda=l.moneda) importe,
     bool_and(q.moneda=l.moneda) compatible
   FROM public.bbva_movimientos m
   JOIN public.pagos_factura_lote l ON l.id=m.pago_factura_lote_id AND l.organization_id=a.org
     AND l.cuenta_bancaria_id=m.cuenta_bancaria_id AND l.deleted_at IS NULL
   LEFT JOIN public.pagos_factura q ON q.lote_id=l.id AND q.organization_id=a.org AND q.deleted_at IS NULL
   WHERE m.organization_id=a.org AND m.deleted_at IS NULL AND m.fecha BETWEEN ini AND fin
   GROUP BY m.id,l.moneda
 ), revisiones AS (
   SELECT DISTINCT ON (v.evidencia_id) v.evidencia_id,v.aclaracion,v.naturaleza,v.soporte
   FROM public.banco_revision v JOIN banco b ON b.evidencia=v.evidencia_id ORDER BY v.evidencia_id,v.id DESC
 ), base AS (
   SELECT b.*,v.naturaleza,v.aclaracion,coalesce(t.aplicado,0) aplicado,abs(b.importe)-coalesce(t.aplicado,0) saldo,
     (t.inconsistente OR coalesce(t.aplicado,0)>abs(b.importe)) revisar,
     (b.importe>0 AND (v.naturaleza='Cobro' OR t.cobros>=2 OR t.lotes IS NOT NULL)
      AND NOT EXISTS(SELECT FROM public.banco_expedientes_cobro e
        WHERE e.organization_id=a.org AND e.cuenta_id=b.cuenta_id AND e.linea=b.evidencia
          AND e.estado_id=b.id AND e.version=b.version)) sin_aviso,
     l.datos lote
   FROM banco b LEFT JOIN aplicaciones t USING(evidencia)
   LEFT JOIN revisiones v ON v.evidencia_id=b.evidencia
   LEFT JOIN LATERAL (
     SELECT jsonb_agg(jsonb_build_object('id',q.lote,'auxiliar',q.auxiliar::text,'banco',b.importe::text,
       'aplicaciones',CASE WHEN q.compatible THEN q.importe::text END,
       'diferenciaAuxiliar',CASE WHEN q.compatible THEN (q.auxiliar-q.importe)::text END,
       'diferenciaBanco',(q.auxiliar-b.importe)::text) ORDER BY q.id) datos
     FROM lotes q WHERE q.cuenta=b.cuenta_id AND q.moneda::text=b.moneda AND q.fecha=b.fecha AND b.importe>0
       AND (t.lotes?q.lote::text OR (linea IS NOT NULL AND (p->>'lote')::uuid=q.lote))
   ) l ON true
 ), causas AS (
   SELECT *,array_remove(ARRAY[CASE WHEN saldo>0 THEN 'remanente' END,
      CASE WHEN aclaracion THEN 'aclaracion' END, CASE WHEN sin_aviso THEN 'sin_aviso' END,
      CASE WHEN lote IS NOT NULL THEN 'lote' END,
      CASE WHEN revisar OR (saldo>0 AND coalesce(naturaleza,'Por identificar')='Por identificar')
      THEN 'sin_determinar' END],NULL) motivos
   FROM base
 ), salida AS MATERIALIZED (
   SELECT * FROM causas WHERE NOT p?'causa' OR p->>'causa'=ANY(motivos)
 )
 SELECT jsonb_agg(jsonb_build_object('id',evidencia,'cuenta',cuenta_id,'statementId',id,'version',version,
   'fecha',fecha,'moneda',moneda,'importe',importe::text,'aplicado',aplicado::text,'remanente',saldo::text,
   'naturaleza',naturaleza,'motivos',motivos) || CASE WHEN lote IS NULL THEN '{}' ELSE jsonb_build_object('lotes',lote) END
   ORDER BY fecha,evidencia),
   jsonb_build_object('meses',meses,'completa',jsonb_array_length(meses)>0 AND NOT EXISTS(
     SELECT FROM jsonb_array_elements(meses) m WHERE m->>'documentosTruncados'='true' OR m->>'coberturaCompleta'<>'true'),
    'proyeccion',NOT EXISTS(SELECT FROM verificacion WHERE proyectada IS NULL) AND NOT EXISTS(
      SELECT FROM docs d WHERE (SELECT count(*) FROM verificacion v WHERE v.id=d.id)<>
       (SELECT count(*) FROM public.banco_evidencias e WHERE e.organization_id=a.org AND e.cuenta_id=d.cuenta_id
        AND e.moneda=d.moneda AND e.origen=d.digest)),
    'conRemanente',count(*) FILTER (WHERE saldo>0),'sinRemanente',count(*) FILTER (WHERE saldo=0),
    'remanentes',coalesce((SELECT jsonb_object_agg(divisa,suma) FROM
      (SELECT moneda divisa,sum(greatest(saldo,0))::text suma FROM salida GROUP BY moneda) g),'{}'))
 INTO filas,resumen FROM salida;
 IF resumen->>'proyeccion'<>'true' THEN RAISE EXCEPTION 'MCP_PROYECCION'; END IF;
 IF linea IS NOT NULL THEN
   IF filas IS NULL OR (p?'lote' AND NOT coalesce(filas#>'{0,lotes}','[]') @> jsonb_build_array(jsonb_build_object('id',p->'lote'))) THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   resumen:=resumen||jsonb_build_object('detalle',detalle#>'{renglones,0}');
 END IF;
 RETURN mcp_privado.pagina(a,'lc_excepciones_mes',p,filas,resumen);
END $$;

-- Facturación. Cada bandeja usa su propia fecha. Conservar moneda y linaje de los conceptos.
CREATE FUNCTION mcp_privado.facturacion(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 ini date:=(p->>'inicio')::date; fin date:=(p->>'fin')::date; cliente uuid:=(p->>'cliente')::uuid;
 clase text:=p->>'tipo'; hoy date:=mcp_privado.hoy(); filas jsonb; resumen jsonb;
BEGIN
 PERFORM mcp_privado.rango(p);
 IF p-ARRAY['inicio','fin','cliente','tipo','cursor']<>'{}' OR clase NOT IN ('rep_pendiente','rep_error','borrador','venta')
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 WITH embarques AS MATERIALIZED (
   SELECT e.id,e.expediente,e.eta,e.tipo_cambio_usd,e.tipo_cambio_eur
   FROM public.embarques e
   WHERE (clase IS NULL OR clase='venta') AND e.organization_id=a.org AND e.deleted_at IS NULL
    AND e.estado NOT IN ('Cotización','Borrador','Cancelado') AND e.facturado_historico=false
    AND e.eta BETWEEN greatest(ini,DATE '2026-04-01') AND least(fin,hoy+3)
    AND (cliente IS NULL OR cliente=e.cliente_id)
 ), facturadas AS MATERIALIZED (
   SELECT f.id,CASE WHEN f.factura_pdf_url IS NOT NULL THEN f.expediente END expediente
   FROM public.facturas f WHERE (clase IS NULL OR clase='venta') AND f.organization_id=a.org
     AND f.deleted_at IS NULL AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
 ), conceptos AS (
   SELECT e.id,e.expediente,e.eta,v.moneda,v.id concepto,v.total,v.estado_facturacion='pendiente' nuevo,
     coalesce(v.estado_facturacion='facturado' OR (v.estado_facturacion='en_proforma' AND pr.estado_proforma='facturada'),false) cubierto,
     CASE v.moneda WHEN 'MXN' THEN false WHEN 'USD' THEN coalesce(e.tipo_cambio_usd,0)<=1
       WHEN 'EUR' THEN coalesce(e.tipo_cambio_eur,0)<=1 ELSE true END sin_tc
   FROM embarques e JOIN public.conceptos_venta v ON v.embarque_id=e.id AND v.organization_id=a.org AND v.deleted_at IS NULL
   LEFT JOIN public.proformas pr ON pr.id=v.proforma_id AND pr.organization_id=a.org AND pr.deleted_at IS NULL
 ), ventas AS (
   SELECT id,expediente,eta,moneda,bool_or(nuevo) nuevos,
     sum(total) FILTER(WHERE NOT cubierto) faltante,coalesce(sum(total) FILTER(WHERE cubierto),0) cubierto,
     jsonb_agg(concepto ORDER BY concepto) FILTER(WHERE NOT cubierto) ids,
     bool_or(sin_tc) FILTER(WHERE NOT cubierto) sin_tc
   FROM conceptos GROUP BY id,expediente,eta,moneda
 ), pendientes AS (
   SELECT 'rep_'||lower(q.estado_rep::text) tipo,q.id,q.fecha_pago fecha,f.numero folio,
     jsonb_build_object('factura',f.id,'importe',q.monto::text,'moneda',q.moneda,
       'conciliado',coalesce((public._mcp_rep_banco(q)->>'conciliado')::boolean,false)) datos
   FROM public.pagos_factura q JOIN public.facturas f ON f.id=q.factura_id AND f.organization_id=a.org
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND f.deleted_at IS NULL AND f.estado<>'Cancelada'
     AND q.fecha_pago BETWEEN ini AND fin AND (cliente IS NULL OR cliente=f.cliente_id)
     AND q.estado_rep IN ('Pendiente','Error') AND (clase IS NULL OR clase='rep_'||lower(q.estado_rep::text))
   UNION ALL
   SELECT 'borrador',f.id,f.fecha_emision,f.numero,jsonb_build_object('importe',f.total::text,'moneda',f.moneda)
   FROM public.facturas f WHERE (clase IS NULL OR clase='borrador') AND f.organization_id=a.org
     AND f.estado='Borrador' AND f.deleted_at IS NULL AND f.facturapi_id IS NULL AND f.uuid_fiscal IS NULL
     AND f.fecha_emision BETWEEN greatest(ini,DATE '2026-07-01') AND fin AND (cliente IS NULL OR cliente=f.cliente_id)
   UNION ALL
   SELECT 'venta',v.id,v.eta,v.expediente,jsonb_build_object('conceptos',jsonb_agg(
     jsonb_build_object('moneda',v.moneda,'pendiente',coalesce(v.faltante,0)::text,'cubierto',v.cubierto::text,
       'sinTasa',coalesce(v.sin_tc,false),'ids',coalesce(v.ids,'[]')) ORDER BY v.moneda))
   FROM ventas v GROUP BY v.id,v.eta,v.expediente
   HAVING bool_or(v.ids IS NOT NULL) AND (bool_or(v.nuevos) OR (
     NOT EXISTS(SELECT FROM public.factura_embarques b JOIN facturadas f ON f.id=b.factura_id
       WHERE b.organization_id=a.org AND b.embarque_id=v.id AND b.activa)
     AND NOT EXISTS(SELECT FROM facturadas f WHERE f.expediente=v.expediente AND f.expediente<>'')))
 )
 SELECT jsonb_agg(jsonb_build_object('id',id,'fecha',fecha,'folio',folio,'tipo',tipo)||datos ORDER BY tipo,fecha,id),
   jsonb_build_object('hoy',hoy,'limiteEta',hoy+3,'topeVisualBorradores',500,
     'borradores',count(*) FILTER(WHERE tipo='borrador'),'ventas',count(*) FILTER(WHERE tipo='venta'),
     'repPendientes',count(*) FILTER(WHERE tipo='rep_pendiente'),'repErrores',count(*) FILTER(WHERE tipo='rep_error'))
 INTO filas,resumen FROM pendientes;
 RETURN mcp_privado.pagina(a,'lc_pendientes_facturacion',p,filas,resumen);
END $$;

-- Las solicitudes pertenecen a una sola conexión, incluida la referencia a su acuse.
CREATE FUNCTION mcp_privado.solicitudes(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 ct uuid:=(p->>'cuenta')::uuid; filas jsonb; instante timestamptz:=mcp_privado.ahora();
BEGIN
 IF p?'inicio' OR p?'fin' THEN PERFORM mcp_privado.rango(p); END IF;
 IF p-ARRAY['inicio','fin','cuenta','estado','familia','cursor']<>'{}' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF ct IS NOT NULL AND NOT EXISTS(SELECT FROM public.cuentas_bancarias c
   WHERE c.organization_id=a.org AND c.id=ct AND c.activa AND c.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 WITH registros AS (
   SELECT s.id,s.cuenta,s.creada,s.vence,s.resumen->>'accion' accion,'ordinaria' familia,
     s.acuse->>'estado' decision,CASE WHEN s.datos->>'accion' NOT IN ('clasificar','vinculos_individuales','consolidacion_embarques')
       THEN s.acuse->>'motivo' END motivo, s.acuse IS NOT NULL resuelta,
     jsonb_build_object('fecha',s.resumen->>'fecha','factura',CASE WHEN s.datos->>'accion'='reasignar' THEN s.datos->>'factura' END,
       'linea',coalesce(s.datos->>'linea',s.resumen->>'linea')) info
   FROM public.mcp_solicitudes s WHERE s.org=a.org AND s.persona=a.persona AND s.acceso=a.id
     AND (a.perfil->>'rol'<>'tesorero' OR s.datos->>'accion' NOT IN ('reasignar','factura_proveedor'))
   UNION ALL
   SELECT h.id,h.cuenta,h.creado,h.vence,'deposito_historico','historica',
     CASE WHEN h.acuse IS NOT NULL THEN 'registrada' END,NULL,h.acuse IS NOT NULL,
     jsonb_build_object('fecha',b.fecha,'linea',b.id)
   FROM public.ag19_depositos h JOIN public.banco_evidencias b ON b.id=h.linea AND b.organization_id=a.org AND b.cuenta_id=h.cuenta
   JOIN public.lp_connections l ON l.org=a.org AND l.conciliacion_2027
   JOIN public.organizations o ON o.id=a.org AND lower(trim(o.nombre))='elogistix'
   WHERE h.organization_id=a.org AND h.autor=a.persona AND h.acceso=a.id AND a.perfil->>'rol' IN ('admin','admin_org','contador')
   UNION ALL
   SELECT r.id,r.cuenta,r.creado,r.vence,'sustitucion_rep','rep',
     CASE WHEN s.id IS NOT NULL THEN CASE WHEN s.fase='finalizada' THEN 'registrada'
       WHEN s.fase='rechazada' THEN 'rechazada' ELSE 'en_tramite' END
       WHEN least(a.vence,r.vence)>instante AND (upper(q.uuid_rep) IS DISTINCT FROM upper(r.original::text)
         OR r.version_pago<>q.updated_at OR r.version_banco IS DISTINCT FROM public._mcp_rep_banco(q)->>'versionBanco')
       THEN 'desactualizada' END,NULL,s.fase='finalizada',
     jsonb_build_object('fecha',q.fecha_pago,'factura',q.factura_id,'pago',q.id,'original',r.original,'fase',s.fase)
   FROM public.mcp_propuestas_rep r JOIN public.pagos_factura q ON q.id=r.pago_id AND q.organization_id=a.org
      AND q.cuenta_bancaria_id=r.cuenta AND q.deleted_at IS NULL
   JOIN public.facturas f ON f.id=q.factura_id AND f.organization_id=a.org AND f.deleted_at IS NULL
   LEFT JOIN public.sustituciones_rep s ON s.propuesta_mcp=r.id AND s.organization_id=a.org
      AND s.pago_id=q.id AND s.original=r.original
   WHERE r.acceso=a.id AND r.organization_id=a.org AND a.perfil->>'rol' IN ('admin','admin_org','contador')
 ), propias AS (
   SELECT r.*,least(a.vence,r.vence) limite,coalesce(r.decision,
     CASE WHEN least(a.vence,r.vence)<=instante THEN 'vencida' ELSE 'pendiente' END) estado
   FROM registros r JOIN public.cuentas_bancarias c ON c.id=r.cuenta AND c.organization_id=a.org AND c.activa AND c.deleted_at IS NULL
   WHERE (ct IS NULL OR ct=r.cuenta) AND (NOT p?'familia' OR p->>'familia'=r.familia)
     AND (NOT p?'inicio' OR (r.creada AT TIME ZONE 'America/Mexico_City')::date BETWEEN (p->>'inicio')::date AND (p->>'fin')::date)
 )
 SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'cuenta',cuenta,'creada',creada,'vence',limite,
    'accion',accion,'familia',familia,'estado',estado,'porVencer',estado='pendiente' AND limite<=instante+interval '10 minutes',
    'acuse',CASE WHEN resuelta THEN id END,
    'motivo',CASE WHEN estado IN ('devuelta','rechazada') THEN left(motivo,200) END)||info)
    ORDER BY (estado='pendiente') DESC,creada DESC,id)
 INTO filas FROM propias WHERE NOT p?'estado' OR estado=p->>'estado';
 RETURN mcp_privado.pagina(a,'lc_mis_solicitudes',p,filas,'{}',50);
END $$;

CREATE OR REPLACE FUNCTION mcp_privado.catalogo() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY['lc_cuentas','lc_excepciones_mes',
   'lc_pendientes_facturacion',
   'lc_mis_solicitudes']::text[]
$$;

CREATE OR REPLACE FUNCTION mcp_privado.dominio(a public.mcp_accesos,n text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF n='lc_cuentas' AND p='{}'::jsonb THEN RETURN public._mcp_consulta(a.org,p); END IF;
 IF n='lc_excepciones_mes' THEN RETURN mcp_privado.excepciones(a,p); END IF;
 IF n='lc_pendientes_facturacion' THEN RETURN mcp_privado.facturacion(a,p); END IF;
 IF n='lc_mis_solicitudes' THEN RETURN mcp_privado.solicitudes(a,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;
