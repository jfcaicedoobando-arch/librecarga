-- Fuentes financieras. Las funciones auxiliares son de uso interno.
CREATE FUNCTION public.lp_day(t timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT (t AT TIME ZONE 'America/Mexico_City')::date;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_rate(currency text, documented numeric, fiscal_day date) RETURNS numeric
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN currency='MXN' THEN 1 WHEN currency IN ('USD','EUR') THEN
    coalesce(CASE WHEN documented>1 THEN documented END,public.tc_dof_moneda(fiscal_day,currency)) END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_bank_at(p_org uuid, bank uuid, as_of date) RETURNS numeric
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN a.fecha_saldo_inicial<=as_of THEN a.saldo_inicial+COALESCE((
    SELECT sum(m.abono-m.cargo) FROM public.bbva_movimientos m
    WHERE m.organization_id=p_org AND m.cuenta_bancaria_id=a.id AND m.fecha BETWEEN a.fecha_saldo_inicial AND as_of
      AND (m.deleted_at IS NULL OR public.lp_day(m.deleted_at)>as_of)
  ),0) END
  FROM public.cuentas_bancarias a WHERE a.id=bank AND a.organization_id=p_org;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_open_at(p_org uuid, k text, doc uuid, as_of date) RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE t numeric; payments numeric; credits numeric; incomplete boolean; cur text; fx numeric;
BEGIN
  IF k='sale' THEN
    IF as_of<public.fecha_negocio_mx() AND EXISTS(SELECT FROM public.facturas f WHERE f.id=doc AND f.organization_id=p_org
      AND f.fecha_emision<=as_of AND f.uuid_fiscal IS NOT NULL AND f.estado IN ('Cancelada','Sustituida')
      AND f.cancelado_en IS NULL AND f.deleted_at IS NULL) THEN RETURN NULL; END IF;
    SELECT f.total,f.moneda::text,f.tipo_cambio INTO t,cur,fx FROM public.facturas f
    WHERE f.organization_id=p_org AND f.id=doc AND f.fecha_emision<=as_of
      AND f.estado NOT IN ('Borrador','Por timbrar')
      AND (f.deleted_at IS NULL OR public.lp_day(f.deleted_at)>as_of)
      AND (f.estado NOT IN ('Cancelada','Sustituida') OR public.lp_day(coalesce(f.cancelado_en,f.deleted_at))>as_of);
    IF NOT FOUND THEN RETURN 0; END IF;
    SELECT coalesce(sum(p.monto_aplicado_factura),0) INTO payments FROM public.pagos_factura p
    WHERE p.organization_id=p_org AND p.factura_id=doc AND p.fecha_pago<=as_of
      AND (p.deleted_at IS NULL OR public.lp_day(p.deleted_at)>as_of)
      AND (NOT public.pago_rep_anulado(p.estado_rep) OR public.lp_day(p.rep_cancelado_en)>as_of);
    SELECT coalesce(sum(v),0),coalesce(bool_or(v IS NULL),false) INTO credits,incomplete FROM (
      SELECT n.monto*public._nc_factor_moneda_factura(n.moneda::text,n.tipo_cambio,cur,fx) AS v
      FROM public.factura_notas_credito n WHERE n.organization_id=p_org AND n.factura_id=doc AND n.fecha_emision<=as_of
        AND (n.deleted_at IS NULL OR public.lp_day(n.deleted_at)>as_of)
        AND (n.estado IN ('Timbrada','Aplicada') OR (n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND public.lp_day(n.cancelado_en)>as_of))
    ) nc;
  ELSIF k='purchase' THEN
    IF as_of<public.fecha_negocio_mx() AND EXISTS(SELECT FROM public.proveedor_facturas f WHERE f.id=doc AND f.organization_id=p_org
      AND f.fecha_emision<=as_of AND f.estado='Cancelada' AND f.fecha_cancelacion IS NULL AND f.deleted_at IS NULL) THEN RETURN NULL; END IF;
    SELECT f.total,f.moneda::text,f.tipo_cambio_usd INTO t,cur,fx FROM public.proveedor_facturas f
    WHERE f.organization_id=p_org AND f.id=doc AND f.fecha_emision<=as_of AND f.estado<>'Borrador'
      AND f.estado_aprobacion='aprobada' AND (f.deleted_at IS NULL OR public.lp_day(f.deleted_at)>as_of)
      AND (f.estado<>'Cancelada' OR public.lp_day(coalesce(f.fecha_cancelacion,f.deleted_at))>as_of);
    IF NOT FOUND THEN RETURN 0; END IF;
    SELECT coalesce(sum(p.monto_en_moneda_factura),0),coalesce(bool_or(p.monto_en_moneda_factura IS NULL),false)
      INTO payments,incomplete FROM public.pagos_proveedor p
    WHERE p.organization_id=p_org AND p.proveedor_factura_id=doc AND p.fecha_pago<=as_of
      AND (p.deleted_at IS NULL OR public.lp_day(p.deleted_at)>as_of);
    IF incomplete THEN RETURN NULL; END IF;
    IF as_of<public.fecha_negocio_mx() AND EXISTS(SELECT FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org
      AND n.proveedor_factura_id=doc AND n.fecha<=as_of AND n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND n.deleted_at IS NULL)
      THEN RETURN NULL; END IF;
    SELECT coalesce(sum(v),0),coalesce(bool_or(v IS NULL),false) INTO credits,incomplete FROM (
      SELECT public.monto_pago_en_moneda_factura(n.monto,n.moneda::text,n.tipo_cambio,cur) AS v
      FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org AND n.proveedor_factura_id=doc
        AND n.fecha<=as_of AND (n.estado='Aplicada' OR (n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND public.lp_day(n.deleted_at)>as_of)) AND (n.deleted_at IS NULL OR public.lp_day(n.deleted_at)>as_of)
    ) nc;
  ELSE RAISE EXCEPTION 'Clase de documento no admitida' USING ERRCODE='22023';
  END IF;
  RETURN CASE WHEN NOT incomplete THEN greatest(0,t-payments-credits) END;
END;
$$;

--> statement-breakpoint
-- Los tres códigos del catálogo que designan pagos por cuenta del cliente.
CREATE FUNCTION public.lp_customs_category(label text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT substring(label FROM '^(CUS-(?:DTA|IGI|IVA))(?: ·|$)');
$$;
--> statement-breakpoint
CREATE VIEW public.lp_financial_sources WITH (security_invoker=true) AS
SELECT t.organization_id,'sale'::text AS kind,t.id,''::text AS variant,
       t.fecha_emision AS day,(t.moneda)::text AS currency,(t.total)::numeric AS amount,
       (t.tipo_cambio)::numeric AS doc_rate,coalesce(t.numero,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado IN ('Cancelada','Sustituida') THEN 'cancelled' WHEN t.ambiente='sandbox' OR t.estado IN ('Borrador','Por timbrar') THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('uuid',t.uuid_fiscal,'thirdParty',t.cliente_id,'rfc',t.rfc_cliente,'method',t.metodo_pago,'_xml',t.factura_xml_backup_path,'_base',t.subtotal,'_end',public.lp_day(coalesce(t.cancelado_en,t.deleted_at)),'_shipment',t.embarque_id,'_sandbox',t.ambiente='sandbox','replacesUuid',(select o.uuid_fiscal from public.facturas o where o.organization_id=t.organization_id and o.id=t.sustituye_a))) AS details
FROM public.facturas t 
UNION ALL
SELECT t.organization_id,'purchase'::text AS kind,t.id,''::text AS variant,
       t.fecha_emision AS day,(t.moneda)::text AS currency,(t.total)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.folio_proveedor,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado='Cancelada' THEN 'cancelled' WHEN t.estado='Borrador' OR t.estado_aprobacion<>'aprobada' THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('uuid',t.uuid_fiscal,'thirdParty',t.proveedor_id,'rfc',t.rfc_proveedor,'foreign',coalesce(v.origen_proveedor::text='Extranjero',false),'category',t.categoria_presupuesto_id,'_xml',t.archivo_xml_url,'_base',t.subtotal,'_end',public.lp_day(coalesce(t.fecha_cancelacion,t.deleted_at)),'_shipment',t.embarque_id)) AS details
FROM public.proveedor_facturas t LEFT JOIN public.proveedores v ON v.id=t.proveedor_id AND v.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'sale_credit'::text AS kind,t.id,''::text AS variant,
       t.fecha_emision AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio)::numeric AS doc_rate,coalesce(t.folio,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado='Cancelada' THEN 'cancelled' WHEN t.ambiente='sandbox' OR t.estado NOT IN ('Timbrada','Aplicada') THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('uuid',t.uuid_fiscal,'relatedUuid',f.uuid_fiscal,'thirdParty',f.cliente_id,'rfc',f.rfc_cliente,'_xml',t.xml_backup_path,'_parent',f.id,'_shipment',f.embarque_id,'_end',public.lp_day(coalesce(t.cancelado_en,t.deleted_at)),'_sandbox',t.ambiente='sandbox','_base', (select sum(round(coalesce((i->>'cantidad')::numeric,1)*(i->>'precio_unitario')::numeric,2)) from jsonb_array_elements(case when jsonb_typeof(t.conceptos)='array' then t.conceptos else '[]'::jsonb end) i))) AS details
