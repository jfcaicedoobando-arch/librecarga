-- Una fila por factura. Reproducir los filtros de cxc_aging_clientes y cxp_aging_proveedores
-- sin asignar una identidad Auth al proceso de servicio. Los tests las contrastan con ambos RPC.
CREATE FUNCTION mcp_privado.cartera(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE vista text:=p->>'vista'; tercero_id uuid:=(p->>'tercero')::uuid; divisa text:=p->>'moneda';
 referencia date:=coalesce((p->>'referencia')::date,mcp_privado.hoy());
 lunes date:=date_trunc('week',referencia::timestamp)::date;
 filas jsonb; resumen jsonb;
BEGIN
 IF vista IS NULL OR vista NOT IN ('cobrar','pagar','flujo')
   OR p-ARRAY['vista','tercero','moneda','referencia','cursor']<>'{}' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 WITH ventas AS MATERIALIZED (
   SELECT f.* FROM public.facturas f WHERE vista<>'pagar' AND f.organization_id=a.org AND f.deleted_at IS NULL
     AND (tercero_id IS NULL OR f.cliente_id=tercero_id) AND (divisa IS NULL OR f.moneda::text=divisa)
     AND f.estado IN ('Emitida','Parcialmente pagada','Vencida','Pagada')
     AND coalesce(f.cancellation_status,'none') NOT IN ('pending','verifying','accepted')
     AND NOT EXISTS(SELECT FROM public.refacturaciones r WHERE r.factura_original_id=f.id AND r.estado='completado')
 ), pagos AS (
   SELECT q.factura_id,sum(q.monto_aplicado_factura) importe FROM public.pagos_factura q JOIN ventas v ON v.id=q.factura_id
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND NOT public.pago_rep_anulado(q.estado_rep) GROUP BY q.factura_id
 ), notas AS (
   SELECT n.factura_id,sum(public.nc_convertida_a_moneda_factura(n.monto,n.moneda::text,n.tipo_cambio,
     f.moneda::text,f.tipo_cambio)) importe FROM public.factura_notas_credito n JOIN ventas f ON f.id=n.factura_id
   WHERE n.organization_id=a.org AND n.deleted_at IS NULL AND n.estado IN ('Timbrada','Aplicada') GROUP BY n.factura_id
 ), compras AS MATERIALIZED (
   SELECT f.* FROM public.proveedor_facturas f WHERE vista<>'cobrar' AND f.organization_id=a.org AND f.deleted_at IS NULL
    AND (tercero_id IS NULL OR f.proveedor_id=tercero_id) AND (divisa IS NULL OR f.moneda::text=divisa)
 ), documentos AS (
   SELECT 'cobrar' clase,f.id,f.numero folio,f.cliente_id tercero,f.cliente_nombre nombre,
     f.moneda::text moneda,f.tipo_cambio tasa,f.fecha_emision emision,
     coalesce(f.fecha_vencimiento,f.fecha_emision) vence,
     round(greatest(f.total-coalesce(q.importe,0)-coalesce(n.importe,0),0),2) saldo,
     coalesce(q.importe,0) pagado,coalesce(n.importe,0) notas
   FROM ventas f LEFT JOIN pagos q ON q.factura_id=f.id LEFT JOIN notas n ON n.factura_id=f.id
   WHERE f.estado<>'Pagada' OR q.importe>0
   UNION ALL
   SELECT 'pagar',f.id,f.folio_interno,f.proveedor_id,f.proveedor_nombre,f.moneda::text,f.tipo_cambio_usd,f.fecha_emision,
     coalesce(CASE WHEN vista='flujo' THEN f.fecha_programada_pago END,f.fecha_vencimiento,f.fecha_emision),
     s.saldo,s.pagado,s.notas_credito_aplicadas
   FROM compras f JOIN public.v_proveedor_facturas_saldo s ON s.proveedor_factura_id=f.id AND s.organization_id=a.org
   WHERE f.estado NOT IN ('Cancelada','Borrador') AND f.estado_aprobacion<>'rechazada'
     AND NOT (f.estado='Pagada' AND s.saldo<=0.01 AND s.pagado+s.notas_credito_aplicadas>0)
   UNION ALL
   SELECT 'comision',l.id,NULL,l.vendedora_id,NULL,'MXN',1,NULL,
     ((l.periodo||'-05')::date+interval '1 month')::date,l.total_mxn,0,0
   FROM public.liquidaciones_comision l
   WHERE vista='flujo' AND l.organization_id=a.org AND l.deleted_at IS NULL AND l.fecha_pago IS NULL
     AND l.estado<>'Cancelada' AND l.periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
     AND (divisa IS NULL OR divisa='MXN') AND (tercero_id IS NULL OR l.vendedora_id=tercero_id)
 ), saldos AS MATERIALIZED (
   SELECT d.*,referencia-vence dias,
     CASE WHEN moneda='MXN' THEN 1 WHEN tasa>1 THEN tasa END tc
   FROM documentos d WHERE saldo>0.005
 ), antiguedad AS (
   SELECT moneda,sum(saldo) total,
     coalesce(sum(saldo) FILTER(WHERE dias<=0),0) vigente,
     coalesce(sum(saldo) FILTER(WHERE dias BETWEEN 1 AND 30),0) d1,
     coalesce(sum(saldo) FILTER(WHERE dias BETWEEN 31 AND 60),0) d31,
     coalesce(sum(saldo) FILTER(WHERE dias BETWEEN 61 AND 90),0) d61,
     coalesce(sum(saldo) FILTER(WHERE dias>90),0) d91
   FROM saldos WHERE vista<>'flujo' GROUP BY moneda
 ), cuentas AS MATERIALIZED (
   SELECT c.id,c.moneda::text moneda,public.saldo_cuenta_bancaria(c.id) saldo,
     CASE WHEN c.moneda::text='MXN' THEN 1 WHEN c.moneda::text='USD' AND t.usd_mxn>1 THEN t.usd_mxn
       WHEN c.moneda::text='EUR' AND t.eur_mxn>1 THEN t.eur_mxn END tc,t.fecha
   FROM public.cuentas_bancarias c LEFT JOIN public.tc_dof_vigente(mcp_privado.hoy()) t ON true
   WHERE vista='flujo' AND c.organization_id=a.org AND c.activa AND c.deleted_at IS NULL
     AND (divisa IS NULL OR c.moneda::text=divisa)
 ), ventana AS MATERIALIZED (
   SELECT *,round(saldo*tc,2) mxn FROM saldos WHERE vista='flujo' AND vence BETWEEN lunes AND lunes+27
 ), caja AS (
   SELECT CASE WHEN bool_and(saldo IS NOT NULL AND (tc IS NOT NULL OR saldo=0))
     THEN sum(coalesce(round(saldo*tc,2),0)) END inicial FROM cuentas
 ), semanas AS (
   SELECT lunes+i*7 inicio,lunes+i*7+6 fin,
     coalesce(sum(mxn) FILTER(WHERE clase='cobrar'),0) entradas,
     coalesce(sum(mxn) FILTER(WHERE clase<>'cobrar'),0) salidas
   FROM generate_series(0,3) i LEFT JOIN ventana ON vence BETWEEN lunes+i*7 AND lunes+i*7+6 GROUP BY i
 ), proyeccion AS (
   SELECT s.*,c.inicial+sum(entradas-salidas) OVER(ORDER BY inicio) proyectado
   FROM semanas s CROSS JOIN caja c
 ), exclusion AS (
   SELECT 'banco' clase,moneda,saldo FROM cuentas WHERE tc IS NULL AND saldo<>0
   UNION ALL SELECT clase,moneda,saldo FROM ventana WHERE tc IS NULL
 ), pendientes AS (
   SELECT clase,moneda,sum(saldo) monto,count(*) cantidad FROM saldos WHERE vista='flujo' AND vence<lunes GROUP BY clase,moneda
 ), detalle AS (
   SELECT *,CASE WHEN vista='flujo' THEN round(saldo*tc,2) END mxn
   FROM saldos WHERE vista<>'flujo' OR vence BETWEEN lunes AND lunes+27
 )
 SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'tipo',clase,'folio',folio,'tercero',tercero,
    'nombre',left(nombre,100),'moneda',moneda,'saldo',saldo::text,'pagado',pagado::text,'notas',notas::text,
    'fecha',vence,'diasVencido',greatest(dias,0),
    'mxn',mxn::text,'tasa',CASE WHEN vista='flujo' THEN tc::text END,'fechaDocumento',emision)) ORDER BY vence,id,clase),
   jsonb_build_object('referencia',referencia,'vista',vista,'alcance',CASE WHEN vista='flujo' THEN 'estimacion' ELSE 'saldos_actuales' END,
     'documentacionPendiente',(SELECT count(*) FROM compras WHERE estado_captura='pendiente_xml' AND estado<>'Cancelada'),
     'divisas',coalesce((SELECT jsonb_agg(jsonb_build_object('moneda',moneda,'total',total::text,'vigente',vigente::text,
       'd1_30',d1::text,'d31_60',d31::text,'d61_90',d61::text,'mas90',d91::text) ORDER BY moneda) FROM antiguedad),'[]'))
   ||CASE WHEN vista<>'flujo' THEN '{}'::jsonb ELSE jsonb_build_object(
    'inicialMxn',(SELECT inicial::text FROM caja),'parcial',EXISTS(SELECT FROM exclusion) OR (SELECT inicial IS NULL FROM caja)
       OR tercero_id IS NOT NULL OR divisa IS NOT NULL,
    'cuentas',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'moneda',moneda,'saldo',saldo::text,'tasa',tc::text,
       'fechaDof',CASE WHEN moneda<>'MXN' THEN fecha END) ORDER BY id) FROM cuentas),'[]'),
    'semanas',(SELECT jsonb_agg(jsonb_build_object('inicio',inicio,'fin',fin,'entradasMxn',entradas::text,
      'salidasMxn',salidas::text,'flujoMxn',(entradas-salidas)::text,
      'saldoMxn',proyectado::text,'deficit',proyectado<0) ORDER BY inicio) FROM proyeccion),
    'sinTasa',coalesce((SELECT jsonb_agg(jsonb_build_object('tipo',clase,'moneda',moneda,'nominal',monto::text)
      ORDER BY clase,moneda) FROM (SELECT clase,moneda,sum(saldo) monto FROM exclusion GROUP BY clase,moneda) x),'[]'),
    'fuera',coalesce((SELECT jsonb_agg(jsonb_build_object('tipo',clase,'moneda',moneda,'nominal',monto::text,'cantidad',cantidad)
      ORDER BY clase,moneda) FROM pendientes),'[]')) END
 INTO filas,resumen FROM detalle;
 RETURN mcp_privado.pagina(a,'lc_cartera',p,filas,resumen);
