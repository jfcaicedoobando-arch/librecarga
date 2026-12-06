-- 0136: Auditoría Money Ola D — RBAC, consistencia de cobranza/PUE, cotización mixta, proveedores y CxP.
-- 1. public.busqueda_global: agrega guardias has_any_role_in_org por rama para evitar fuga de folios/nombres/RFCs.
-- 2. public.validar_cierre_embarque: redacta utilidad_mxn, venta_mxn y margen_pct en margen_minimo para roles sin permiso financiero.
-- 3. public.trg_cotizacion_subtotal_server + trigger: convierte cotizaciones mixtas USD+MXN con tipo_cambio_usd > 0 también sin pricing_solicitud_id y dispara en UPDATE OF tipo_cambio_usd.
-- 4. public.cobranza_agregados, cobranza_conteo_vencidas, cobranza_listado: agrega total_eur/vencido_eur y excluye facturas PUE ya pagadas (consistente con cartera_pendiente).
-- 5. public.proveedores_listado, policy "Tenant read proveedor_facturas", public.cxp_pendientes_aprobacion_count: agrega estado_alta, usa has_any_role_in_org y acota conteo CxP a current_user_org_id().

-- 1. public.busqueda_global
CREATE OR REPLACE FUNCTION public.busqueda_global(termino text, limite integer DEFAULT 5)
RETURNS TABLE(id uuid, label text, sublabel text, tipo text, url text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
   (SELECT DISTINCT ON (e.expediente)
           e.id, e.expediente AS label,
           (e.cliente_nombre
             || CASE
                  WHEN e.bl_master IS NOT NULL AND e.bl_master ILIKE '%' || termino || '%' AND e.expediente NOT ILIKE '%' || termino || '%'
                    THEN ' · BL/M ' || e.bl_master
                  WHEN e.bl_house IS NOT NULL AND e.bl_house ILIKE '%' || termino || '%' AND e.expediente NOT ILIKE '%' || termino || '%'
                    THEN ' · BL/H ' || e.bl_house
                  WHEN COUNT(*) OVER (PARTITION BY e.expediente) > 1
                    THEN ' · ' || COUNT(*) OVER (PARTITION BY e.expediente) || ' contenedores'
                  ELSE ''
                END) AS sublabel,
           'embarque'::text AS tipo,
           '/embarques/' || e.id AS url
    FROM embarques e
    WHERE (e.expediente ILIKE '%' || termino || '%'
           OR e.bl_master ILIKE '%' || termino || '%'
           OR e.bl_house  ILIKE '%' || termino || '%')
      AND e.deleted_at IS NULL
      AND e.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['admin','operador','customer_service','contador','gerente_comercial','gerente_visor','ejecutivo_pricing']::public.app_role[],
        public.org_scope()
      )
    ORDER BY e.expediente, e.created_at ASC
    LIMIT limite)
   UNION ALL
   (SELECT cl.id, cl.nombre AS label, cl.rfc AS sublabel, 'cliente'::text AS tipo, '/clientes/' || cl.id AS url
    FROM clientes cl
    WHERE (cl.nombre ILIKE '%' || termino || '%' OR cl.rfc ILIKE '%' || termino || '%')
      AND cl.deleted_at IS NULL
      AND cl.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['viewer']::public.app_role[],
        public.org_scope()
      )
    LIMIT limite)
   UNION ALL
   (SELECT p.id, p.nombre AS label, p.rfc AS sublabel, 'proveedor'::text AS tipo, '/proveedores/' || p.id AS url
    FROM proveedores p
    WHERE (p.nombre ILIKE '%' || termino || '%' OR p.rfc ILIKE '%' || termino || '%')
      AND p.deleted_at IS NULL
      AND p.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['admin','contador','tesorero','auxiliar_contable','gerente_operaciones','gerente_visor','ejecutivo_pricing']::public.app_role[],
        public.org_scope()
      )
    LIMIT limite)
   UNION ALL
   (SELECT f.id, f.numero AS label, f.cliente_nombre AS sublabel, 'factura'::text AS tipo, '/facturacion/' || f.id AS url
    FROM facturas f
    WHERE (f.numero ILIKE '%' || termino || '%' OR f.cliente_nombre ILIKE '%' || termino || '%')
      AND f.deleted_at IS NULL
      AND f.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['admin','contador','tesorero','ejecutivo_cobranza','gerente_operaciones','gerente_visor']::public.app_role[],
        public.org_scope()
      )
    LIMIT limite)
   UNION ALL
   (SELECT c.id, c.folio AS label, c.cliente_nombre AS sublabel, 'cotizacion'::text AS tipo, '/cotizaciones/' || c.id AS url
    FROM cotizaciones c
    WHERE (c.folio ILIKE '%' || termino || '%' OR c.cliente_nombre ILIKE '%' || termino || '%' OR c.prospecto_empresa ILIKE '%' || termino || '%')
      AND c.deleted_at IS NULL
      AND c.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['admin','vendedor','customer_service','operador','ejecutivo_pricing','gerente_visor']::public.app_role[],
        public.org_scope()
      )
    LIMIT limite)
   UNION ALL
   (SELECT pr.id, pr.numero AS label,
           (pr.cliente_nombre || ' · ' || pr.expediente) AS sublabel,
           'proforma'::text AS tipo,
           '/proformas/' || pr.id AS url
    FROM proformas pr
    WHERE (pr.numero ILIKE '%' || termino || '%'
           OR pr.cliente_nombre ILIKE '%' || termino || '%'
           OR pr.expediente ILIKE '%' || termino || '%')
      AND pr.deleted_at IS NULL
      AND pr.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['admin','contador','tesorero','ejecutivo_cobranza','gerente_operaciones','gerente_visor','operador','vendedor']::public.app_role[],
        public.org_scope()
      )
    LIMIT limite)
   UNION ALL
   (SELECT pf.id,
           COALESCE(pf.folio_interno, pf.folio_proveedor) AS label,
           (pf.proveedor_nombre
              || COALESCE(' · ' || pv.rfc, '')
              || CASE
                   WHEN pf.folio_interno IS NOT NULL AND pf.folio_proveedor IS NOT NULL
                        AND pf.folio_interno IS DISTINCT FROM pf.folio_proveedor
                     THEN ' · Prov ' || pf.folio_proveedor
                   ELSE ''
                 END) AS sublabel,
           'factura_proveedor'::text AS tipo,
           '/cxp?factura=' || pf.id AS url
    FROM proveedor_facturas pf
    LEFT JOIN proveedores pv ON pv.id = pf.proveedor_id
    WHERE pf.estado <> 'Cancelada'
      AND pf.deleted_at IS NULL
      AND (pf.folio_proveedor ILIKE '%' || termino || '%'
           OR pf.folio_interno ILIKE '%' || termino || '%'
           OR pf.proveedor_nombre ILIKE '%' || termino || '%'
           OR pv.rfc ILIKE '%' || termino || '%')
      AND pf.organization_id = public.org_scope()
      AND public.has_any_role_in_org(
        auth.uid(),
        ARRAY['admin','contador','tesorero','auxiliar_contable','gerente_operaciones','gerente_visor']::public.app_role[],
        public.org_scope()
      )
    LIMIT limite);
