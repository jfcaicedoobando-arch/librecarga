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

CREATE OR REPLACE FUNCTION mcp_privado.catalogo() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY['lc_cuentas','lc_excepciones_mes',
   'lc_pendientes_facturacion',
   'lc_mis_solicitudes',
   'lc_cartera']::text[]
$$;

CREATE OR REPLACE FUNCTION mcp_privado.dominio(a public.mcp_accesos,n text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF n='lc_cuentas' AND p='{}'::jsonb THEN RETURN public._mcp_consulta(a.org,p); END IF;
 IF n='lc_excepciones_mes' THEN RETURN mcp_privado.excepciones(a,p); END IF;
 IF n='lc_pendientes_facturacion' THEN RETURN mcp_privado.facturacion(a,p); END IF;
 IF n='lc_mis_solicitudes' THEN RETURN mcp_privado.solicitudes(a,p); END IF;
 IF n='lc_cartera' THEN RETURN mcp_privado.cartera(a,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;
