-- Lecturas por expediente sobre el alcance que valida mcp_privado.leer.
CREATE FUNCTION mcp_privado.finanzas_embarque(a public.mcp_accesos,p jsonb)
RETURNS public.embarques LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e public.embarques;
BEGIN
 IF num_nonnulls(p->>'embarque',p->>'expediente')<>1 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO STRICT e FROM public.embarques x
 WHERE x.organization_id=a.org AND x.deleted_at IS NULL AND
   CASE WHEN p?'embarque' THEN x.id=(p->>'embarque')::uuid ELSE x.expediente=p->>'expediente' END;
 RETURN e;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
END $$;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.conciliar_embarque(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e public.embarques; ini date; fin date; ventas uuid[]; compras uuid[]; filas jsonb;
 ref text:=upper(p->>'referencia');
BEGIN
 IF p-ARRAY['embarque','expediente','referencia','inicio','fin','cursor']<>'{}'
 OR num_nonnulls(p->>'inicio',p->>'fin')=1 OR ref !~ '^[A-Z0-9-]{6,64}$' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 e:=mcp_privado.finanzas_embarque(a,p);
 ini:=coalesce((p->>'inicio')::date,least(e.fecha_creacion::date,mcp_privado.hoy())-15);
 fin:=coalesce((p->>'fin')::date,least(ini+365,mcp_privado.hoy()));
 IF fin>mcp_privado.hoy() OR fin-ini NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 ventas:=public._h14_facturas_baja_embarque(e.id,a.org,public._h14_proformas_baja_embarque(e.id,a.org));
 compras:=public._h14_cxp_baja_embarque(e.id,a.org);
 WITH documentos AS MATERIALIZED (
   SELECT f.id,f.numero AS folio,f.estado::text,f.moneda::text,f.total,f.fecha_emision AS fecha,
     public._saldo_factura_calc(f.id) AS saldo,'venta' AS lado FROM public.facturas f
   WHERE f.organization_id=a.org AND f.id=ANY(ventas) AND f.deleted_at IS NULL
   UNION ALL
   SELECT f.id,coalesce(nullif(f.folio_proveedor,''),f.folio_interno),f.estado::text,
     f.moneda::text,f.total,f.fecha_emision,s.saldo,'compra'
   FROM public.proveedor_facturas f LEFT JOIN public.v_proveedor_facturas_saldo s
     ON s.organization_id=a.org AND s.proveedor_factura_id=f.id
   WHERE f.organization_id=a.org AND f.id=ANY(compras) AND f.deleted_at IS NULL
 ), pagos AS MATERIALIZED (
   SELECT q.id,q.factura_id AS documento,q.fecha_pago AS fecha,q.monto AS importe,q.moneda::text,q.lote_id AS lote,
     q.cuenta_bancaria_id AS cuenta,'venta' AS lado,'cobro' AS clase FROM public.pagos_factura q
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND (q.factura_id=ANY(ventas) OR q.embarque_id=e.id)
   UNION ALL
   SELECT q.id,q.proveedor_factura_id,q.fecha_pago,q.monto,q.moneda::text,q.lote_id,q.cuenta_bancaria_id,'compra',
     CASE WHEN q.es_anticipo_aplicado THEN 'aplicacion_anticipo' WHEN q.es_ajuste THEN 'ajuste' ELSE 'pago' END
   FROM public.pagos_proveedor q WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND q.proveedor_factura_id=ANY(compras)
 ), movimientos AS MATERIALIZED (
   SELECT m.id,array_agg(DISTINCT p.id ORDER BY p.id) AS pagos,m.cuenta_bancaria_id AS cuenta,
     m.fecha,m.abono-m.cargo AS importe,c.moneda::text AS moneda,m.estado_conciliacion::text AS estado,
     coalesce(m.pago_factura_lote_id,m.pago_proveedor_lote_id) AS lote
   FROM pagos p JOIN public.bbva_movimientos m ON m.organization_id=a.org AND m.deleted_at IS NULL AND
     ((p.clase='cobro' AND (m.pago_factura_id=p.id OR m.pago_factura_lote_id=p.lote))
      OR (p.clase='pago' AND (m.pago_proveedor_id=p.id OR m.pago_proveedor_lote_id=p.lote)))
   JOIN public.cuentas_bancarias c ON c.organization_id=a.org AND c.id=m.cuenta_bancaria_id
   GROUP BY m.id,m.cuenta_bancaria_id,m.fecha,m.abono,m.cargo,c.moneda,m.estado_conciliacion,
     m.pago_factura_lote_id,m.pago_proveedor_lote_id
 ), aplicaciones AS MATERIALIZED (
   SELECT t.id,t.evidencia_id AS linea,t.movimiento_id AS movimiento,t.importe,m.cuenta,m.moneda,sign(m.importe) signo
   FROM movimientos m JOIN public.banco_aplicaciones t ON t.movimiento_id=m.id AND t.reverso IS NULL AND t.importe>0
   WHERE NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=t.id)
 ), referencias AS MATERIALIZED (
   SELECT DISTINCT upper(v) AS valor FROM unnest(ARRAY[ref,e.bl_master,e.bl_house,e.contenedor]||
      ARRAY(SELECT folio FROM documentos WHERE lado='compra')) v WHERE upper(v) ~ '^[A-Z0-9-]{6,64}$'
 ), candidatos AS MATERIALIZED (
   SELECT b.id,coincidencia.referencia FROM public.banco_evidencias b
   JOIN LATERAL (
     SELECT r.valor AS referencia FROM referencias r
     WHERE upper(b.referencia)=r.valor OR r.valor=ANY(regexp_split_to_array(upper(b.concepto),'[^A-Z0-9-]+'))
     ORDER BY r.valor LIMIT 1
   ) coincidencia ON true WHERE b.organization_id=a.org AND b.fecha BETWEEN ini AND fin
 ), fuentes AS MATERIALIZED (
   SELECT DISTINCT ON (b.id) b.id,b.cuenta_id AS cuenta,b.fecha,b.importe,b.moneda,d.id AS estado_id,d.version,c.referencia
   FROM public.banco_evidencias b JOIN public.banco_estados d ON d.organization_id=a.org AND d.cuenta_id=b.cuenta_id
     AND d.moneda=b.moneda AND d.digest=b.origen AND d.motivo_retiro IS NULL
   JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
   JOIN public.cuentas_bancarias k ON k.organization_id=a.org AND k.id=b.cuenta_id AND k.moneda::text=b.moneda
     AND k.activa AND k.deleted_at IS NULL
   LEFT JOIN candidatos c ON c.id=b.id WHERE b.organization_id=a.org AND
   (c.id IS NOT NULL OR EXISTS(SELECT FROM aplicaciones t WHERE t.linea=b.id AND t.cuenta=b.cuenta_id
      AND t.moneda=b.moneda AND t.signo=sign(b.importe)))
   AND EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') z(id uuid,date date,amount numeric)
      WHERE z.id=b.id AND z.date=b.fecha AND z.amount=b.importe)
   ORDER BY b.id,d.id
 ), relacionadas AS MATERIALIZED (
   SELECT t.*,f.estado_id,f.version,f.fecha,f.importe AS extracto FROM aplicaciones t
   JOIN fuentes f ON f.id=t.linea AND f.cuenta=t.cuenta AND f.moneda=t.moneda AND sign(f.importe)=t.signo
 ), filas_auditadas AS (
   SELECT 1 AS orden,fecha,id::text AS clave,jsonb_build_object('tipo','documento','importe',total::text,'saldo',saldo::text)
     ||(to_jsonb(d)-ARRAY['total','saldo']) AS dato FROM documentos d
   UNION ALL
   SELECT 2,fecha,id::text,to_jsonb(q)||jsonb_build_object('tipo','liquidacion','importe',importe::text) FROM pagos q
   UNION ALL
   SELECT 3,q.fecha_pago,q.id::text,jsonb_build_object('tipo','partida_lote','id',q.id,'lote',q.lote_id,
     'documento',q.factura_id,'folio',f.numero,'lado','venta','fecha',q.fecha_pago,'importe',q.monto::text,'moneda',q.moneda)
   FROM public.pagos_factura q JOIN public.facturas f ON f.organization_id=a.org AND f.id=q.factura_id
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND EXISTS(SELECT FROM pagos p WHERE p.lado='venta' AND p.lote=q.lote_id)
   UNION ALL
   SELECT 3,q.fecha_pago,q.id::text,jsonb_build_object('tipo','partida_lote','id',q.id,'lote',q.lote_id,
     'documento',q.proveedor_factura_id,'folio',f.folio_proveedor,'lado','compra','fecha',q.fecha_pago,'importe',q.monto::text,
     'moneda',q.moneda,'clase',CASE WHEN q.es_anticipo_aplicado THEN 'aplicacion_anticipo' WHEN q.es_ajuste THEN 'ajuste' ELSE 'pago' END)
   FROM public.pagos_proveedor q JOIN public.proveedor_facturas f ON f.organization_id=a.org AND f.id=q.proveedor_factura_id
   WHERE q.organization_id=a.org AND q.deleted_at IS NULL AND EXISTS(SELECT FROM pagos p WHERE p.lado='compra' AND p.lote=q.lote_id)
   UNION ALL
   SELECT 4,fecha,id::text,to_jsonb(m)||jsonb_build_object('tipo','movimiento','fuente','apunte_erp','importe',importe::text)
   FROM movimientos m
   UNION ALL
   SELECT 5,fecha,id::text,(to_jsonb(t)-ARRAY['estado_id','extracto','signo'])||
     jsonb_build_object('tipo','aplicacion','statementId',estado_id,'importe',importe::text,'importeExtracto',extracto::text)
   FROM relacionadas t
   UNION ALL
   SELECT 6,fecha,id::text,(to_jsonb(f)-'estado_id')||jsonb_build_object('tipo','candidato','fuente','referencia_extracto',
      'importe',importe::text,'statementId',estado_id) FROM fuentes f WHERE f.referencia IS NOT NULL
     AND NOT EXISTS(SELECT FROM relacionadas t WHERE t.linea=f.id)
 )
 SELECT coalesce(jsonb_agg(dato ORDER BY orden,fecha,clave),'[]') INTO filas FROM filas_auditadas;
 RETURN mcp_privado.pagina(a,'lc_conciliar_embarque',p,filas,
   jsonb_build_object('id',e.id,'expediente',e.expediente,'inicioBusqueda',ini,'finBusqueda',fin),25);