$$;

-- 2. public.validar_cierre_embarque
CREATE OR REPLACE FUNCTION public.validar_cierre_embarque(p_embarque_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_emb embarques%ROWTYPE;
  v_checks jsonb := '[]'::jsonb; v_puede boolean := true; v_ok boolean;
  v_cxc_saldo numeric := 0; v_cxc_por_moneda jsonb := '[]'::jsonb;
  v_cxc_pagadas_sin_pago int := 0;
  v_cxp_saldo numeric := 0; v_cxp_por_moneda jsonb := '[]'::jsonb;
  v_docs_faltantes int;
  v_utilidad_mxn numeric; v_venta_mxn numeric; v_margen_min numeric; v_margen_pct numeric;
  v_pnl jsonb; v_com_count int; v_sin_comision boolean := false;
  v_cont_incompletos int := 0; v_cont_ids uuid[] := ARRAY[]::uuid[];
  v_cont_sin_fechas int := 0; v_cont_fechas_ids uuid[] := ARRAY[]::uuid[];
  v_tiene_contenedores boolean := false;
  v_venta_pendientes int; v_venta_en_proforma int; v_venta_sin_emitir int := 0;
  v_costos_sin_factura int;
  v_rep_pendientes int := 0; v_rep_ids uuid[] := ARRAY[]::uuid[];
  v_ent_pendientes int := 0; v_ent_dias_max int := 0;
  v_ent_total int := 0; v_ent_vacio boolean := false;
  v_prov_sin_evidencia int := 0; v_prov_nombres text[] := ARRAY[]::text[];
  v_caller_org uuid; v_uid uuid; v_is_service boolean;
  v_puede_ver_margen boolean := false;
BEGIN
  SELECT * INTO v_emb FROM embarques WHERE id=p_embarque_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Embarque no encontrado'; END IF;
  v_uid := auth.uid();
  v_caller_org := public.current_user_org_id();
  v_is_service := (COALESCE(auth.role()::text,'') = 'service_role');
  IF NOT v_is_service AND NOT public.has_role(v_uid, 'super_admin'::app_role) THEN
    IF v_caller_org IS NULL OR v_emb.organization_id <> v_caller_org THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: sin acceso al embarque' USING ERRCODE='42501';
    END IF;
  END IF;
  v_puede_ver_margen := v_is_service OR public.has_any_role_in_org_exact(
    v_uid,
    ARRAY['admin','admin_org','super_admin','contador','tesorero','gerente_operaciones','gerente_visor','gerente_comercial']::public.app_role[],
    v_emb.organization_id
  );
  IF v_emb.modo='Marítimo' AND COALESCE(v_emb.tipo_carga,'') ILIKE 'FCL%' THEN
    SELECT COUNT(*), COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_cont_incompletos, v_cont_ids
    FROM embarque_contenedores WHERE embarque_id=p_embarque_id AND deleted_at IS NULL
      AND (peso_kg IS NULL OR peso_kg<=0 OR volumen_m3 IS NULL OR volumen_m3<=0);
    v_ok := (v_cont_incompletos=0); v_puede := v_puede AND v_ok;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'regla','contenedores_datos_completos','ok',v_ok,
      'detalle', jsonb_build_object('contenedores_incompletos', v_cont_incompletos, 'ids', v_cont_ids)));
  END IF;
  SELECT EXISTS (SELECT 1 FROM embarque_contenedores
    WHERE embarque_id=p_embarque_id AND deleted_at IS NULL) INTO v_tiene_contenedores;
  IF v_tiene_contenedores AND v_emb.modo='Marítimo' AND COALESCE(v_emb.tipo_carga,'') ILIKE 'FCL%' THEN
    SELECT COUNT(*), COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_cont_sin_fechas, v_cont_fechas_ids
    FROM embarque_contenedores WHERE embarque_id=p_embarque_id AND deleted_at IS NULL
      AND (fecha_descarga IS NULL OR fecha_devolucion IS NULL);
    v_ok := (v_cont_sin_fechas=0); v_puede := v_puede AND v_ok;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'regla','contenedores_fechas_completas','ok',v_ok,
      'detalle', jsonb_build_object('contenedores_sin_fechas', v_cont_sin_fechas, 'ids', v_cont_fechas_ids)));
  END IF;
  SELECT COUNT(*) INTO v_docs_faltantes FROM documentos_embarque de
   WHERE de.embarque_id=p_embarque_id AND de.deleted_at IS NULL
     AND (de.archivo IS NULL OR de.archivo='') AND de.estado<>'No aplica';
  v_ok := (v_docs_faltantes=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','docs_completos','ok',v_ok,
    'detalle', jsonb_build_object('faltantes', v_docs_faltantes)));
  SELECT COUNT(*) INTO v_costos_sin_factura FROM conceptos_costo cc
   WHERE cc.embarque_id=p_embarque_id AND cc.deleted_at IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM proveedor_facturas_conceptos pfc
       JOIN proveedor_facturas pf2 ON pf2.id=pfc.proveedor_factura_id
       WHERE pfc.concepto_costo_id=cc.id AND pf2.deleted_at IS NULL AND pf2.estado<>'Cancelada');
  v_ok := (v_costos_sin_factura=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','costo_conceptos_con_factura','ok',v_ok,
    'detalle', jsonb_build_object('sin_factura', v_costos_sin_factura)));
  SELECT COUNT(*),
         COALESCE(MAX(GREATEST(0, (now()::date - efe.created_at::date))), 0)
    INTO v_ent_pendientes, v_ent_dias_max
    FROM embarque_facturas_entrantes efe
   WHERE efe.embarque_id=p_embarque_id AND efe.deleted_at IS NULL
     AND COALESCE(efe.estado,'por_capturar')='por_capturar';
  SELECT COUNT(*) INTO v_ent_total
    FROM embarque_facturas_entrantes efe
   WHERE efe.embarque_id=p_embarque_id AND efe.deleted_at IS NULL
     AND COALESCE(efe.estado,'por_capturar')<>'rechazada';
  v_ent_vacio := (v_ent_total=0 AND v_costos_sin_factura>0);
  v_ok := (v_ent_pendientes=0 AND NOT v_ent_vacio); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','facturas_entrantes_capturadas','ok',v_ok,
    'detalle', jsonb_build_object('pendientes', v_ent_pendientes, 'dias_max', v_ent_dias_max,
      'buzon_vacio', v_ent_vacio, 'costos_sin_factura', v_costos_sin_factura)));
  SELECT COUNT(*), COALESCE(array_agg(nombre ORDER BY nombre), ARRAY[]::text[])
    INTO v_prov_sin_evidencia, v_prov_nombres
    FROM (
      SELECT DISTINCT COALESCE(NULLIF(cc.proveedor_nombre,''), 'Proveedor sin nombre') AS nombre
        FROM conceptos_costo cc
       WHERE cc.embarque_id=p_embarque_id AND cc.deleted_at IS NULL
         AND cc.proveedor_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM embarque_facturas_entrantes efe
            WHERE efe.embarque_id=p_embarque_id AND efe.deleted_at IS NULL
              AND efe.proveedor_id=cc.proveedor_id
              AND COALESCE(efe.estado,'por_capturar')<>'rechazada')
         AND NOT EXISTS (
           SELECT 1 FROM proveedor_facturas_conceptos pfc
           JOIN proveedor_facturas pf3 ON pf3.id=pfc.proveedor_factura_id
            WHERE pfc.concepto_costo_id=cc.id
              AND pf3.deleted_at IS NULL AND pf3.estado<>'Cancelada')
      UNION
      SELECT 'Costos sin proveedor asignado' AS nombre
       WHERE EXISTS (
         SELECT 1 FROM conceptos_costo cc2
          WHERE cc2.embarque_id=p_embarque_id AND cc2.deleted_at IS NULL
            AND cc2.proveedor_id IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM proveedor_facturas_conceptos pfc2
              JOIN proveedor_facturas pf4 ON pf4.id=pfc2.proveedor_factura_id
               WHERE pfc2.concepto_costo_id=cc2.id
                 AND pf4.deleted_at IS NULL AND pf4.estado<>'Cancelada'))
    ) faltantes;
  v_ok := (v_prov_sin_evidencia=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','facturas_entrantes_evidencia','ok',v_ok,
    'detalle', jsonb_build_object('proveedores_sin_evidencia', v_prov_sin_evidencia, 'proveedores', v_prov_nombres)));
  WITH candidatas AS (
    SELECT pf.*
    FROM proveedor_facturas pf
    WHERE pf.organization_id=v_emb.organization_id
      AND pf.deleted_at IS NULL AND pf.estado<>'Cancelada'
      AND (
        EXISTS (SELECT 1 FROM proveedor_facturas_conceptos pfc
                JOIN conceptos_costo cc ON cc.id=pfc.concepto_costo_id
                WHERE pfc.proveedor_factura_id=pf.id
                  AND cc.embarque_id=p_embarque_id AND cc.deleted_at IS NULL)
        OR (pf.embarque_id=p_embarque_id AND NOT EXISTS (
          SELECT 1 FROM proveedor_facturas_conceptos pfc0
          WHERE pfc0.proveedor_factura_id=pf.id))
      )
  ), facturas_cxp AS (
    SELECT pf.id, pf.moneda, pf.total, pf.estado,
      public.saldo_factura_proveedor(pf.id) AS saldo_exacto,
      COALESCE((
        SELECT SUM(cc.monto)
        FROM proveedor_facturas_conceptos pfc
        JOIN conceptos_costo cc ON cc.id=pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id=pf.id AND cc.deleted_at IS NULL
      ), 0) AS total_conceptos,
      COALESCE((
        SELECT SUM(cc.monto)
        FROM proveedor_facturas_conceptos pfc
        JOIN conceptos_costo cc ON cc.id=pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id=pf.id
          AND cc.embarque_id=p_embarque_id AND cc.deleted_at IS NULL
      ), 0) AS conceptos_este_embarque
    FROM candidatas pf
  ), saldos_cxp AS (
    SELECT f.moneda, f.total, f.saldo_exacto,
      CASE
        WHEN f.total_conceptos > 0
          THEN ROUND(GREATEST(ROUND(f.saldo_exacto,2),0) * f.conceptos_este_embarque / f.total_conceptos, 2)
        ELSE GREATEST(ROUND(f.saldo_exacto,2),0)
      END AS saldo,
      COALESCE((SELECT SUM(public.monto_pago_en_moneda_factura(pp.monto, pp.moneda::text, f.moneda::text, pp.tipo_cambio))
        FROM pagos_proveedores pp
        WHERE pp.proveedor_factura_id=f.id AND pp.deleted_at IS NULL AND pp.organization_id=v_emb.organization_id), 0) AS pagado,
      COALESCE((SELECT COUNT(*) FROM pagos_proveedores pp
        WHERE pp.proveedor_factura_id=f.id AND pp.deleted_at IS NULL AND pp.organization_id=v_emb.organization_id
          AND public.monto_pago_en_moneda_factura(pp.monto, pp.moneda::text, f.moneda::text, pp.tipo_cambio) IS NULL), 0) AS pagos_sin_tc
    FROM facturas_cxp f
  ), agg AS (
    SELECT COALESCE(f.moneda::text,'MXN') AS moneda,
      COALESCE(SUM(f.total),0) AS total,
      COALESCE(SUM(f.pagado),0) AS pagado,
      COALESCE(SUM(f.saldo),0) AS saldo,
      COUNT(*) FILTER (WHERE f.saldo>0) AS facturas_pendientes,
      COALESCE(SUM(f.pagos_sin_tc),0) AS pagos_sin_tc
    FROM saldos_cxp f GROUP BY COALESCE(f.moneda::text,'MXN')
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'moneda',moneda,'total',total,'pagado',pagado,'saldo',GREATEST(saldo,0),
      'facturas_pendientes',facturas_pendientes,'pagos_sin_tipo_cambio',pagos_sin_tc
    ) ORDER BY moneda),'[]'::jsonb), COALESCE(SUM(GREATEST(saldo,0)),0)
  INTO v_cxp_por_moneda, v_cxp_saldo FROM agg;
  v_ok := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_cxp_por_moneda) m
    WHERE (m->>'saldo')::numeric > 0
       OR (m->>'pagos_sin_tipo_cambio')::int > 0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','cxp_pagada','ok',v_ok,
    'detalle', jsonb_build_object('por_moneda', v_cxp_por_moneda, 'saldo_total', v_cxp_saldo)));
  WITH cv AS (
    SELECT cv.id, cv.estado_facturacion, cv.proforma_id,
           COALESCE(cv.moneda::text,'MXN') AS moneda
      FROM conceptos_venta cv
     WHERE cv.embarque_id=p_embarque_id AND cv.deleted_at IS NULL),
  lig AS (
    SELECT c.id AS cv_id, f.estado::text AS estado
      FROM cv c
      JOIN facturas f
        ON f.embarque_id=p_embarque_id AND f.deleted_at IS NULL
       AND COALESCE(f.moneda::text,'MXN') = c.moneda
       AND (c.proforma_id IS NULL
            OR f.proforma_id = c.proforma_id
            OR EXISTS (SELECT 1 FROM proformas pr
                        WHERE pr.id=c.proforma_id AND pr.deleted_at IS NULL
                          AND f.id IN (pr.factura_id, pr.factura_secundaria_id))
            OR EXISTS (SELECT 1 FROM conceptos_factura cf
                        WHERE cf.factura_id=f.id AND cf.deleted_at IS NULL
                          AND cf.proforma_id_origen = c.proforma_id)))
  SELECT COUNT(*) FILTER (WHERE c.estado_facturacion='pendiente'),
         COUNT(*) FILTER (WHERE c.estado_facturacion='en_proforma'),
         COUNT(*) FILTER (WHERE c.estado_facturacion='facturado' AND (
           NOT EXISTS (SELECT 1 FROM lig l WHERE l.cv_id=c.id
                        AND l.estado IN ('Emitida','Pagada','Parcialmente pagada','Vencida'))
           OR EXISTS (SELECT 1 FROM lig l WHERE l.cv_id=c.id
                       AND l.estado NOT IN ('Emitida','Pagada','Parcialmente pagada',
                                            'Vencida','Cancelada','Sustituida'))))
    INTO v_venta_pendientes, v_venta_en_proforma, v_venta_sin_emitir
    FROM cv c;

  v_ok := (v_venta_pendientes=0 AND v_venta_en_proforma=0 AND v_venta_sin_emitir=0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','venta_conceptos_facturados','ok',v_ok,
    'detalle', jsonb_build_object('pendientes', v_venta_pendientes,
      'en_proforma', v_venta_en_proforma, 'facturados_sin_emitir', v_venta_sin_emitir)));
  WITH facturas_cxc AS (
    SELECT f.*, public.saldo_factura(f.id) AS saldo_exacto,
      EXISTS (SELECT 1 FROM pagos_factura px
        WHERE px.factura_id=f.id AND px.organization_id=v_emb.organization_id
          AND px.deleted_at IS NULL AND NOT public.pago_rep_anulado(px.estado_rep)
          AND px.monto_aplicado_factura>0) AS tiene_pago_activo
    FROM facturas f
    WHERE f.embarque_id=p_embarque_id AND f.organization_id=v_emb.organization_id
      AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Sustituida','Borrador')
  ), saldos_cxc AS (
    SELECT f.*, CASE WHEN f.estado='Pagada' AND NOT f.tiene_pago_activo THEN 0
      ELSE GREATEST(ROUND(f.saldo_exacto,2),0) END AS saldo
    FROM facturas_cxc f
  ), agg AS (
    SELECT COALESCE(f.moneda,'MXN') AS moneda, COALESCE(SUM(f.total),0) AS total,
      COALESCE(SUM(f.saldo),0) AS saldo,
      COALESCE(SUM((SELECT COALESCE(SUM(pf.monto_aplicado_factura),0) FROM pagos_factura pf
        WHERE pf.factura_id=f.id AND pf.deleted_at IS NULL
          AND NOT public.pago_rep_anulado(pf.estado_rep)
          AND pf.organization_id=v_emb.organization_id)),0) AS pagado,
      COALESCE(SUM((SELECT COALESCE(SUM(public.nc_convertida_a_moneda_factura(
          nc.monto,nc.moneda::text,nc.tipo_cambio,f.moneda::text,f.tipo_cambio)),0)
        FROM factura_notas_credito nc
        WHERE nc.factura_id=f.id AND nc.deleted_at IS NULL AND nc.estado IN ('Timbrada','Aplicada')
          AND nc.organization_id=v_emb.organization_id)),0) AS notas_credito,
      COUNT(*) FILTER (WHERE f.saldo>0) AS facturas_pendientes,
      COUNT(*) FILTER (WHERE f.estado='Pagada' AND NOT f.tiene_pago_activo
        AND ROUND(f.saldo_exacto,2)>0) AS pagadas_sin_pago_registrado
    FROM saldos_cxc f GROUP BY COALESCE(f.moneda,'MXN'))
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'moneda',moneda,'total',total,'pagado',pagado,'notas_credito',notas_credito,
      'saldo',GREATEST(saldo,0),'facturas_pendientes',facturas_pendientes
    ) ORDER BY moneda),'[]'::jsonb), COALESCE(SUM(GREATEST(saldo,0)),0),
    COALESCE(SUM(pagadas_sin_pago_registrado),0)
  INTO v_cxc_por_moneda, v_cxc_saldo, v_cxc_pagadas_sin_pago FROM agg;
  v_ok := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_cxc_por_moneda) m
    WHERE (m->>'saldo')::numeric > 0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','cxc_cobrada','ok',v_ok,
    'detalle', jsonb_build_object('por_moneda', v_cxc_por_moneda, 'saldo_total', v_cxc_saldo,
      'pagadas_sin_pago_registrado', v_cxc_pagadas_sin_pago)));
  SELECT COUNT(*), COALESCE(array_agg(pf.id), ARRAY[]::uuid[]) INTO v_rep_pendientes, v_rep_ids
    FROM pagos_factura pf JOIN facturas f ON f.id=pf.factura_id
   WHERE f.embarque_id=p_embarque_id AND f.deleted_at IS NULL
     AND f.estado NOT IN ('Cancelada','Sustituida','Borrador')
     AND pf.deleted_at IS NULL AND f.metodo_pago='PPD'
     AND COALESCE(pf.estado_rep,'Pendiente') NOT IN ('Timbrado','No aplica');
  v_ok := (v_rep_pendientes=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','rep_timbrados','ok',v_ok,
    'detalle', jsonb_build_object('pendientes', v_rep_pendientes, 'ids', v_rep_ids)));
  v_sin_comision := public.resolver_sin_comision(p_embarque_id);
  IF v_sin_comision THEN
    v_com_count := 0;
  ELSE
    SELECT COUNT(*) INTO v_com_count FROM comisiones_devengadas cd
     WHERE cd.embarque_id=p_embarque_id
       AND cd.estado='Devengada' AND cd.deleted_at IS NULL
       AND cd.nota IS NOT NULL;
    IF EXISTS (SELECT 1 FROM comisiones_recalculo_pendiente crp
                 JOIN pagos_factura pf2 ON pf2.id = crp.pago_factura_id
                 JOIN facturas f2 ON f2.id = pf2.factura_id
                WHERE f2.embarque_id = p_embarque_id
                  AND crp.resuelto_at IS NULL) THEN
      v_com_count := v_com_count + 1;
    END IF;
  END IF;
  v_ok := (v_com_count=0); v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','comisiones_definitivas','ok',v_ok,
    'detalle', jsonb_build_object('no_definitivas', v_com_count,
      'sin_comision', v_sin_comision)));

  BEGIN
    v_pnl := public.pnl_financiero_embarque(p_embarque_id);
    v_utilidad_mxn := COALESCE((v_pnl->>'utilidad_mxn')::numeric, 0);
    v_venta_mxn := COALESCE(
      (v_pnl->'venta'->>'real_mxn')::numeric,
      (v_pnl->>'venta_mxn')::numeric, 0);
  EXCEPTION WHEN OTHERS THEN
    v_utilidad_mxn := 0; v_venta_mxn := 0;
  END;
  SELECT COALESCE((SELECT valor::numeric FROM configuracion_global
     WHERE categoria='fiscal' AND clave='pnl_margen_minimo_cierre' LIMIT 1), 0) INTO v_margen_min;
  v_margen_pct := CASE WHEN v_venta_mxn>0 THEN ROUND(v_utilidad_mxn/v_venta_mxn*100.0,2) ELSE NULL END;
  v_ok := (v_margen_pct IS NOT NULL) AND (v_margen_pct >= v_margen_min);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','margen_minimo','ok',v_ok,
    'detalle', CASE
      WHEN v_puede_ver_margen THEN jsonb_build_object(
        'utilidad_mxn', v_utilidad_mxn, 'venta_mxn', v_venta_mxn,
        'margen_pct', v_margen_pct, 'minimo_pct', v_margen_min)
      ELSE jsonb_build_object(
        'minimo_pct', v_margen_min, 'restringido', true)
    END));
  RETURN jsonb_build_object('puede_cerrar', v_puede, 'checks', v_checks);
