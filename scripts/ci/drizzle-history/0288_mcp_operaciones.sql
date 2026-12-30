-- Los operadores sólo pueden consultar los expedientes que el tablero les asigna.
-- El acceso gerencial permite ver el equipo y acotar por miembro activo, sin exponer correos.
CREATE FUNCTION mcp_privado.alertas(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 hoy date:=mcp_privado.hoy(); actor uuid:=(p->>'responsable')::uuid; uno uuid:=(p->>'embarque')::uuid;
 dias int:=(p->>'horizonteDias')::int; filas jsonb; resumen jsonb;
BEGIN
 IF p-ARRAY['estado','responsable','embarque','horizonteDias','soloAlertas','cursor']<>'{}'
    OR dias NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF a.perfil->>'rol' NOT IN ('admin','admin_org','gerente_visor','gerente_operaciones') THEN
   IF actor IS NOT NULL AND actor<>a.persona THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   actor:=a.persona;
 END IF;
 WITH equipo AS MATERIALIZED (
   SELECT m.user_id,u.email FROM public.organization_members m JOIN auth.users u ON u.id=m.user_id
   WHERE m.organization_id=a.org AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
     AND u.email IS NOT NULL AND u.email<>''
 ), activos AS MATERIALIZED (
   SELECT e.id,e.expediente,e.estado,e.eta,m.user_id responsable FROM public.embarques e
   LEFT JOIN equipo m ON m.email=e.operador
   WHERE e.organization_id=a.org AND e.deleted_at IS NULL AND e.cerrado_at IS NULL
     AND e.estado IN ('Confirmado','En Tránsito','En Proceso','Arribo','En Aduana','Entregado','EIR','Por liquidar')
     AND (actor IS NULL OR actor=m.user_id) AND (uno IS NULL OR e.id=uno)
     AND (NOT p?'estado' OR p->>'estado'=e.estado::text)
     AND (dias IS NULL OR e.eta BETWEEN hoy AND hoy+dias)
 ), eventos AS (
   SELECT v.embarque_id,max(v.fecha) ultimo FROM public.eventos_embarque v JOIN activos e ON v.embarque_id=e.id
   WHERE v.organization_id=a.org AND v.deleted_at IS NULL GROUP BY v.embarque_id
 ), pendientes AS (
   SELECT d.embarque_id,count(*) cantidad, jsonb_agg(d.id ORDER BY d.id) ids
   FROM public.documentos_embarque d JOIN activos e ON e.id=d.embarque_id
   WHERE d.organization_id=a.org AND d.deleted_at IS NULL AND d.estado='Pendiente' GROUP BY d.embarque_id
 ), demoras AS (
   SELECT embarque_id,count(*) cantidad FROM (
     SELECT x.embarque_id FROM public.conceptos_costo x JOIN activos e ON x.embarque_id=e.id
     WHERE x.organization_id=a.org AND x.deleted_at IS NULL AND x.autorizacion_estado='pendiente'
     UNION ALL
     SELECT x.embarque_id FROM public.conceptos_venta x JOIN activos e ON x.embarque_id=e.id
     WHERE x.organization_id=a.org AND x.deleted_at IS NULL AND x.autorizacion_estado='pendiente'
   ) q GROUP BY embarque_id
 ), expediente AS MATERIALIZED (
   SELECT e.*,hoy-(v.ultimo AT TIME ZONE 'America/Mexico_City')::date antiguedad,
     e.estado='En Tránsito' AND e.eta BETWEEN hoy AND hoy+2
       AND (v.ultimo IS NULL OR v.ultimo<((e.eta-2)::timestamp AT TIME ZONE 'America/Mexico_City')) prearribo,
     coalesce(d.cantidad,0) faltan,coalesce(d.ids,'[]') documentos,coalesce(m.cantidad,0) autorizaciones,
     CASE WHEN e.estado IN ('Entregado','EIR','Por liquidar') THEN ARRAY(
       SELECT x->>'regla' FROM jsonb_array_elements(public.validar_cierre_embarque(e.id)->'checks') x
       WHERE x->>'ok' IS DISTINCT FROM 'true' ORDER BY 1) END bloqueos
   FROM activos e LEFT JOIN eventos v ON e.id=v.embarque_id
   LEFT JOIN pendientes d ON e.id=d.embarque_id LEFT JOIN demoras m ON e.id=m.embarque_id
 ), clasificacion AS (
   SELECT *,array_remove(ARRAY[
     CASE WHEN prearribo THEN 'prearribo' END,
     CASE WHEN estado='En Tránsito' AND (antiguedad IS NULL OR antiguedad>=7) THEN 'sin_seguimiento' END,
     CASE WHEN faltan>0 THEN 'documentos' END,CASE WHEN autorizaciones>0 THEN 'demoras' END,
     CASE WHEN cardinality(bloqueos)>0 THEN 'cierre' END],NULL) motivos
   FROM expediente
 )
 SELECT jsonb_agg(jsonb_build_object('id',id,'expediente',expediente,'estado',estado,'responsable',responsable,
     'eta',eta,'diasSinSeguimiento',antiguedad,'motivos',motivos,'faltantes',faltan,
     'documentos',CASE WHEN uno IS NOT NULL THEN documentos ELSE '[]' END,
     'demorasPendientes',autorizaciones,'bloqueos',bloqueos)
     ORDER BY prearribo DESC NULLS LAST,eta ASC NULLS LAST,cardinality(motivos) DESC,antiguedad DESC NULLS FIRST,id),
   jsonb_build_object('expedientes',count(*),'alertas',coalesce(sum(cardinality(motivos)),0),
     'activos',(SELECT count(*) FROM activos))
 INTO filas,resumen FROM clasificacion
 WHERE uno IS NOT NULL OR cardinality(motivos)>0 OR p->>'soloAlertas'='false';
 IF uno IS NOT NULL AND filas IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.pagina(a,'lc_alertas_embarques',p,filas,resumen);
END $$;

-- Comparativo de costos por concepto y moneda. La compra bruta conserva las
-- asignaciones por renglón. El resultado neto procede exclusivamente del P&L.
CREATE FUNCTION mcp_privado.columnas(e public.embarques) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH cot AS (
   SELECT c.id,c.version,c.version_aceptada FROM public.cotizaciones c
   WHERE c.organization_id=e.organization_id AND c.id=e.cotizacion_id AND c.deleted_at IS NULL
 ), aceptados AS (
   SELECT k.concepto,k.moneda,k.costo_total monto FROM public.cotizacion_costos k
   JOIN cot c ON k.cotizacion_id=c.id AND c.version_aceptada=c.version
   WHERE k.organization_id=e.organization_id AND k.deleted_at IS NULL
   UNION ALL
   SELECT k.concepto,k.moneda,k.costo_total FROM public.cotizacion_costos_historico k
   JOIN cot c ON k.cotizacion_id=c.id AND c.version_aceptada<>c.version AND k.version=c.version_aceptada
   WHERE k.organization_id=e.organization_id
 ), costos AS MATERIALIZED (
   SELECT cc.id,cc.concepto,cc.moneda::text moneda,cc.monto FROM public.conceptos_costo cc
   WHERE cc.embarque_id=e.id AND cc.organization_id=e.organization_id AND cc.deleted_at IS NULL
     AND cc.origen<>'ajuste_factura_proveedor'
 ), cambios AS (
   SELECT DISTINCT ON (lower(trim(j->>'concepto')),upper(j->>'moneda'))
     lower(trim(j->>'concepto')) concepto,upper(j->>'moneda') moneda,(j->>'monto_actual')::numeric monto
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.tarifa_delta_jsonb->'costos_refrescados')='array'
     THEN e.tarifa_delta_jsonb->'costos_refrescados' ELSE '[]' END) WITH ORDINALITY x(j,i)
   WHERE j->>'monto_actual' ~ '^-?[0-9]{1,18}([.][0-9]{1,12})?$' ORDER BY 1,2,i
 ), compras AS (
   SELECT c.concepto,p.id,p.moneda::text moneda,v.monto*coalesce(nullif(v.cantidad,0),1) monto,
     p.tipo_cambio_usd tc,p.fecha_emision fecha
   FROM costos c JOIN public.proveedor_facturas_conceptos v ON v.concepto_costo_id=c.id
     AND v.organization_id=e.organization_id AND v.monto>0
   JOIN public.proveedor_facturas p ON p.id=v.proveedor_factura_id AND p.organization_id=e.organization_id
     AND p.deleted_at IS NULL AND p.estado NOT IN ('Borrador','Cancelada') AND p.estado_aprobacion IS DISTINCT FROM 'rechazada'
   UNION ALL
   SELECT '(sin desglose)',p.id,p.moneda::text,p.subtotal,p.tipo_cambio_usd,p.fecha_emision
   FROM public.proveedor_facturas p WHERE p.organization_id=e.organization_id AND p.embarque_id=e.id
     AND p.deleted_at IS NULL AND p.estado NOT IN ('Borrador','Cancelada') AND p.estado_aprobacion IS DISTINCT FROM 'rechazada'
     AND NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos v JOIN public.conceptos_costo cc
       ON cc.id=v.concepto_costo_id AND cc.organization_id=e.organization_id AND cc.deleted_at IS NULL
         AND cc.origen<>'ajuste_factura_proveedor' WHERE v.proveedor_factura_id=p.id AND v.monto>0)
 ), convertido AS (
   SELECT c.*,t.tc vigente,CASE WHEN c.moneda='MXN' THEN 1 WHEN c.moneda='USD' THEN e.tipo_cambio_usd
     WHEN c.moneda='EUR' THEN e.tipo_cambio_eur END base
   FROM compras c LEFT JOIN LATERAL public.tc_para_documento(c.fecha,c.moneda,c.tc,
     CASE WHEN c.moneda='EUR' THEN e.tipo_cambio_eur ELSE e.tipo_cambio_usd END) t ON true
 ), consolidado AS (
   SELECT lower(trim(concepto)) concepto,moneda,sum(monto) FILTER(WHERE clase='oferta') cotizado,
     sum(monto) FILTER(WHERE clase='presupuesto') presupuesto,
     sum(monto) FILTER(WHERE clase='factura') facturado,
     coalesce(jsonb_agg(DISTINCT id ORDER BY id) FILTER(WHERE id IS NOT NULL),'[]') facturas
   FROM (SELECT concepto,moneda,monto,'oferta' clase,NULL::uuid id FROM aceptados
     UNION ALL SELECT concepto,moneda,monto,'presupuesto',NULL FROM costos
     UNION ALL SELECT concepto,moneda,monto,'factura',id FROM compras) q
   GROUP BY 1,2
 ), ejes AS (
   SELECT c.*,coalesce(t.monto,c.cotizado,c.presupuesto) ajustado,t.monto IS NOT NULL sellado
   FROM consolidado c LEFT JOIN cambios t USING(concepto,moneda)
 )
 SELECT jsonb_build_object('cotizacion',(SELECT id FROM cot),'versionAceptada',(SELECT version_aceptada FROM cot),
   'efectoCambioComprasMxn',(SELECT CASE WHEN bool_and(vigente IS NOT NULL AND base IS NOT NULL AND (moneda='MXN' OR base>1))
      THEN round(sum(monto*(vigente-base)),2)::text END FROM convertido),
   'columnas',coalesce((SELECT jsonb_agg(jsonb_build_object('concepto',concepto,'moneda',moneda,
     'cotizado',cotizado::text,'ajustado',ajustado::text,'presupuesto',presupuesto::text,'ajusteSellado',sellado,
     'facturado',facturado::text,'facturas',facturas,'cambioTarifa',(ajustado-cotizado)::text,
     'cambioOperativo',(presupuesto-ajustado)::text,'cambioCompra',(facturado-ajustado)::text)
     ORDER BY concepto,moneda) FROM ejes),'[]'))
