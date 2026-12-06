-- Fuente canónica de public.validar_cierre_embarque
-- Regenerada desde DB. Cada cambio DEBE actualizarse aquí en el mismo PR que la migración correspondiente.
-- Ver supabase/schema/README.md.
-- v13.381.1: paso 1 incluye costos sin proveedor; paso 2 falla con buzón vacío + costos sin factura.
-- N-BL-01 (v13.666.0): pagado CxP convertido a la moneda de la factura con
-- monto_pago_en_moneda_factura; fail-closed (pago sin TC se excluye y se reporta
-- en pagos_sin_tipo_cambio), consistente con saldo_factura_proveedor.
-- v13.823.291: alineado con resolver_sin_comision (clientes con sin_comision).
-- P1-1: venta_conceptos_facturados exige factura vigente EMITIDA por concepto y
-- fail-closed si queda otra factura vigente SIN emitir de la misma proforma
-- (proforma partida por moneda); se reportan en detalle.facturados_sin_emitir.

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

REVOKE ALL ON FUNCTION public.validar_cierre_embarque(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validar_cierre_embarque(uuid) TO authenticated, service_role;