END $$;

-- 3. public.trg_cotizacion_subtotal_server + trigger
CREATE OR REPLACE FUNCTION public.trg_cotizacion_subtotal_server()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_t record;
  v_n int;
  v_extranjero numeric;
BEGIN
  IF NEW.pricing_solicitud_id IS NOT NULL THEN
    IF NEW.moneda IS NULL OR NEW.moneda::text NOT IN ('USD', 'MXN') THEN
      RAISE EXCEPTION 'LC_COT_PRICING_MONEDA_INVALIDA' USING ERRCODE='22023';
    END IF;

    SELECT * INTO v_t FROM public.cotizacion_totales_conceptos(NEW.conceptos_venta);
    IF v_t.subtotal_usd::text IN ('NaN','Infinity','-Infinity')
       OR v_t.subtotal_mxn::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'LC_COTIZACION_CONCEPTO_INVALIDO: subtotal no finito'
        USING ERRCODE='23514';
    END IF;
    v_extranjero := CASE WHEN NEW.moneda::text='USD'
      THEN v_t.subtotal_mxn ELSE v_t.subtotal_usd END;

    IF v_extranjero <> 0 AND (NEW.tipo_cambio_usd IS NULL
       OR NEW.tipo_cambio_usd <= 0
       OR NEW.tipo_cambio_usd::text IN ('NaN','Infinity','-Infinity')) THEN
      RAISE EXCEPTION 'LC_COT_PRICING_TC_REQUERIDO' USING ERRCODE='22023';
    END IF;

    NEW.subtotal := ROUND(CASE WHEN NEW.moneda::text='USD'
      THEN v_t.subtotal_usd + CASE WHEN v_extranjero=0 THEN 0
                                 ELSE v_t.subtotal_mxn / NEW.tipo_cambio_usd END
      ELSE v_t.subtotal_mxn + CASE WHEN v_extranjero=0 THEN 0
                                 ELSE v_t.subtotal_usd * NEW.tipo_cambio_usd END
    END, 2);
    RETURN NEW;
  END IF;

  v_n := CASE WHEN jsonb_typeof(NEW.conceptos_venta) = 'array'
              THEN jsonb_array_length(NEW.conceptos_venta) ELSE 0 END;
  IF v_n = 0 THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_t FROM public.cotizacion_totales_conceptos(NEW.conceptos_venta);
  IF v_t.subtotal_usd::text IN ('NaN','Infinity','-Infinity')
     OR v_t.subtotal_mxn::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'LC_COTIZACION_CONCEPTO_INVALIDO: subtotal no finito'
      USING ERRCODE='23514';
  END IF;
  IF v_t.subtotal_usd <> 0 AND v_t.subtotal_mxn <> 0
     AND NEW.tipo_cambio_usd IS NOT NULL
     AND NEW.tipo_cambio_usd > 0
     AND NEW.tipo_cambio_usd::text NOT IN ('NaN','Infinity','-Infinity')
     AND NEW.moneda::text IN ('USD', 'MXN') THEN
    NEW.subtotal := ROUND(CASE WHEN NEW.moneda::text = 'USD'
      THEN v_t.subtotal_usd + (v_t.subtotal_mxn / NEW.tipo_cambio_usd)
      ELSE v_t.subtotal_mxn + (v_t.subtotal_usd * NEW.tipo_cambio_usd)
    END, 2);
    RETURN NEW;
  END IF;
  NEW.subtotal := COALESCE(
    NULLIF(CASE WHEN NEW.moneda::text = 'USD' THEN v_t.subtotal_usd ELSE v_t.subtotal_mxn END, 0),
    NULLIF(CASE WHEN NEW.moneda::text = 'USD' THEN v_t.subtotal_mxn ELSE v_t.subtotal_usd END, 0),
    0
  );
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_cotizaciones_subtotal_server ON public.cotizaciones;
CREATE TRIGGER trg_cotizaciones_subtotal_server
  BEFORE INSERT OR UPDATE OF conceptos_venta, moneda, tipo_cambio_usd
  ON public.cotizaciones
  FOR EACH ROW EXECUTE FUNCTION public.trg_cotizacion_subtotal_server();