$$;

CREATE FUNCTION mcp_privado.rentabilidad(e public.embarques,minimo numeric) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 r jsonb:=public.pnl_financiero_embarque(e.id); costos boolean; ingresos boolean;
 faltan int:=(r#>>'{costos_documentacion,sin_documentar}')::int;
 primas int:=(r#>>'{seguros_cobertura,inconsistentes}')::int;
 ventas int:=(r#>>'{ingresos_documentacion,facturas}')::int;
 sin_tc int:=(r->>'excluidos_sin_tc')::int;
 venta numeric; costo numeric; utilidad numeric; margen numeric;
BEGIN
 costos:=r->>'estado_costos'='completo' AND faltan=0 AND primas=0;
 ingresos:=r->>'estado_ingresos'='completo' AND ventas>0;
 IF costos THEN costo:=(r#>>'{costo,real_mxn}')::numeric; END IF;
 IF ingresos THEN venta:=(r#>>'{venta,real_mxn}')::numeric; END IF;
 IF costos AND ingresos AND sin_tc=0 THEN
   utilidad:=(r->>'utilidad_mxn')::numeric;
   IF venta>0 THEN margen:=(r->>'margen_real_pct')::numeric; END IF;
 END IF;
 RETURN mcp_privado.columnas(e)||jsonb_build_object('id',e.id,'expediente',e.expediente,
   'fecha',(e.fecha_creacion AT TIME ZONE 'America/Mexico_City')::date,'ventaMxn',venta::text,
   'costoMxn',costo::text,'utilidadMxn',utilidad::text,'margenPct',round(margen,4)::text,
   'minimoPct',minimo::text,'debajoDelMinimo',margen<minimo,
   'efectoVentaMxn',CASE WHEN sin_tc=0 THEN (venta-(r#>>'{venta,presupuestada_mxn}')::numeric)::text END,
   'efectoCostoMxn',CASE WHEN sin_tc=0 THEN ((r#>>'{costo,presupuestado_mxn}')::numeric-costo)::text END,
   'completa',utilidad IS NOT NULL,'conceptosSinSoporte',faltan,'ventasDocumentadas',ventas,
   'segurosVinculados',(r#>>'{seguros_cobertura,vinculados}')::int,
   'creditosVenta',(r#>>'{ingresos_documentacion,notas_credito_activas}')::int,
   'motivos',array_remove(ARRAY[
     CASE WHEN costos IS NOT TRUE THEN 'costo_sin_documentar' END,
     CASE WHEN ingresos IS NOT TRUE THEN 'venta_sin_documentar' END,
     CASE WHEN sin_tc>0 OR (r#>>'{ingresos_documentacion,facturas_sin_valoracion}')::int>0 THEN 'sin_tasa' END,
     CASE WHEN primas>0 THEN 'seguro_incompleto' END,
     CASE WHEN venta<=0 THEN 'venta_no_positiva' END,
     CASE WHEN (r#>>'{ingresos_documentacion,repartos_provisionales}')::int>0 THEN 'reparto_provisional' END,
     CASE WHEN (r->>'facturas_sobreasignadas')::int>0 THEN 'sobreasignacion' END,
     CASE WHEN (r->>'costo_sin_asignar_mxn')::numeric>0 THEN 'asignacion_parcial' END],NULL));
END $$;

CREATE FUNCTION mcp_privado.margen(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 uno uuid:=(p->>'embarque')::uuid; ini date:=(p->>'inicio')::date; fin date:=(p->>'fin')::date;
 filas jsonb; resumen jsonb; minimo numeric;
BEGIN
 IF p-ARRAY['inicio','fin','embarque','cursor']<>'{}'
   OR (uno IS NOT NULL AND (ini IS NOT NULL OR fin IS NOT NULL)) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF uno IS NULL THEN PERFORM mcp_privado.rango(p); END IF;
 SELECT CASE WHEN valor#>>'{}' ~ '^[0-9]{1,3}([.][0-9]+)?$' THEN (valor#>>'{}')::numeric END INTO minimo
 FROM public.configuracion WHERE organization_id=a.org AND categoria='comercial' AND clave='margen_minimo_utilidad_pct';
 IF minimo IS NULL OR minimo NOT BETWEEN 0 AND 100 THEN minimo:=8; END IF;
 WITH resultados AS MATERIALIZED (
   SELECT e.id,e.fecha_creacion,mcp_privado.rentabilidad(e,minimo) dato FROM public.embarques e
   WHERE e.organization_id=a.org AND e.deleted_at IS NULL
     AND CASE WHEN uno IS NOT NULL THEN e.id=uno ELSE (
       e.estado NOT IN ('Cancelado','Cotización','Borrador') AND
       e.fecha_creacion>= (ini::timestamp AT TIME ZONE 'America/Mexico_City') AND
       e.fecha_creacion< ((fin+1)::timestamp AT TIME ZONE 'America/Mexico_City')) END
 )
 SELECT jsonb_agg(dato ORDER BY fecha_creacion DESC,id),
   jsonb_build_object('completos',count(*) FILTER(WHERE dato->>'completa'='true'),
     'incompletos',count(*) FILTER(WHERE dato->>'completa'='false'))
 INTO filas,resumen FROM resultados;
 IF uno IS NOT NULL AND filas IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.pagina(a,'lc_margen_embarque',p,filas,resumen,25);
END $$;

-- La cartera personal de cotizaciones usa created_by. El KAM no sustituye al responsable.
-- En Pricing la nueva versión sólo se cierra con una cotización viva posterior o simultánea.
CREATE FUNCTION mcp_privado.comercial(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 rol text:=a.perfil->>'rol'; vista text:=p->>'vista'; actor uuid:=(p->>'responsable')::uuid;
 solicitud uuid:=(p->>'solicitud')::uuid; filas jsonb;
 dias int:=coalesce((p->>'diasMinimos')::int,CASE WHEN vista='pricing' THEN 0 ELSE 5 END);
 corte timestamptz:=((mcp_privado.ahora() AT TIME ZONE 'America/Mexico_City')-dias*interval '1 day') AT TIME ZONE 'America/Mexico_City';
BEGIN
 IF p-ARRAY['vista','diasMinimos','segmento','mios','responsable','solicitud','cursor']<>'{}'
    OR coalesce(vista,'') NOT IN ('sin_respuesta','pricing') OR dias NOT BETWEEN 0 AND 3650
    OR p->>'segmento' NOT IN ('clientes','prospectos') OR (vista='pricing' AND p?'segmento')
    OR (vista='sin_respuesta' AND solicitud IS NOT NULL) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF rol='ejecutivo_pricing' AND vista<>'pricing' THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF rol IN ('vendedor','ejecutivo_pricing') OR p->>'mios'='true' THEN
   IF actor IS NOT NULL AND actor<>a.persona THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   actor:=a.persona;
 END IF;
 IF vista='sin_respuesta' THEN
   SELECT jsonb_agg(jsonb_build_object(
       'id',c.id,'folio',c.folio,'estado','enviada','oportunidad',o.id,
       'responsable',c.created_by,'kam',c.vendedor_id,'segmento',CASE WHEN c.es_prospecto THEN 'prospectos' ELSE 'clientes' END,
       'origen',CASE WHEN c.fecha_envio IS NULL THEN 'creacion' ELSE 'envio' END,
       'desde',coalesce(c.fecha_envio,c.created_at),'dias',mcp_privado.hoy()-
          (coalesce(c.fecha_envio,c.created_at) AT TIME ZONE 'America/Mexico_City')::date)
       ORDER BY c.fecha_envio NULLS LAST,c.created_at,c.id)
   INTO filas FROM public.cotizaciones c
   LEFT JOIN public.crm_oportunidades o ON o.id=c.oportunidad_id AND o.organization_id=a.org AND o.deleted_at IS NULL
   WHERE c.organization_id=a.org AND c.deleted_at IS NULL AND c.estado='Enviada'
     AND (c.oportunidad_id IS NULL OR (o.id IS NOT NULL AND (rol<>'vendedor' OR o.vendedor_id=a.persona)))
     AND (actor IS NULL OR actor=c.created_by) AND coalesce(c.fecha_envio,c.created_at)<=corte
     AND (NOT p?'segmento' OR c.es_prospecto=(p->>'segmento'='prospectos'));
 ELSE
   WITH solicitudes AS MATERIALIZED (
     SELECT s.id,s.folio,s.oportunidad_id,s.solicitante_id,s.asignada_a,s.version,s.recotizada_at,
       coalesce(s.respondida_at,s.recotizada_at,s.created_at) desde
     FROM public.crm_solicitudes_pricing s
     JOIN public.crm_oportunidades o ON o.id=s.oportunidad_id AND o.organization_id=a.org AND o.deleted_at IS NULL
     WHERE s.organization_id=a.org AND s.deleted_at IS NULL AND s.estado='respondida'
       AND (solicitud IS NULL OR s.id=solicitud)
       AND (rol<>'vendedor' OR (o.vendedor_id=a.persona AND s.solicitante_id=a.persona))
       AND (actor IS NULL OR actor=CASE WHEN rol='ejecutivo_pricing' THEN s.asignada_a ELSE s.solicitante_id END)
   ), vigente AS (
     SELECT DISTINCT ON (s.id) s.id,c.id cotizacion
     FROM solicitudes s JOIN public.cotizaciones c ON c.pricing_solicitud_id=s.id
     WHERE c.organization_id=a.org AND c.deleted_at IS NULL AND c.estado<>'Archivada'
       AND (s.recotizada_at IS NULL OR c.created_at>=s.recotizada_at)
     ORDER BY s.id,c.created_at DESC,c.id
   )
   SELECT jsonb_agg(jsonb_build_object(
       'id',s.id,'folio',s.folio,'estado',CASE WHEN v.id IS NULL THEN 'por_cotizar' ELSE 'cotizada' END,
       'oportunidad',s.oportunidad_id,'responsable',s.solicitante_id,'asignada',s.asignada_a,
       'version',s.version,'cotizacion',CASE WHEN rol<>'ejecutivo_pricing' THEN v.cotizacion END,
       'desde',s.desde,'dias',mcp_privado.hoy()-(s.desde AT TIME ZONE 'America/Mexico_City')::date)
       ORDER BY s.desde,s.id) INTO filas FROM solicitudes s LEFT JOIN vigente v ON s.id=v.id
   WHERE s.desde<=corte AND (v.id IS NULL OR solicitud IS NOT NULL);
   IF solicitud IS NOT NULL AND filas IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN mcp_privado.pagina(a,'lc_seguimiento_comercial',p,filas,jsonb_build_object('vista',vista,'diasMinimos',dias),10);
END $$;
CREATE OR REPLACE FUNCTION mcp_privado.catalogo() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY['lc_cuentas','lc_excepciones_mes',
   'lc_pendientes_facturacion',
   'lc_mis_solicitudes',
   'lc_cartera',
   'lc_simular_remesa',
   'lc_cotejo_contable',
   'lc_alertas_embarques',
   'lc_margen_embarque',
   'lc_seguimiento_comercial']::text[]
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
 IF n='lc_alertas_embarques' THEN RETURN mcp_privado.alertas(a,p); END IF;
 IF n='lc_margen_embarque' THEN RETURN mcp_privado.margen(a,p); END IF;
 IF n='lc_seguimiento_comercial' THEN RETURN mcp_privado.comercial(a,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;