FROM public.factura_notas_credito t JOIN public.facturas f ON f.id=t.factura_id AND f.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'purchase_credit'::text AS kind,t.id,''::text AS variant,
       t.fecha AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio_mxn)::numeric AS doc_rate,coalesce(t.folio_nc,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado='Cancelada' THEN 'cancelled' WHEN t.estado<>'Aplicada' THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('uuid',t.uuid_fiscal,'relatedUuid',f.uuid_fiscal,'thirdParty',f.proveedor_id,'foreign',v.origen_proveedor::text='Extranjero','rfc',f.rfc_proveedor,'_xml',t.archivo_xml_url,'_parent',f.id,'_shipment',f.embarque_id,'_end',public.lp_day(t.deleted_at),'_base',t.subtotal)) AS details
FROM public.proveedor_notas_credito t JOIN public.proveedor_facturas f ON f.id=t.proveedor_factura_id AND f.organization_id=t.organization_id LEFT JOIN public.proveedores v ON v.id=f.proveedor_id AND v.organization_id=f.organization_id
UNION ALL
SELECT t.organization_id,'receipt'::text AS kind,t.id,''::text AS variant,
       t.fecha_pago AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.lote_id IS NOT NULL OR f.ambiente='sandbox' THEN 'excluded' WHEN t.deleted_at IS NOT NULL OR public.pago_rep_anulado(t.estado_rep) THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('relatedUuid',f.uuid_fiscal,'thirdParty',f.cliente_id,'rfc',f.rfc_cliente,'bankId',t.cuenta_bancaria_id,'method',t.forma_pago,'fx',t.diferencia_cambiaria_mxn,'_shipment',coalesce(t.embarque_id,f.embarque_id))) AS details
FROM public.pagos_factura t JOIN public.facturas f ON f.id=t.factura_id AND f.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'rep'::text AS kind,t.id,''::text AS variant,
       coalesce(public.lp_day(t.timbrado_rep_en),t.fecha_pago) AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN f.metodo_pago<>'PPD' OR t.estado_rep='NoAplica' OR coalesce(t.ambiente,f.ambiente)='sandbox' THEN 'excluded' WHEN t.deleted_at IS NOT NULL OR public.pago_rep_anulado(t.estado_rep) THEN 'cancelled' WHEN t.estado_rep='Timbrado' THEN 'active' ELSE 'pending' END AS state,
       jsonb_strip_nulls(jsonb_build_object('uuid',coalesce(t.uuid_rep,t.rep_cancelado_uuid),'_xml',t.rep_xml_backup_path,'relatedUuid',f.uuid_fiscal,'thirdParty',f.cliente_id,'method',t.forma_pago,'_shipment',coalesce(t.embarque_id,f.embarque_id))) AS details
FROM public.pagos_factura t JOIN public.facturas f ON f.id=t.factura_id AND f.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'payment'::text AS kind,t.id,''::text AS variant,
       t.fecha_pago AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.es_ajuste OR t.es_anticipo_aplicado OR t.lote_id IS NOT NULL THEN 'excluded' WHEN t.deleted_at IS NOT NULL THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('relatedUuid',f.uuid_fiscal,'thirdParty',f.proveedor_id,'rfc',f.rfc_proveedor,'bankId',t.cuenta_bancaria_id,'method',t.metodo_pago,'fx',t.diferencia_cambiaria_mxn,'_shipment',f.embarque_id)) AS details
FROM public.pagos_proveedor t JOIN public.proveedor_facturas f ON f.id=t.proveedor_factura_id AND f.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'adjustment'::text AS kind,t.id,''::text AS variant,
       t.fecha_pago AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN NOT t.es_ajuste OR t.es_anticipo_aplicado OR t.lote_id IS NOT NULL THEN 'excluded' WHEN t.deleted_at IS NOT NULL THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('relatedUuid',f.uuid_fiscal,'thirdParty',f.proveedor_id,'rfc',f.rfc_proveedor,'bankId',t.cuenta_bancaria_id,'method',t.metodo_pago,'fx',t.diferencia_cambiaria_mxn,'_shipment',f.embarque_id)) AS details
FROM public.pagos_proveedor t JOIN public.proveedor_facturas f ON f.id=t.proveedor_factura_id AND f.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'rep'::text AS kind,t.id,'supplier'::text AS variant,
       t.fecha_pago AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.es_ajuste OR t.es_anticipo_aplicado OR v.origen_proveedor='Extranjero' OR f.uuid_fiscal IS NULL OR f.archivo_xml_url IS NULL OR f.estado_aprobacion<>'aprobada' OR f.estado IN ('Borrador','Cancelada') OR f.deleted_at IS NOT NULL THEN 'excluded' WHEN t.deleted_at IS NOT NULL THEN 'cancelled' ELSE 'pending' END AS state,
       jsonb_strip_nulls(jsonb_build_object('relatedUuid',f.uuid_fiscal,'thirdParty',f.proveedor_id,'rfc',f.rfc_proveedor,'_invoice_xml',f.archivo_xml_url,'_invoice_id',f.id)) AS details
FROM public.pagos_proveedor t JOIN public.proveedor_facturas f ON f.id=t.proveedor_factura_id AND f.organization_id=t.organization_id JOIN public.proveedores v ON v.id=f.proveedor_id AND v.organization_id=f.organization_id
UNION ALL
SELECT t.organization_id,'receipt'::text AS kind,t.id,'lot'::text AS variant,
       t.fecha_pago AS day,(t.moneda)::text AS currency,(t.monto_total)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NULL THEN 'active' ELSE 'cancelled' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.cliente_id,'bankId',t.cuenta_bancaria_id,'method',t.forma_pago)) AS details
FROM public.pagos_factura_lote t 
UNION ALL
SELECT t.organization_id,'payment'::text AS kind,t.id,'lot'::text AS variant,
       t.fecha_pago AS day,(t.moneda)::text AS currency,(t.monto_total)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NULL THEN 'active' ELSE 'cancelled' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.proveedor_id,'bankId',t.cuenta_bancaria_id,'method',t.metodo_pago)) AS details