-- 4. public.cobranza_agregados, cobranza_conteo_vencidas, cobranza_listado
CREATE OR REPLACE FUNCTION public.cobranza_agregados(
  p_cliente_id uuid DEFAULT NULL,
  p_moneda text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  WITH cartera AS (
    SELECT
      f.moneda::text AS moneda,
      GREATEST(0, f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0)) AS saldo,
      (public.fecha_negocio_mx() - f.fecha_vencimiento) AS dias_vencido
    FROM facturas f
    LEFT JOIN LATERAL (
      SELECT SUM(pf.monto_aplicado_factura) AS pagado
      FROM pagos_factura pf
      WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
        AND NOT public.pago_rep_anulado(pf.estado_rep)
    ) pg ON true
    LEFT JOIN LATERAL (
      SELECT public._nc_aplicadas_moneda_factura(f.id) AS notas
    ) nc ON true
    WHERE f.deleted_at IS NULL
      AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
        OR (f.estado = 'Pagada' AND COALESCE(pg.pagado, 0) > 0
          AND ROUND(f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0), 2) > 0))
      AND NOT (f.metodo_pago = 'PUE' AND COALESCE(pg.pagado, 0) > 0)
      AND f.organization_id = public.org_scope()
      AND (p_cliente_id IS NULL OR f.cliente_id = p_cliente_id)
      AND (p_moneda IS NULL OR f.moneda::text = p_moneda)
  )
  SELECT jsonb_build_object(
    'total_mxn',          COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'MXN' AND ROUND(saldo, 2) > 0), 0),
    'total_usd',          COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'USD' AND ROUND(saldo, 2) > 0), 0),
    'total_eur',          COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'EUR' AND ROUND(saldo, 2) > 0), 0),
    'vencido_mxn',        COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'MXN' AND ROUND(saldo, 2) > 0 AND dias_vencido > 0), 0),
    'vencido_usd',        COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'USD' AND ROUND(saldo, 2) > 0 AND dias_vencido > 0), 0),
    'vencido_eur',        COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'EUR' AND ROUND(saldo, 2) > 0 AND dias_vencido > 0), 0),
    'por_vencer_7d_mxn',  COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'MXN' AND ROUND(saldo, 2) > 0 AND dias_vencido BETWEEN -7 AND 0), 0),
    'por_vencer_7d_usd',  COALESCE(SUM(ROUND(saldo, 2)) FILTER (WHERE moneda = 'USD' AND ROUND(saldo, 2) > 0 AND dias_vencido BETWEEN -7 AND 0), 0),
    'facturas_vencidas',  COUNT(*) FILTER (WHERE ROUND(saldo, 2) > 0 AND dias_vencido > 0),
    'facturas_con_saldo', COUNT(*) FILTER (WHERE ROUND(saldo, 2) > 0)
  ) INTO v_result
  FROM cartera;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.cobranza_conteo_vencidas(p_organization_id uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COUNT(*)
  FROM public.facturas f
  LEFT JOIN LATERAL (
    SELECT SUM(pf.monto_aplicado_factura) AS pagado
    FROM public.pagos_factura pf
    WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
      AND NOT public.pago_rep_anulado(pf.estado_rep)
  ) pg ON true
  WHERE f.organization_id = public.org_scope()
    AND f.organization_id = p_organization_id
    AND f.deleted_at IS NULL
    AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
      OR (f.estado='Pagada' AND COALESCE(pg.pagado,0)>0))
    AND NOT (f.metodo_pago = 'PUE' AND COALESCE(pg.pagado, 0) > 0)
    AND f.fecha_vencimiento < public.fecha_negocio_mx()
    AND ROUND(f.total - COALESCE(pg.pagado, 0)
      - COALESCE(public._nc_aplicadas_moneda_factura(f.id), 0),2) > 0;