END $$;

-- Cotejo local. La cuenta destino y el acceso son internos al servidor, nunca parámetros del asistente.
CREATE FUNCTION mcp_privado.envios(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 ini date:=(p->>'inicio')::date; fin date:=(p->>'fin')::date; hasta date;
 salto int; bloque jsonb; seleccion jsonb:='[]'; filas jsonb; ventanas int:=0; paginas int:=0;
BEGIN
 PERFORM mcp_privado.rango(p);
 IF fin-ini>92 OR p-ARRAY['vista','inicio','fin','evento','cursor']<>'{}' THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 WHILE ini<=fin LOOP
   hasta:=least(ini+31,fin);
   ventanas:=ventanas+1;
   salto:=0;
   LOOP
     bloque:=public._mcp_envios(a.org,(p-'cursor')||jsonb_build_object('inicio',ini,'fin',hasta,'offset',salto));
     paginas:=paginas+1;
     seleccion:=seleccion||(bloque->'eventos');
     salto:=(bloque->>'siguienteOffset')::int;
     EXIT WHEN salto IS NULL;
     IF salto>=5000 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
   END LOOP;
   ini:=hasta+1;
 END LOOP;
 -- La fecha de preparación puede caer en otra ventana que la fuente vigente.
 SELECT jsonb_agg(item ORDER BY (item->>'version')::bigint,item->>'evento') INTO filas
 FROM (SELECT DISTINCT item FROM jsonb_array_elements(seleccion) item) q;
 RETURN mcp_privado.pagina(a,'lc_cotejo_contable',p,filas,jsonb_build_object('ventanas',ventanas,'paginas',paginas),50);
END $$;

CREATE FUNCTION mcp_privado.banco_contable(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 ini date:=((p->>'mes')||'-01')::date; fin date:=(ini+interval '1 month')::date-1;
 ct uuid:=(p->>'cuenta')::uuid; cabecera jsonb; filas jsonb; incompleta boolean;
BEGIN
 IF ct IS NULL OR p-ARRAY['vista','cuenta','mes','libro','idLibro','cursor']<>'{}' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 cabecera:=public._mcp_cobertura_bancaria(a.org,jsonb_build_object('inicio',ini,'fin',fin,'cuenta',ct))#>'{meses,0}';
 WITH lineas AS (
   SELECT d.id,d.version,x.id fuente,x.date fecha,x.amount importe,e.id evidencia,
     coalesce((SELECT sum(b.importe) FROM public.banco_aplicaciones b
       JOIN public.bbva_movimientos m ON m.id=b.movimiento_id AND m.organization_id=a.org AND m.cuenta_bancaria_id=ct
         AND m.deleted_at IS NULL AND sign(m.abono-m.cargo)=sign(x.amount)
       WHERE b.evidencia_id=e.id AND b.reverso IS NULL AND NOT EXISTS(
         SELECT FROM public.banco_aplicaciones z WHERE z.reverso=b.id)),0) aplicado
   FROM jsonb_array_elements(cabecera->'documentos') doc
   JOIN public.banco_estados d ON d.id=(doc->>'statementId')::uuid AND d.organization_id=a.org AND d.cuenta_id=ct
   JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
   CROSS JOIN LATERAL jsonb_to_recordset(v.lectura->'lines') x(id uuid,date date,amount numeric)
   LEFT JOIN public.banco_evidencias e ON e.id=x.id AND e.organization_id=a.org AND e.cuenta_id=ct AND e.moneda=d.moneda
     AND e.origen=d.digest AND e.fecha=x.date AND e.importe=x.amount
   WHERE x.date BETWEEN ini AND fin
 )
 SELECT jsonb_agg(jsonb_build_object('statementId',id,'version',version,'linea',fuente,'fecha',fecha,
   'importe',importe::text,'aplicado',aplicado::text,'remanente',(abs(importe)-aplicado)::text) ORDER BY fecha,id,fuente),
   bool_or(evidencia IS NULL) INTO filas,incompleta FROM lineas;
 IF incompleta THEN RAISE EXCEPTION 'MCP_PROYECCION'; END IF;
 RETURN mcp_privado.pagina(a,'lc_cotejo_contable',p,filas,cabecera);
END $$;

CREATE FUNCTION mcp_privado.cotejo(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 l public.lp_connections; origen jsonb; dia date:=(p->>'fecha')::date; v text:=p->>'vista';
BEGIN
 SELECT * INTO l FROM public.lp_connections WHERE org=a.org;
 IF v='eventos' THEN origen:=mcp_privado.envios(a,p);
 ELSIF v='banco' THEN origen:=mcp_privado.banco_contable(a,p);
 ELSIF v='corte' THEN
   IF p-ARRAY['vista','fecha','corteCartera']<>'{}' OR dia IS NULL OR dia>mcp_privado.hoy()
     OR dia<l.cutoff THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
   origen:=jsonb_build_object('corte',dia,'zonaHoraria','America/Mexico_City',
     'parcial',extract(day FROM dia+1)<>1,'compatible',coalesce((p->>'corteCartera')::date=dia,true),
     'resumen',CASE WHEN l.state IN ('paused','active') THEN public.lp_closing_summary(a.org,dia)-'asOf' END);
 ELSE RAISE EXCEPTION 'MCP_DATOS'; END IF;
 RETURN origen||jsonb_build_object('consulta',p-'cursor','estado',coalesce(l.state,'sin_conexion'),
    'suspendido',coalesce(l.suspended OR l.remote_suspended,false),
    'interno',jsonb_build_object('acceso',a.id,'org',a.org,'company',l.company,'cutoff',l.cutoff,'revision',l.revision));
END $$;

-- Sólo simulación. Se comparte la validación del original y del aviso del ERP.
-- Primero se calcula la capacidad de cada línea, después la de los apuntes compartidos.
CREATE FUNCTION mcp_privado.deposito(empresa uuid,ct uuid,d jsonb) RETURNS jsonb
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
   WHERE j->>'elegible'<>'true' OR m.abono<=0 OR m.cargo<>0 OR m.fecha<>e.fecha
    OR ((j->>'cobros')::int>0 AND j->>'coincideCobro'<>'true') OR (requiere AND j->>'coincideCobro'<>'true')
 );
 RETURN jsonb_build_object('linea',e.id,'fecha',e.fecha,'statementId',d->'statementId','version',d->'version',
   'moneda',e.moneda,'banco',e.importe::text,'disponible',(e.importe-usado)::text,'simulado',reparto::text,
   'remanente',greatest(e.importe-usado-reparto,0)::text,'exceso',greatest(reparto+usado-e.importe,0)::text,
   'elegible',coalesce(apto,false),'requiereAviso',requiere,'estadoAviso',estado,'aviso',CASE WHEN estado='vigente' THEN aviso->'avisoId' END,
   'partidas',detalle,'incompleta',NOT completo,'versionLinea',public.banco_version_linea(e))||coalesce(opcion,'{}');
END $$;

CREATE FUNCTION mcp_privado.remesa(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE ct uuid:=(p->>'cuenta')::uuid; lineas jsonb; auxiliares jsonb; firma text; valido boolean; numero int;
BEGIN
 IF p-ARRAY['cuenta','depositos','revision']<>'{}' OR ct IS NULL
   OR coalesce(jsonb_array_length(p->'depositos'),0) NOT BETWEEN 1 AND 10
   OR jsonb_array_length(p->'depositos')<>(SELECT count(DISTINCT (d->>'linea')::uuid) FROM jsonb_array_elements(p->'depositos') d)
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT jsonb_agg(mcp_privado.deposito(a.org,ct,d) ORDER BY d->>'linea') INTO lineas FROM jsonb_array_elements(p->'depositos') d;
 WITH usadas AS (
   SELECT (x->>'movimiento')::uuid id,min((x->>'disponible')::numeric) disponible,
     sum((x->>'importe')::numeric) importe,count(*) cantidad
   FROM jsonb_array_elements(lineas) l CROSS JOIN LATERAL jsonb_array_elements(l->'partidas') x
   GROUP BY 1
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('movimiento',id,'disponible',disponible::text,'simulado',importe::text,
   'exceso',greatest(importe-disponible,0)::text,'remanente',greatest(disponible-importe,0)::text) ORDER BY id),'[]'),
   coalesce(sum(cantidad),0),coalesce(bool_and(disponible>=importe),false)
 INTO auxiliares,numero,valido FROM usadas;
 firma:=encode(sha256(convert_to(jsonb_build_array(a.id,a.org,ct,lineas,auxiliares,
   (SELECT revision FROM mcp_privado.permisos WHERE acceso=a.id))::text,'UTF8')),'hex');
 IF p?'revision' AND p->>'revision' IS DISTINCT FROM firma THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 RETURN jsonb_build_object('corte',mcp_privado.hoy(),'zonaHoraria','America/Mexico_City','cuenta',ct,'revision',firma,
   'depositos',lineas,'movimientos',auxiliares,'numeroPartidas',numero,'soloErp',numero>10 OR jsonb_array_length(lineas)>1,
   'viable',valido AND NOT EXISTS(SELECT FROM jsonb_array_elements(lineas) l WHERE l->>'elegible'<>'true'));
END $$;

CREATE OR REPLACE FUNCTION mcp_privado.catalogo() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY['lc_cuentas','lc_excepciones_mes',
   'lc_pendientes_facturacion',
   'lc_mis_solicitudes',
   'lc_cartera',
   'lc_simular_remesa',
   'lc_cotejo_contable']::text[]
$$;

CREATE OR REPLACE FUNCTION mcp_privado.dominio(a public.mcp_accesos,n text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF n='lc_cuentas' AND p='{}'::jsonb THEN RETURN public._mcp_consulta(a.org,p); END IF;
 IF n='lc_excepciones_mes' THEN RETURN mcp_privado.excepciones(a,p); END IF;
 IF n='lc_pendientes_facturacion' THEN RETURN mcp_privado.facturacion(a,p); END IF;
 IF n='lc_mis_solicitudes' THEN RETURN mcp_privado.solicitudes(a,p); END IF;
 IF n='lc_cartera' THEN RETURN mcp_privado.cartera(a,p); END IF;
 IF n='lc_simular_remesa' THEN RETURN mcp_privado.remesa(a,p); END IF;
 IF n='lc_cotejo_contable' THEN RETURN mcp_privado.cotejo(a,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;