FROM public.pagos_proveedor_lote t 
UNION ALL
SELECT t.organization_id,'advance'::text AS kind,t.id,''::text AS variant,
       t.fecha_anticipo AS day,(t.moneda)::text AS currency,(t.monto)::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado='cancelado' THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.proveedor_id,'bankId',t.cuenta_bancaria_id,'method',t.metodo_pago,'_shipment',t.embarque_id)) AS details
FROM public.anticipos_proveedor t 
UNION ALL
SELECT t.organization_id,'advance_refund'::text AS kind,t.id,''::text AS variant,
       coalesce(t.fecha_devolucion,public.lp_day(t.devuelto_at),t.fecha_anticipo) AS day,(t.moneda)::text AS currency,(coalesce(t.monto_devuelto,0))::numeric AS amount,
       (t.tipo_cambio_usd)::numeric AS doc_rate,coalesce(t.referencia_devolucion,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL THEN 'cancelled' WHEN t.estado<>'devuelto' OR NOT(t.monto_devuelto>0) THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.proveedor_id,'method',t.medio_devolucion,'_shipment',t.embarque_id,'bankId',(SELECT m.cuenta_bancaria_id FROM public.bbva_movimientos m WHERE m.organization_id=t.organization_id AND m.anticipo_proveedor_id=t.id AND m.abono>0 AND m.deleted_at IS NULL ORDER BY m.fecha DESC,m.id LIMIT 1))) AS details
FROM public.anticipos_proveedor t 
UNION ALL
SELECT t.organization_id,'advance_apply'::text AS kind,t.id,''::text AS variant,
       t.fecha_aplicacion AS day,(t.moneda_aplicada)::text AS currency,(t.monto_aplicado)::numeric AS amount,
       (p.tipo_cambio_usd)::numeric AS doc_rate,coalesce(p.referencia,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NULL THEN 'active' ELSE 'cancelled' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',f.proveedor_id,'relatedUuid',f.uuid_fiscal,'_shipment',f.embarque_id,'support',t.anticipo_id,'applications',jsonb_build_array(jsonb_build_object('id',f.id,'uuid',f.uuid_fiscal,'amount',p.monto,'applied',p.monto_en_moneda_factura,'currency',f.moneda,'rate',public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision))))) AS details
FROM public.anticipos_aplicaciones t JOIN public.proveedor_facturas f ON f.id=t.proveedor_factura_id AND f.organization_id=t.organization_id JOIN public.pagos_proveedor p ON p.id=t.pago_proveedor_id AND p.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'transfer'::text AS kind,t.id,''::text AS variant,
       t.fecha AS day,(t.moneda_origen)::text AS currency,(t.monto_origen)::numeric AS amount,
       (CASE WHEN t.moneda_destino='MXN' THEN t.monto_destino/nullif(t.monto_origen,0) END)::numeric AS doc_rate,coalesce(t.folio,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado='Cancelado' THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('bankId',t.cuenta_origen_id,'targetBankId',t.cuenta_destino_id,'targetAmount',t.monto_destino,'targetCurrency',t.moneda_destino,'fee',t.comision)) AS details
FROM public.traspasos_bancarios t 
UNION ALL
SELECT t.organization_id,'commission'::text AS kind,t.id,''::text AS variant,
       public.lp_day(t.created_at) AS day,('MXN')::text AS currency,(t.comision_mxn)::numeric AS amount,
       (1)::numeric AS doc_rate,coalesce(t.id::text,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado::text IN ('Cancelada','Por recuperar') THEN 'cancelled'  ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.vendedora_id,'category','vendedor','_shipment',t.embarque_id,'support',t.factura_id)) AS details
FROM public.comisiones_devengadas t 
UNION ALL
SELECT t.organization_id,'commission'::text AS kind,t.id,'broker'::text AS variant,
       public.lp_day(t.created_at) AS day,('MXN')::text AS currency,(t.comision_mxn)::numeric AS amount,
       (1)::numeric AS doc_rate,coalesce(t.id::text,t.id::text) AS reference,
       CASE WHEN t.estado::text IN ('Cancelada','Por recuperar') THEN 'cancelled'  ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.broker_id,'category','broker','_shipment',t.embarque_id,'support',t.factura_id)) AS details
FROM public.comisiones_broker t 
UNION ALL
SELECT t.organization_id,'commission_payment'::text AS kind,t.id,''::text AS variant,
       coalesce(t.fecha_pago,public.lp_day(t.created_at)) AS day,('MXN')::text AS currency,(t.total_mxn)::numeric AS amount,
       (1)::numeric AS doc_rate,coalesce(t.periodo,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado::text IN ('Cancelada','Por recuperar') THEN 'cancelled' WHEN t.estado::text NOT IN ('Pagada','Pagado') THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.vendedora_id,'method',t.metodo_pago,'category','vendedor')) AS details
FROM public.liquidaciones_comision t 
UNION ALL
SELECT t.organization_id,'commission_payment'::text AS kind,t.id,'broker'::text AS variant,
       coalesce(t.fecha_pago,public.lp_day(t.created_at)) AS day,('MXN')::text AS currency,(t.total_mxn)::numeric AS amount,
       (1)::numeric AS doc_rate,coalesce(t.periodo,t.id::text) AS reference,
       CASE WHEN false OR t.estado::text IN ('Cancelada','Por recuperar') THEN 'cancelled' WHEN t.estado::text NOT IN ('Pagada','Pagado') THEN 'excluded' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('thirdParty',t.broker_id,'category','broker')) AS details