END $$;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.auditar_fiscal_embarque(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e public.embarques; f public.facturas; l public.lp_connections; ventas uuid[]; cliente_rfc text; pagos jsonb;
BEGIN
 IF p-ARRAY['embarque','expediente','factura','ejercicioRep']<>'{}'
   OR (p->>'ejercicioRep')::int NOT BETWEEN 2000 AND 2200 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 e:=mcp_privado.finanzas_embarque(a,p);
 ventas:=public._h14_facturas_baja_embarque(e.id,a.org,public._h14_proformas_baja_embarque(e.id,a.org));
 SELECT * INTO f FROM public.facturas x WHERE x.organization_id=a.org AND x.id=(p->>'factura')::uuid
   AND x.id=ANY(ventas) AND x.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT upper(btrim(rfc)) INTO cliente_rfc FROM public.clientes c WHERE c.id=f.cliente_id AND c.organization_id=a.org AND c.deleted_at IS NULL;
 SELECT * INTO l FROM public.lp_connections WHERE org=a.org;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'fecha',q.fecha_pago,'importe',q.monto::text,'moneda',q.moneda,
   'estadoRep',q.estado_rep,'uuidRep',q.uuid_rep) ORDER BY q.fecha_pago,q.id),'[]') INTO pagos
 FROM public.pagos_factura q WHERE q.organization_id=a.org AND q.factura_id=f.id AND q.deleted_at IS NULL;
 RETURN jsonb_build_object('embarque',e.id,'expediente',e.expediente,'factura',f.id,'folio',f.numero,'uuid',f.uuid_fiscal,
   'metodo',f.metodo_pago,'fecha',f.fecha_emision,'moneda',f.moneda,'importe',f.total::text,'estado',f.estado,'pagos',pagos,
   'ejercicioRep',coalesce((p->>'ejercicioRep')::int,extract(year FROM f.fecha_emision)::int),
   'interno',jsonb_build_object('acceso',a.id,'org',a.org,'company',l.company,'cutoff',l.cutoff,'revision',l.revision,
     'clienteRfc',cliente_rfc,'emisorRfc',l.rfc,'habilitado',coalesce(l.state IN ('active','paused')
       AND NOT l.suspended AND NOT l.remote_suspended AND l.conciliacion_2027,false)));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mcp_privado.finanzas_embarque(public.mcp_accesos,jsonb),
 mcp_privado.conciliar_embarque(public.mcp_accesos,jsonb),
 mcp_privado.auditar_fiscal_embarque(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