$$;

CREATE OR REPLACE FUNCTION public.cobranza_listado(
  p_cliente_id uuid DEFAULT NULL,
  p_moneda text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_estatus text DEFAULT NULL,
  p_limit integer DEFAULT 2000
)
RETURNS TABLE(
  id uuid, numero text, cliente_id uuid, cliente_nombre text, expediente text,
  moneda text, total numeric, pagado numeric, notas_credito_aplicadas numeric, saldo numeric,
  fecha_emision date, fecha_vencimiento date, dias_vencido integer,
  estatus_cobranza text, estado_factura text, tipo_cambio numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org uuid := public.org_scope();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 2000), 1), 5000);
BEGIN
  IF v_org IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH cartera AS (
    SELECT
      f.id,
      f.numero,
      f.cliente_id,
      f.cliente_nombre,
      f.expediente,
      f.moneda::text AS moneda,
      f.total,
      COALESCE(pg.pagado, 0)::numeric AS pagado,
      COALESCE(nc.notas, 0)::numeric AS notas,
      GREATEST(0, f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0))::numeric AS saldo,
      f.fecha_emision,
      f.fecha_vencimiento,
      ((now() AT TIME ZONE 'America/Mexico_City')::date - f.fecha_vencimiento)::integer AS dias_vencido,
      f.estado::text AS estado_factura,
      f.tipo_cambio
    FROM facturas f
    LEFT JOIN LATERAL (
      SELECT SUM(pf.monto_aplicado_factura) AS pagado
      FROM pagos_factura pf
      WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
        AND NOT public.pago_rep_anulado(pf.estado_rep)
    ) pg ON true
    LEFT JOIN LATERAL (
      SELECT public._nc_aplicadas_moneda_factura(f.id) AS notas
    ) nc ON true
    WHERE f.deleted_at IS NULL
      AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
        OR (f.estado = 'Pagada' AND COALESCE(pg.pagado, 0) > 0
          AND ROUND(f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.notas, 0), 2) > 0))
      AND NOT (f.metodo_pago = 'PUE' AND COALESCE(pg.pagado, 0) > 0)
      AND f.organization_id = v_org
      AND (p_cliente_id IS NULL OR f.cliente_id = p_cliente_id)
      AND (p_moneda IS NULL OR f.moneda::text = p_moneda)
      AND (
        p_search IS NULL OR p_search = ''
        OR f.numero ILIKE '%' || p_search || '%'
        OR f.cliente_nombre ILIKE '%' || p_search || '%'
      )
  ), clasificada AS (
    SELECT c.*,
      CASE
        WHEN ROUND(c.saldo, 2) <= 0 THEN 'Sin saldo'
        WHEN c.dias_vencido > 0 THEN 'Vencida'
        WHEN c.dias_vencido BETWEEN -7 AND 0 THEN 'Por vencer'
        ELSE 'Vigente'
      END AS estatus
    FROM cartera c
  )
  SELECT
    cl.id, cl.numero, cl.cliente_id, cl.cliente_nombre, cl.expediente,
    cl.moneda, cl.total, cl.pagado, cl.notas, cl.saldo,
    cl.fecha_emision, cl.fecha_vencimiento, cl.dias_vencido,
    cl.estatus, cl.estado_factura, cl.tipo_cambio
  FROM clasificada cl
  WHERE p_estatus IS NULL OR p_estatus = '' OR p_estatus = 'todos'
     OR cl.estatus = p_estatus
  ORDER BY cl.fecha_vencimiento ASC
  LIMIT v_limit;