FROM public.liquidaciones_broker t 
UNION ALL
SELECT t.organization_id,'insurance'::text AS kind,t.id,''::text AS variant,
       t.vigencia_desde AS day,(t.moneda)::text AS currency,(t.prima)::numeric AS amount,
       (null)::numeric AS doc_rate,coalesce(t.numero_poliza,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.proveedor_facturas f WHERE f.id=t.proveedor_factura_id AND f.organization_id=t.organization_id AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Borrador') AND f.estado_aprobacion='aprobada') THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('_shipment',t.embarque_id,'support',t.numero_poliza,'category','seguro')) AS details
FROM public.seguros_embarque t 
UNION ALL
SELECT t.organization_id,'accrual_income'::text AS kind,t.id,''::text AS variant,
       public.lp_day(t.created_at) AS day,(t.moneda)::text AS currency,(t.total)::numeric AS amount,
       (CASE WHEN t.moneda='USD' THEN e.tipo_cambio_usd WHEN t.moneda='EUR' THEN e.tipo_cambio_eur END)::numeric AS doc_rate,coalesce(t.descripcion,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR e.deleted_at IS NOT NULL OR e.estado='Cancelado' OR t.autorizacion_estado NOT IN ('no_aplica','autorizada') OR billed.covered THEN 'cancelled' WHEN e.estado IN ('Borrador','Cotización') OR t.total<=0 THEN 'excluded' WHEN t.estado_facturacion='facturado' AND t.proforma_id IS NULL THEN 'pending' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('_shipment',e.id,'support',t.id,'category',coalesce(public.lp_customs_category(t.descripcion),t.origen),'thirdParty',e.cliente_id)) AS details
FROM public.conceptos_venta t JOIN public.embarques e ON e.id=t.embarque_id AND e.organization_id=t.organization_id
CROSS JOIN LATERAL (SELECT EXISTS(
  SELECT FROM public.facturas f WHERE f.organization_id=t.organization_id AND f.moneda=t.moneda
    AND f.deleted_at IS NULL AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada') AND f.ambiente IS DISTINCT FROM 'sandbox'
    AND t.proforma_id IS NOT NULL AND (f.proforma_id=t.proforma_id OR EXISTS(
      SELECT FROM public.proformas pr WHERE pr.id=t.proforma_id AND pr.organization_id=t.organization_id
        AND f.id IN(pr.factura_id,pr.factura_secundaria_id)) OR EXISTS(
      SELECT FROM public.conceptos_factura cf WHERE cf.organization_id=t.organization_id AND cf.factura_id=f.id
        AND cf.proforma_id_origen=t.proforma_id AND cf.deleted_at IS NULL))
  ) AS covered) billed
UNION ALL
SELECT t.organization_id,'accrual_cost'::text AS kind,t.id,''::text AS variant,
       public.lp_day(t.created_at) AS day,(t.moneda)::text AS currency,(greatest(0,t.monto-coalesce(c.covered,0)))::numeric AS amount,
       (CASE WHEN t.moneda='USD' THEN e.tipo_cambio_usd WHEN t.moneda='EUR' THEN e.tipo_cambio_eur END)::numeric AS doc_rate,coalesce(t.concepto,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR e.deleted_at IS NOT NULL OR e.estado='Cancelado' OR t.autorizacion_estado NOT IN ('no_aplica','autorizada') OR t.origen='ajuste_factura_proveedor' OR greatest(0,t.monto-coalesce(c.covered,0))<=0 THEN 'cancelled' WHEN e.estado IN ('Borrador','Cotización') THEN 'excluded' WHEN c.unknown THEN 'pending' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('_shipment',e.id,'support',t.id,'category',coalesce(public.lp_customs_category(t.concepto),t.origen),'thirdParty',t.proveedor_id)) AS details
FROM public.conceptos_costo t JOIN public.embarques e ON e.id=t.embarque_id AND e.organization_id=t.organization_id LEFT JOIN LATERAL (
  SELECT sum(x.applied) AS covered, bool_or(x.applied IS NULL) AS unknown FROM (
    SELECT pfc.monto*coalesce(nullif(pfc.cantidad,0),1)*CASE WHEN pf.moneda=t.moneda THEN 1
      ELSE public.lp_rate(pf.moneda::text,pf.tipo_cambio_usd,pf.fecha_emision) /
        nullif(public.lp_rate(t.moneda::text,CASE WHEN t.moneda='USD' THEN e.tipo_cambio_usd WHEN t.moneda='EUR' THEN e.tipo_cambio_eur END,pf.fecha_emision),0) END AS applied
    FROM public.proveedor_facturas_conceptos pfc JOIN public.proveedor_facturas pf ON pf.id=pfc.proveedor_factura_id AND pf.organization_id=pfc.organization_id
    WHERE pfc.organization_id=t.organization_id AND pfc.concepto_costo_id=t.id AND pf.deleted_at IS NULL
      AND pf.estado NOT IN ('Cancelada','Borrador') AND pf.estado_aprobacion='aprobada' AND pfc.monto>0
  ) x) c ON true
UNION ALL
SELECT t.organization_id,'receipt'::text AS kind,t.id,'bank'::text AS variant,
       t.fecha AS day,(a.moneda)::text AS currency,(t.abono)::numeric AS amount,
       (null)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado_conciliacion='Ignorado' OR (t.pago_factura_id IS NOT NULL AND (t.origen<>'estado_cuenta' OR EXISTS(SELECT FROM public.pagos_factura p WHERE p.id=t.pago_factura_id AND p.organization_id=t.organization_id AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)))) OR t.pago_proveedor_id IS NOT NULL OR t.pago_factura_lote_id IS NOT NULL OR t.pago_proveedor_lote_id IS NOT NULL OR t.traspaso_id IS NOT NULL OR t.anticipo_proveedor_id IS NOT NULL OR t.abono<=0 THEN 'excluded' ELSE 'pending' END AS state,
       jsonb_strip_nulls(jsonb_build_object('bankId',t.cuenta_bancaria_id,'category','banco_sin_aplicacion','support',t.id)) AS details
FROM public.bbva_movimientos t JOIN public.cuentas_bancarias a ON a.id=t.cuenta_bancaria_id AND a.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'receipt'::text AS kind,t.id,'opening'::text AS variant,
       t.fecha_saldo_inicial AS day,(t.moneda)::text AS currency,(abs(t.saldo_inicial))::numeric AS amount,
       (null)::numeric AS doc_rate,coalesce(t.alias,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('bankId',t.id,'category','apertura_bancaria')) AS details
FROM public.cuentas_bancarias t 
UNION ALL
SELECT t.organization_id,'payment'::text AS kind,t.id,'bank'::text AS variant,
       t.fecha AS day,(a.moneda)::text AS currency,(t.cargo)::numeric AS amount,
       (null)::numeric AS doc_rate,coalesce(t.referencia,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL OR t.estado_conciliacion='Ignorado' OR (t.pago_factura_id IS NOT NULL AND (t.origen<>'estado_cuenta' OR EXISTS(SELECT FROM public.pagos_factura p WHERE p.id=t.pago_factura_id AND p.organization_id=t.organization_id AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)))) OR t.pago_proveedor_id IS NOT NULL OR t.pago_factura_lote_id IS NOT NULL OR t.pago_proveedor_lote_id IS NOT NULL OR t.traspaso_id IS NOT NULL OR t.anticipo_proveedor_id IS NOT NULL OR t.cargo<=0 THEN 'excluded' ELSE 'pending' END AS state,
       jsonb_strip_nulls(jsonb_build_object('bankId',t.cuenta_bancaria_id,'category','banco_sin_aplicacion','support',t.id)) AS details
FROM public.bbva_movimientos t JOIN public.cuentas_bancarias a ON a.id=t.cuenta_bancaria_id AND a.organization_id=t.organization_id
UNION ALL
SELECT t.organization_id,'payment'::text AS kind,t.id,'opening'::text AS variant,
       t.fecha_saldo_inicial AS day,(t.moneda)::text AS currency,(abs(t.saldo_inicial))::numeric AS amount,
       (null)::numeric AS doc_rate,coalesce(t.alias,t.id::text) AS reference,
       CASE WHEN t.deleted_at IS NOT NULL THEN 'cancelled' ELSE 'active' END AS state,
       jsonb_strip_nulls(jsonb_build_object('bankId',t.id,'category','apertura_bancaria')) AS details
FROM public.cuentas_bancarias t ;
--> statement-breakpoint
REVOKE ALL ON public.lp_financial_sources FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_document_split(p_org uuid,k text,doc uuid,face numeric) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH parent AS (
   SELECT f.id,f.embarque_id,f.subtotal FROM public.facturas f WHERE f.organization_id=p_org AND
     ((k='sale' AND f.id=doc) OR (k='sale_credit' AND EXISTS(SELECT 1 FROM public.factura_notas_credito n WHERE n.organization_id=p_org AND n.id=doc AND n.factura_id=f.id)))
   UNION ALL
   SELECT f.id,f.embarque_id,f.subtotal FROM public.proveedor_facturas f WHERE f.organization_id=p_org AND
     ((k='purchase' AND f.id=doc) OR (k='purchase_credit' AND EXISTS(SELECT 1 FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org AND n.id=doc AND n.proveedor_factura_id=f.id)))
 ), links AS (
   SELECT coalesce(cf.embarque_id,p.embarque_id) AS ship,cf.total AS w,public.lp_customs_category(cf.descripcion) AS category FROM parent p JOIN public.conceptos_factura cf
     ON cf.factura_id=p.id AND cf.organization_id=p_org WHERE k IN ('sale','sale_credit') AND cf.deleted_at IS NULL AND cf.total>0
   UNION ALL
   SELECT cc.embarque_id, pc.monto*coalesce(nullif(pc.cantidad,0),1),public.lp_customs_category(cc.concepto) FROM parent p JOIN public.proveedor_facturas_conceptos pc
     ON pc.proveedor_factura_id=p.id AND pc.organization_id=p_org JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id AND cc.organization_id=p_org
     WHERE k IN ('purchase','purchase_credit') AND cc.deleted_at IS NULL AND cc.origen<>'ajuste_factura_proveedor' AND pc.monto>0 AND coalesce(nullif(pc.cantidad,0),1)>0
 ), weights AS (
   SELECT ship,w,category FROM links
   UNION ALL
   SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM links) THEN coalesce(p.embarque_id,(
       SELECT (array_agg(fe.embarque_id ORDER BY fe.embarque_id))[1] FROM public.factura_embarques fe
       WHERE fe.organization_id=p_org AND fe.factura_id=p.id AND fe.activa AND k IN ('sale','sale_credit') HAVING count(*)=1))
       ELSE NULL END, greatest(0,p.subtotal-coalesce((SELECT sum(w) FROM links),0)),NULL::text
   FROM parent p
 ), proportions AS (
   SELECT ship,category,sum(w)/NULLIF(sum(sum(w)) OVER (),0) AS share FROM weights WHERE w>0 GROUP BY ship,category
 ), nc_lines AS (
   SELECT cf.embarque_id AS ship,public.lp_customs_category(cf.descripcion) AS category,(line->>'cantidad')::numeric*(line->>'precio_unitario')::numeric AS w
   FROM public.factura_notas_credito n CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(n.conceptos)='array' THEN n.conceptos ELSE '[]'::jsonb END) line
   LEFT JOIN public.conceptos_factura cf ON cf.organization_id=p_org AND cf.factura_id=n.factura_id AND cf.id::text=line->>'concepto_factura_id' AND cf.deleted_at IS NULL
   WHERE k='sale_credit' AND n.organization_id=p_org AND n.id=doc
 ), final_weights AS (
   SELECT p.ship,p.category,p.share AS w FROM proportions p WHERE NOT EXISTS(SELECT 1 FROM nc_lines WHERE w>0)
   UNION ALL SELECT l.ship,l.category,l.w FROM nc_lines l WHERE l.ship IS NOT NULL AND l.w>0
   UNION ALL SELECT p.ship,p.category,p.share*l.w FROM proportions p CROSS JOIN nc_lines l WHERE l.ship IS NULL AND l.w>0
 ), grp AS (
   SELECT ship,category,sum(w) AS w FROM final_weights WHERE w>0 GROUP BY ship,category
 ), running AS (
   SELECT ship,w,category,sum(w) OVER (ORDER BY ship NULLS LAST,category NULLS FIRST) AS upto,sum(w) OVER() AS total FROM grp
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('shipmentId',e.id,'reference',coalesce(e.expediente,e.id::text),
    'mode',e.modo,'category',r.category,'thirdParty',CASE WHEN r.category IS NOT NULL THEN true END,
    'amount',round(face*r.upto/r.total,2)-round(face*(r.upto-r.w)/r.total,2))) ORDER BY e.id,r.category NULLS FIRST),'[]'::jsonb)
 FROM running r JOIN public.embarques e ON e.id=r.ship AND e.organization_id=p_org;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_applications(p_org uuid,k text,source_id uuid,is_lot boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',d,'uuid',u,'amount',a,'applied',ap,'currency',c,'rate',fx) ORDER BY d,pid),'[]'::jsonb) FROM (
  SELECT p.id AS pid,f.id AS d,f.uuid_fiscal AS u,p.monto AS a,p.monto_aplicado_factura AS ap,f.moneda::text AS c,
         public.lp_rate(f.moneda::text,f.tipo_cambio,f.fecha_emision) AS fx
  FROM public.pagos_factura p JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k='receipt' AND (CASE WHEN is_lot THEN p.lote_id ELSE p.id END)=source_id
    AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
  UNION ALL
  SELECT p.id,f.id,f.uuid_fiscal,p.monto,p.monto_en_moneda_factura,f.moneda::text,public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision)
  FROM public.pagos_proveedor p JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k IN ('payment','adjustment') AND (CASE WHEN is_lot THEN p.lote_id ELSE p.id END)=source_id AND p.deleted_at IS NULL
 ) x;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  rowdata public.lp_financial_sources%ROWTYPE; data jsonb; ext jsonb; ship uuid; v_id uuid; v_variant text;
  fx numeric; open_balance numeric; alloc jsonb; issue text; tx_state text; doc boolean;