END;
$$;

-- 5. public.proveedores_listado, policy "Tenant read proveedor_facturas", public.cxp_pendientes_aprobacion_count
DROP FUNCTION IF EXISTS public.proveedores_listado(uuid, text, text, integer, integer, text, text, text);
CREATE FUNCTION public.proveedores_listado(
  p_organization_id uuid DEFAULT NULL::uuid,
  p_tipo text DEFAULT NULL::text,
  p_search text DEFAULT NULL::text,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 50,
  p_origen text DEFAULT NULL::text,
  p_categoria text DEFAULT NULL::text,
  p_subtipo_gasto text DEFAULT NULL::text
)
RETURNS TABLE(
  id uuid, nombre text, tipo public.tipo_proveedor, rfc text, contacto text,
  moneda_preferida public.moneda, pais text, origen_proveedor text,
  categoria public.categoria_proveedor, subtipo_gasto public.subtipo_gasto_operativo,
  total_operaciones bigint, monto_pendiente numeric, total_count bigint,
  estado_alta text
)
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $$
  WITH filtered AS (
    SELECT p.*
    FROM proveedores p
    WHERE p.deleted_at IS NULL
      AND ( p_organization_id IS NULL OR p.organization_id = p_organization_id )
      AND ( p_tipo IS NULL OR p_tipo = '' OR p.tipo = p_tipo::tipo_proveedor )
      AND ( p_origen IS NULL OR p_origen = '' OR p_origen = 'todos' OR p.origen_proveedor::text = p_origen )
      AND ( p_categoria IS NULL OR p_categoria = '' OR p_categoria = 'todos' OR p.categoria::text = p_categoria )
      AND ( p_subtipo_gasto IS NULL OR p_subtipo_gasto = '' OR p.subtipo_gasto::text = p_subtipo_gasto )
      AND ( p_search IS NULL OR p_search = '' OR
            p.nombre   ILIKE '%' || p_search || '%' OR
            p.rfc      ILIKE '%' || p_search || '%' OR
            p.contacto ILIKE '%' || p_search || '%' OR
            p.email    ILIKE '%' || p_search || '%' )
  ),
  counted AS (
    SELECT f.*, count(*) OVER ()::bigint AS total_count
    FROM filtered f
    ORDER BY f.nombre ASC
    OFFSET p_offset LIMIT p_limit
  ),
  ops_agg AS (
    SELECT cc.proveedor_id,
           count(*)::bigint AS total_operaciones,
           COALESCE(sum(cc.monto) FILTER (WHERE cc.estado_liquidacion <> 'Pagado'), 0)::numeric AS monto_pendiente
    FROM conceptos_costo cc
    WHERE cc.proveedor_id IN (SELECT id FROM counted)
    GROUP BY cc.proveedor_id
  )
  SELECT c.id, c.nombre, c.tipo, c.rfc, c.contacto, c.moneda_preferida, c.pais,
         c.origen_proveedor::text,
         c.categoria, c.subtipo_gasto,
         COALESCE(oa.total_operaciones, 0),
         COALESCE(oa.monto_pendiente, 0),
         c.total_count,
         c.estado_alta
  FROM counted c
  LEFT JOIN ops_agg oa ON oa.proveedor_id = c.id
  ORDER BY c.nombre ASC;
$$;

REVOKE ALL ON FUNCTION public.proveedores_listado(uuid, text, text, integer, integer, text, text, text) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.proveedores_listado(uuid, text, text, integer, integer, text, text, text) TO authenticated;
GRANT ALL ON FUNCTION public.proveedores_listado(uuid, text, text, integer, integer, text, text, text) TO service_role;

DROP POLICY IF EXISTS "Tenant read proveedor_facturas" ON public.proveedor_facturas;
CREATE POLICY "Tenant read proveedor_facturas"
  ON public.proveedor_facturas
  FOR SELECT TO authenticated
  USING (
    (
      (organization_id = (SELECT public.current_user_org_id() AS current_user_org_id))
      OR (SELECT public.has_role((SELECT auth.uid() AS uid), 'super_admin'::public.app_role) AS has_role)
    )
    AND (SELECT public.has_any_role_in_org((SELECT auth.uid() AS uid), ARRAY['viewer'::public.app_role], organization_id) AS has_any_role_in_org)
  );

CREATE OR REPLACE FUNCTION public.cxp_pendientes_aprobacion_count() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT COUNT(*)::int
  FROM public.proveedor_facturas pf
  WHERE pf.deleted_at IS NULL
    AND pf.estado <> 'Cancelada'
    AND pf.estado_aprobacion = 'pendiente'
    AND pf.organization_id = public.current_user_org_id()
    AND EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = pf.organization_id
        AND om.user_id = auth.uid()
    );
$$;