BEGIN
  IF p_org IS NULL OR p_cutoff IS NULL OR p_source IS NULL OR p_kind IS NULL THEN RAISE EXCEPTION 'Faltan origen y corte' USING ERRCODE='22023'; END IF;
  v_variant:=CASE WHEN position(':' IN p_source)>0 THEN split_part(p_source,':',1) ELSE '' END;
  v_id:=(CASE WHEN v_variant='' THEN p_source ELSE substr(p_source,length(v_variant)+2) END)::uuid;
  SELECT s.* INTO rowdata FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind=p_kind AND s.id=v_id AND s.variant=v_variant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('date',public.fecha_negocio_mx(),'currency','MXN','rate',1,'reference',p_source,'amount',0,'state','cancelled');
  END IF;
  IF rowdata.day IS NULL OR rowdata.amount IS NULL OR rowdata.currency NOT IN ('MXN','USD','EUR') OR rowdata.currency IS NULL THEN
    RETURN jsonb_build_object('date',coalesce(rowdata.day,p_cutoff),'currency','MXN','rate',NULL,'reference',rowdata.reference,
      'amount',0,'state','pending','issue','La fecha, el importe o la moneda del origen requiere revisión antes de contabilizar');
  END IF;
  ext:=rowdata.details;
  tx_state:=rowdata.state;
  doc:=p_kind IN ('sale','purchase','sale_credit','purchase_credit');
  IF v_variant='opening' THEN
    open_balance:=public.lp_bank_at(p_org,v_id,p_cutoff-1);
    IF open_balance IS NULL AND rowdata.day<=p_cutoff THEN issue:='Saldo inicial bancario sin corte verificable'; END IF;
    IF open_balance IS NULL AND issue IS NOT NULL AND p_kind='receipt' THEN tx_state:='pending';
    ELSIF open_balance IS NULL OR open_balance=0 OR ((p_kind='receipt')<>(open_balance>0)) THEN tx_state:='excluded'; END IF;
    rowdata.day:=p_cutoff-1; rowdata.amount:=abs(coalesce(open_balance,0)); open_balance:=rowdata.amount;
  ELSIF rowdata.day<p_cutoff THEN
    IF p_kind IN ('sale','purchase') AND tx_state<>'excluded' THEN
      open_balance:=public.lp_open_at(p_org,p_kind,v_id,p_cutoff-1);
      IF open_balance IS NULL THEN issue:='No se pudo verificar el saldo histórico en moneda documental';
      ELSIF open_balance=0 THEN tx_state:='excluded'; END IF;
    ELSIF p_kind='advance' AND tx_state='active' THEN
      SELECT greatest(0,a.monto-coalesce((SELECT SUM(ap.monto_aplicado) FROM public.anticipos_aplicaciones ap
        WHERE ap.organization_id=p_org AND ap.anticipo_id=a.id AND ap.fecha_aplicacion<p_cutoff
        AND (ap.deleted_at IS NULL OR public.lp_day(ap.deleted_at)>=p_cutoff)),0)
        -CASE WHEN a.fecha_devolucion<p_cutoff THEN coalesce(a.monto_devuelto,0) ELSE 0 END)
        INTO open_balance FROM public.anticipos_proveedor a WHERE a.id=v_id AND a.organization_id=p_org;
      IF open_balance=0 THEN tx_state:='excluded'; END IF;
    ELSIF p_kind IN ('accrual_cost','accrual_income') AND tx_state='active' THEN
      rowdata.day:=p_cutoff;
    ELSE tx_state:='excluded'; END IF;
  END IF;
  fx:=public.lp_rate(rowdata.currency,rowdata.doc_rate,rowdata.day);
  IF rowdata.currency NOT IN ('MXN','USD','EUR') OR fx IS NULL THEN issue:=coalesce(issue,'Paridad fiscal insuficiente'); END IF;
  IF doc THEN
    alloc:=public.lp_document_split(p_org,p_kind,v_id,rowdata.amount);
    IF (ext ? '_shipment' OR jsonb_array_length(alloc)>0) AND (SELECT SUM((i->>'amount')::numeric) FROM jsonb_array_elements(alloc) i) IS DISTINCT FROM round(rowdata.amount,2)
      THEN issue:=coalesce(issue,'Distribución incompleta entre expedientes'); END IF;
    IF tx_state='cancelled' AND NOT ext ? '_end' THEN issue:=coalesce(issue,'La fuente no conserva una fecha verificable de cancelación'); END IF;
    IF tx_state='active' AND coalesce((ext->>'foreign')::boolean,false)=false AND nullif(ext->>'uuid','') IS NULL
      THEN issue:=coalesce(issue,'Falta UUID fiscal para conciliar el comprobante'); END IF;
  ELSIF ext ? '_shipment' THEN
    ship:=(ext->>'_shipment')::uuid;
    SELECT jsonb_build_array(jsonb_build_object('shipmentId',e.id,'reference',coalesce(e.expediente,e.id::text),'mode',e.modo,'amount',rowdata.amount,'category',ext->>'category','thirdParty',public.lp_customs_category(ext->>'category') IS NOT NULL))
    INTO alloc FROM public.embarques e WHERE e.id=ship AND e.organization_id=p_org;
    IF alloc IS NULL THEN issue:=coalesce(issue,'Falta el expediente que respalda la distribución'); END IF;
  END IF;
  IF p_kind IN ('receipt','payment','adjustment') AND v_variant IN ('','lot') THEN
    ext:=ext||jsonb_build_object('applications',public.lp_applications(p_org,p_kind,v_id,v_variant='lot'));
    IF v_variant='lot' THEN
      SELECT coalesce(sum(d.fx),0) INTO fx FROM (
        SELECT p.diferencia_cambiaria_mxn fx FROM public.pagos_factura p WHERE p_kind='receipt' AND p.organization_id=p_org AND p.lote_id=v_id
          AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
        UNION ALL SELECT p.diferencia_cambiaria_mxn FROM public.pagos_proveedor p WHERE p_kind='payment' AND p.organization_id=p_org AND p.lote_id=v_id AND p.deleted_at IS NULL
      ) d;
      ext:=ext||jsonb_build_object('fx',fx); fx:=public.lp_rate(rowdata.currency,rowdata.doc_rate,rowdata.day);
    END IF;
  END IF;
  IF p_kind IN ('receipt','payment','advance','advance_refund','commission_payment') AND v_variant NOT IN ('bank','opening')
    AND open_balance IS NULL AND tx_state='active' AND NOT ext ? 'bankId'
    AND upper(coalesce(ext->>'method','')) NOT IN ('EFECTIVO','01') THEN
    issue:=coalesce(issue,'El movimiento carece de cuenta bancaria o medio de efectivo verificado');
  END IF;
  IF p_kind='accrual_cost' AND tx_state='pending' THEN issue:=coalesce(issue,'Paridad insuficiente para descontar la factura del costo provisionado'); END IF;
  IF p_kind='accrual_income' AND tx_state='pending' THEN issue:=coalesce(issue,'Falta el vínculo entre la partida histórica y su factura definitiva'); END IF;
  IF p_kind='adjustment' AND NOT ext ? 'support' THEN issue:=coalesce(issue,'Ajuste de cartera: revisar su contrapartida autorizada'); END IF;
  IF v_variant='lot' AND tx_state='active' AND (SELECT sum((a->>'amount')::numeric) FROM jsonb_array_elements(ext->'applications') a) IS DISTINCT FROM rowdata.amount THEN
    issue:=coalesce(issue,'El total del lote difiere de sus aplicaciones vigentes');
  END IF;
  IF p_kind='rep' AND tx_state='pending' THEN issue:=coalesce(issue,CASE WHEN v_variant='supplier' THEN 'Vincular el REP del proveedor desde la Bóveda' ELSE 'REP pendiente de timbrar' END); END IF;
  IF tx_state='excluded' AND (SELECT q.payload->>'state' FROM public.lp_outbox q WHERE q.org=p_org AND q.kind=p_kind
    AND q.source=p_source AND q.payload IS NOT NULL ORDER BY q.version DESC LIMIT 1) IN ('active','pending') THEN tx_state:='cancelled'; END IF;
  data:=jsonb_strip_nulls(jsonb_build_object('cancelledOn',CASE WHEN tx_state='cancelled' THEN ext->>'_end' END,'date',rowdata.day,'currency',rowdata.currency,'amount',rowdata.amount,'rate',fx,
    'reference',rowdata.reference,'state',tx_state,'openAmount',open_balance,'issue',issue,'allocations',alloc));
  RETURN data || (ext - ARRAY['_base','_end','_parent','_shipment','_sandbox']) || jsonb_build_object('rate',fx);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_balances(p_org uuid,p_period date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH cut AS (SELECT date_trunc('month',p_period)::date AS first_day), docs AS (
   SELECT s.*,public.lp_rate(s.currency,s.doc_rate,s.day) AS rate,(s.details->>'_end')::date AS ended,
     (s.details->>'_base')::numeric AS base
   FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind IN ('sale','purchase','sale_credit','purchase_credit')
     AND s.day<=p_period AND s.state<>'excluded' AND coalesce((s.details->>'_sandbox')::boolean,false)=false
 ), debt AS (
   SELECT kind,public.lp_open_at(p_org,kind,id,p_period) AS bal,rate FROM docs WHERE kind IN ('sale','purchase')
 ), activity AS (
   SELECT d.kind,d.rate,d.base, (CASE WHEN d.day>=c.first_day THEN 1 ELSE 0 END
     - CASE WHEN d.ended BETWEEN c.first_day AND p_period THEN 1 ELSE 0 END)
     * CASE WHEN d.kind IN ('sale_credit','purchase_credit') THEN -1 ELSE 1 END AS sign
   FROM docs d CROSS JOIN cut c WHERE d.state<>'cancelled' OR d.ended IS NOT NULL
 ), components AS (
   SELECT CASE kind WHEN 'sale' THEN 'cxc' ELSE 'cxp' END AS metric,bal*rate AS value
   FROM debt WHERE bal IS DISTINCT FROM 0
   UNION ALL
   SELECT CASE WHEN kind IN ('sale','sale_credit') THEN 'revenue' ELSE 'costs' END,base*rate*sign FROM activity WHERE sign<>0
   UNION ALL
   SELECT 'banks',public.lp_bank_at(p_org,b.id,p_period)*public.lp_rate(b.moneda::text,NULL,p_period)
   FROM public.cuentas_bancarias b WHERE b.organization_id=p_org AND b.fecha_saldo_inicial<=p_period
    AND (b.deleted_at IS NULL OR public.lp_day(b.deleted_at)>p_period)
 ), totals AS (
   SELECT metric,CASE WHEN count(*)=count(value) THEN round(sum(value),2) END AS total FROM components GROUP BY metric
 )
 SELECT jsonb_object_agg(keys.key,CASE WHEN t.metric IS NULL THEN 0 ELSE t.total END)
 FROM unnest(ARRAY['cxc','cxp','banks','revenue','costs']) keys(key) LEFT JOIN totals t ON t.metric=keys.key;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_seed(p_org uuid,p_cutoff date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; n integer:=0; key text; available numeric;
BEGIN
  IF NOT EXISTS(SELECT FROM public.lp_connections c WHERE c.org=p_org AND c.cutoff=p_cutoff AND c.state IN ('paused','active')) THEN
    RAISE EXCEPTION 'Vinculación o corte no disponible' USING ERRCODE='22023';
  END IF;
  FOR item IN SELECT s.kind,s.id,s.variant,s.day,s.state FROM public.lp_financial_sources s
      WHERE s.organization_id=p_org AND s.state NOT IN ('excluded')
        AND (s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
      ORDER BY s.kind,s.id,s.variant
  LOOP
    IF item.variant='opening' THEN
      available:=public.lp_bank_at(p_org,item.id,p_cutoff-1);
      CONTINUE WHEN (available IS NULL AND (item.kind<>'receipt' OR item.day>=p_cutoff)) OR available=0 OR ((item.kind='receipt')<>(available>0));
    ELSIF item.day<p_cutoff AND item.kind IN ('sale','purchase') THEN
      CONTINUE WHEN public.lp_open_at(p_org,item.kind,item.id,p_cutoff-1)=0;
    ELSIF item.day<p_cutoff AND item.state<>'active' THEN CONTINUE;
    END IF;
    key:=CASE WHEN item.variant='' THEN '' ELSE item.variant||':' END||item.id::text;
    IF item.kind='advance' AND item.day<p_cutoff AND public.lp_source(p_org,item.kind,key,p_cutoff)->>'state'='excluded' THEN CONTINUE; END IF;
    PERFORM public.lp_enqueue(p_org,item.kind,key); n:=n+1;
  END LOOP;
  RETURN n;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_capture_row(p_table text,r jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_org uuid:=(r->>'organization_id')::uuid; rid text:=r->>'id'; f text; source_kind text; x record;
BEGIN
 IF v_org IS NULL OR NOT EXISTS(SELECT FROM public.lp_connections c WHERE c.org=v_org AND c.state IN ('paused','active')) THEN RETURN; END IF;
 CASE p_table
 WHEN 'facturas','proveedor_facturas' THEN
   source_kind:=CASE p_table WHEN 'facturas' THEN 'sale' ELSE 'purchase' END;
   PERFORM public.lp_enqueue(v_org,source_kind,rid);
   IF p_table='facturas' THEN
     FOR x IN SELECT n.id FROM public.factura_notas_credito n WHERE n.organization_id=v_org AND n.factura_id=rid::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'sale_credit',x.id::text);
     END LOOP;
     FOR x IN SELECT p.id,p.lote_id FROM public.pagos_factura p WHERE p.organization_id=v_org AND p.factura_id=rid::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'rep',x.id::text);
       PERFORM public.lp_enqueue(v_org,'receipt',coalesce('lot:'||x.lote_id::text,x.id::text));
     END LOOP;
     FOR x IN SELECT cv.id FROM public.conceptos_venta cv WHERE cv.organization_id=v_org AND (cv.proforma_id=(r->>'proforma_id')::uuid
       OR EXISTS(SELECT FROM public.proformas pr WHERE pr.id=cv.proforma_id AND pr.organization_id=v_org AND rid::uuid IN(pr.factura_id,pr.factura_secundaria_id))
       OR EXISTS(SELECT FROM public.conceptos_factura cf WHERE cf.proforma_id_origen=cv.proforma_id AND cf.organization_id=v_org AND cf.factura_id=rid::uuid)) LOOP
       PERFORM public.lp_enqueue(v_org,'accrual_income',x.id::text);
     END LOOP;
   ELSE
     FOR x IN SELECT p.id,p.es_ajuste,p.es_anticipo_aplicado,p.lote_id FROM public.pagos_proveedor p WHERE p.organization_id=v_org AND p.proveedor_factura_id=rid::uuid LOOP
       IF NOT x.es_anticipo_aplicado THEN
         PERFORM public.lp_enqueue(v_org,CASE WHEN x.es_ajuste THEN 'adjustment' ELSE 'payment' END,coalesce('lot:'||x.lote_id::text,x.id::text));
         IF NOT x.es_ajuste THEN PERFORM public.lp_enqueue(v_org,'rep','supplier:'||x.id::text); END IF;
       END IF;
     END LOOP;
     FOR x IN SELECT n.id FROM public.proveedor_notas_credito n WHERE n.organization_id=v_org AND n.proveedor_factura_id=rid::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'purchase_credit',x.id::text);
     END LOOP;
     FOR x IN SELECT DISTINCT p.concepto_costo_id AS id FROM public.proveedor_facturas_conceptos p WHERE p.organization_id=v_org AND p.proveedor_factura_id=rid::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'accrual_cost',x.id::text);
     END LOOP;
     FOR x IN SELECT s.id FROM public.seguros_embarque s WHERE s.organization_id=v_org AND s.proveedor_factura_id=rid::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'insurance',x.id::text);
     END LOOP;
   END IF;
 WHEN 'factura_notas_credito','proveedor_notas_credito' THEN
   IF p_table='factura_notas_credito' THEN
     PERFORM public.lp_enqueue(v_org,'sale_credit',rid); PERFORM public.lp_enqueue(v_org,'sale',r->>'factura_id');
   ELSE
     PERFORM public.lp_enqueue(v_org,'purchase_credit',rid); PERFORM public.lp_enqueue(v_org,'purchase',r->>'proveedor_factura_id');
   END IF;
 WHEN 'pagos_factura' THEN
   FOR x IN SELECT m.id FROM public.bbva_movimientos m WHERE m.organization_id=v_org AND m.pago_factura_id=rid::uuid AND m.origen='estado_cuenta' LOOP
     PERFORM public.lp_enqueue(v_org,'receipt','bank:'||x.id);
   END LOOP;
   PERFORM public.lp_enqueue(v_org,'receipt',coalesce('lot:'||(r->>'lote_id'),rid));
   PERFORM public.lp_enqueue(v_org,'rep',rid);
   PERFORM public.lp_enqueue(v_org,'sale',r->>'factura_id');
 WHEN 'pagos_proveedor' THEN
   IF NOT (r->>'es_anticipo_aplicado')::boolean THEN
     PERFORM public.lp_enqueue(v_org,CASE WHEN (r->>'es_ajuste')::boolean THEN 'adjustment' ELSE 'payment' END,coalesce('lot:'||(r->>'lote_id'),rid));
     IF NOT (r->>'es_ajuste')::boolean THEN PERFORM public.lp_enqueue(v_org,'rep','supplier:'||rid); END IF;
   END IF;
   PERFORM public.lp_enqueue(v_org,'purchase',r->>'proveedor_factura_id');
 WHEN 'pagos_factura_lote','pagos_proveedor_lote' THEN
   PERFORM public.lp_enqueue(v_org,CASE WHEN p_table='pagos_factura_lote' THEN 'receipt' ELSE 'payment' END,'lot:'||rid);
 WHEN 'anticipos_proveedor' THEN
   PERFORM public.lp_enqueue(v_org,'advance',rid);
   IF r->>'fecha_devolucion' IS NOT NULL THEN PERFORM public.lp_enqueue(v_org,'advance_refund',rid); END IF;
 WHEN 'anticipos_aplicaciones' THEN
   PERFORM public.lp_enqueue(v_org,'advance_apply',rid); PERFORM public.lp_enqueue(v_org,'advance',r->>'anticipo_id');
   PERFORM public.lp_enqueue(v_org,'purchase',r->>'proveedor_factura_id');
 WHEN 'traspasos_bancarios' THEN PERFORM public.lp_enqueue(v_org,'transfer',rid);
 WHEN 'comisiones_devengadas','comisiones_broker' THEN
   PERFORM public.lp_enqueue(v_org,'commission',CASE WHEN p_table='comisiones_broker' THEN 'broker:'||rid ELSE rid END);
 WHEN 'liquidaciones_comision','liquidaciones_broker' THEN
   PERFORM public.lp_enqueue(v_org,'commission_payment',CASE WHEN p_table='liquidaciones_broker' THEN 'broker:'||rid ELSE rid END);
 WHEN 'seguros_embarque' THEN PERFORM public.lp_enqueue(v_org,'insurance',rid);
 WHEN 'conceptos_costo','conceptos_venta' THEN
   PERFORM public.lp_enqueue(v_org,CASE WHEN p_table='conceptos_costo' THEN 'accrual_cost' ELSE 'accrual_income' END,rid);
   IF p_table='conceptos_costo' THEN
     FOR x IN SELECT DISTINCT pc.proveedor_factura_id AS id FROM public.proveedor_facturas_conceptos pc WHERE pc.organization_id=v_org AND pc.concepto_costo_id=rid::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'purchase',x.id::text);
     END LOOP;
   END IF;
 WHEN 'proformas' THEN
   FOR x IN SELECT cv.id FROM public.conceptos_venta cv WHERE cv.organization_id=v_org AND cv.proforma_id=rid::uuid LOOP
     PERFORM public.lp_enqueue(v_org,'accrual_income',x.id::text);
   END LOOP;
 WHEN 'factura_embarques','conceptos_factura' THEN
   IF p_table='conceptos_factura' THEN
     FOR x IN SELECT cv.id FROM public.conceptos_venta cv WHERE cv.organization_id=v_org AND cv.proforma_id=(r->>'proforma_id_origen')::uuid LOOP
       PERFORM public.lp_enqueue(v_org,'accrual_income',x.id::text);
     END LOOP;
   END IF;
   PERFORM public.lp_enqueue(v_org,'sale',r->>'factura_id');
   FOR x IN SELECT n.id FROM public.factura_notas_credito n WHERE n.organization_id=v_org AND n.factura_id=(r->>'factura_id')::uuid LOOP
     PERFORM public.lp_enqueue(v_org,'sale_credit',x.id::text);
   END LOOP;
 WHEN 'proveedor_facturas_conceptos' THEN
   PERFORM public.lp_enqueue(v_org,'purchase',r->>'proveedor_factura_id'); PERFORM public.lp_enqueue(v_org,'accrual_cost',r->>'concepto_costo_id');
   FOR x IN SELECT n.id FROM public.proveedor_notas_credito n WHERE n.organization_id=v_org AND n.proveedor_factura_id=(r->>'proveedor_factura_id')::uuid LOOP
     PERFORM public.lp_enqueue(v_org,'purchase_credit',x.id::text);
   END LOOP;
 WHEN 'cuentas_bancarias' THEN
   PERFORM public.lp_enqueue(v_org,'receipt','opening:'||rid); PERFORM public.lp_enqueue(v_org,'payment','opening:'||rid);
 WHEN 'bbva_movimientos' THEN
   PERFORM public.lp_enqueue(v_org,CASE WHEN (r->>'abono')::numeric>0 THEN 'receipt' ELSE 'payment' END,'bank:'||rid);
   IF (r->>'fecha')::date<(SELECT cutoff FROM public.lp_connections WHERE lp_connections.org=v_org) THEN
     PERFORM public.lp_enqueue(v_org,'receipt','opening:'||(r->>'cuenta_bancaria_id')); PERFORM public.lp_enqueue(v_org,'payment','opening:'||(r->>'cuenta_bancaria_id'));
   END IF;
 WHEN 'embarques' THEN
   FOR x IN SELECT c.id,'accrual_income' AS k FROM public.conceptos_venta c WHERE c.organization_id=v_org AND c.embarque_id=rid::uuid
     UNION SELECT c.id,'accrual_cost' FROM public.conceptos_costo c WHERE c.organization_id=v_org AND c.embarque_id=rid::uuid
     UNION SELECT c.id,'insurance' FROM public.seguros_embarque c WHERE c.organization_id=v_org AND c.embarque_id=rid::uuid
     UNION SELECT f.id,'sale' FROM public.facturas f WHERE f.organization_id=v_org AND f.embarque_id=rid::uuid
     UNION SELECT fe.factura_id,'sale' FROM public.factura_embarques fe WHERE fe.organization_id=v_org AND fe.embarque_id=rid::uuid
     UNION SELECT cf.factura_id,'sale' FROM public.conceptos_factura cf WHERE cf.organization_id=v_org AND cf.embarque_id=rid::uuid
     UNION SELECT f.id,'purchase' FROM public.proveedor_facturas f WHERE f.organization_id=v_org AND f.embarque_id=rid::uuid
     UNION SELECT pc.proveedor_factura_id,'purchase' FROM public.proveedor_facturas_conceptos pc JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id AND cc.organization_id=pc.organization_id WHERE pc.organization_id=v_org AND cc.embarque_id=rid::uuid
     ORDER BY k,id LOOP PERFORM public.lp_enqueue(v_org,x.k,x.id::text); END LOOP;
 ELSE RAISE EXCEPTION 'Fuente no admitida';
 END CASE;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND to_jsonb(OLD)-'updated_at'=to_jsonb(NEW)-'updated_at' THEN RETURN NULL; END IF;
  IF TG_OP<>'INSERT' THEN PERFORM public.lp_capture_row(TG_TABLE_NAME,to_jsonb(OLD)); END IF;
  IF TG_OP<>'DELETE' THEN PERFORM public.lp_capture_row(TG_TABLE_NAME,to_jsonb(NEW)); END IF;
  RETURN NULL;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.facturas
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.proveedor_facturas
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.factura_notas_credito
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.proveedor_notas_credito
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.pagos_factura
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.pagos_proveedor
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.pagos_factura_lote
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.pagos_proveedor_lote
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.anticipos_proveedor
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.anticipos_aplicaciones
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.traspasos_bancarios
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.comisiones_devengadas
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.comisiones_broker
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.liquidaciones_comision
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.liquidaciones_broker
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.seguros_embarque
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.conceptos_venta
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.conceptos_costo
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.bbva_movimientos
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.cuentas_bancarias
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.embarques
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.proveedor_facturas_conceptos
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.conceptos_factura
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.proformas
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
CREATE TRIGGER lp_change AFTER INSERT OR UPDATE OR DELETE ON public.factura_embarques
FOR EACH ROW EXECUTE FUNCTION public.lp_capture();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_customs_category(text),public.lp_day(timestamptz),public.lp_rate(text,numeric,date),public.lp_bank_at(uuid,uuid,date),public.lp_open_at(uuid,text,uuid,date),public.lp_document_split(uuid,text,uuid,numeric),public.lp_applications(uuid,text,uuid,boolean),public.lp_capture_row(text,jsonb),public.lp_capture(),public.lp_source(uuid,text,text,date),public.lp_seed(uuid,date),public.lp_balances(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date),public.lp_seed(uuid,date),public.lp_balances(uuid,date) TO service_role;
