-- Forward migration 0137: restore pinned SQL guard contracts altered in 0136
-- 1. public.validar_cierre_embarque: restore Audit139 candidatas/cxc_cobrada while keeping v_puede_ver_margen redaction.
-- 2. public.trg_cotizacion_subtotal_server + trg_cotizaciones_subtotal_server: restore non-Pricing mixed currency contract.
-- 3. public.cobranza_agregados, cobranza_conteo_vencidas, cobranza_listado: restore PUE partial-residual contract while keeping total_eur/vencido_eur.

-- 1. public.validar_cierre_embarque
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
  -- v13.820.6: las fechas de descarga/devolución sólo aplican a contenedores
  -- completos (Marítimo FCL). En LCL (caja compartida) y otros modos no hay
  -- contenedor que descargar/devolver, aunque existan filas de agrupación.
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
  -- Buzón CxP: ningún invoice puede quedar sin capturar.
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
  -- Evidencia: cada proveedor con costos debe tener al menos un archivo en el
  -- buzón. v13.820.4: un costo ya ligado a una factura de proveedor vigente
  -- cuenta como evidencia aunque la factura no haya entrado por el buzón
  -- (captura directa desde Costos); antes el paso 1 quedaba pendiente para
  -- siempre pese a que el paso 3 estaba completo.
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
  -- Audit139: assess each linked invoice after payments and applied credits.
  -- Active allocations define shipment membership; header is legacy fallback.
  -- Attribute the invoice residual by its active cost links, as in P&L.
  -- Payments/credits remain invoice-level facts; this is a calculated share,
  -- never a new claim that a specific payment settled a specific shipment.
  WITH candidatas AS (
    SELECT pf.*
    FROM proveedor_facturas pf
    WHERE pf.organization_id=v_emb.organization_id
      AND pf.deleted_at IS NULL AND pf.estado<>'Cancelada'
      AND (EXISTS (
        SELECT 1 FROM proveedor_facturas_conceptos pfc
        JOIN conceptos_costo cc ON cc.id=pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id=pf.id AND pfc.monto>0
          AND pfc.monto*COALESCE(NULLIF(pfc.cantidad,0),1)>0
          AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
          AND cc.origen<>'ajuste_factura_proveedor' AND cc.embarque_id=p_embarque_id)
        OR (pf.embarque_id=p_embarque_id AND NOT EXISTS (
          SELECT 1 FROM proveedor_facturas_conceptos pfc
          JOIN conceptos_costo cc ON cc.id=pfc.concepto_costo_id
          WHERE pfc.proveedor_factura_id=pf.id AND pfc.monto>0
          AND pfc.monto*COALESCE(NULLIF(pfc.cantidad,0),1)>0
            AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
            AND cc.origen<>'ajuste_factura_proveedor')))
  ), asignadas AS (
    SELECT pf.*, a.asignado, a.asignado_embarque
    FROM candidatas pf CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(pc.monto * COALESCE(NULLIF(pc.cantidad,0),1)),0) AS asignado,
        COALESCE(SUM(pc.monto * COALESCE(NULLIF(pc.cantidad,0),1))
          FILTER (WHERE cc.embarque_id=p_embarque_id),0) AS asignado_embarque
      FROM proveedor_facturas_conceptos pc
      JOIN conceptos_costo cc ON cc.id=pc.concepto_costo_id
      WHERE pc.proveedor_factura_id=pf.id AND pc.monto>0
        AND pc.monto*COALESCE(NULLIF(pc.cantidad,0),1)>0
        AND cc.organization_id=v_emb.organization_id AND cc.deleted_at IS NULL
        AND cc.origen<>'ajuste_factura_proveedor'
    ) a
  ), facturas_cxp AS (
    SELECT pf.*, CASE WHEN asignado>0
      THEN asignado_embarque/GREATEST(subtotal,asignado)
      ELSE 1::numeric END AS factor
    FROM asignadas pf WHERE asignado_embarque>0
      OR (asignado=0 AND embarque_id=p_embarque_id)
  ), importes AS (
    SELECT pf.id, pf.factor, COALESCE(pf.moneda,'MXN') AS moneda, COALESCE(pf.total,0) AS total,
      COALESCE((SELECT SUM(public.monto_pago_proveedor_en_moneda_factura(
        pp.es_anticipo_aplicado, pp.monto_en_moneda_factura,
        pp.monto,pp.moneda::text,pp.tipo_cambio_usd,pf.moneda::text))
        FROM pagos_proveedor pp WHERE pp.proveedor_factura_id=pf.id
          AND pp.organization_id=v_emb.organization_id AND pp.deleted_at IS NULL),0) AS pagado,
      COALESCE((SELECT SUM(public.monto_pago_en_moneda_factura(
        nc.monto,nc.moneda::text,nc.tipo_cambio,pf.moneda::text))
        FROM proveedor_notas_credito nc WHERE nc.proveedor_factura_id=pf.id
          AND nc.organization_id=v_emb.organization_id AND nc.deleted_at IS NULL
          AND nc.estado='Aplicada'),0) AS notas_credito,
      EXISTS (SELECT 1 FROM pagos_proveedor pp
        WHERE pp.proveedor_factura_id=pf.id AND pp.organization_id=v_emb.organization_id
          AND pp.deleted_at IS NULL AND public.monto_pago_proveedor_en_moneda_factura(
            pp.es_anticipo_aplicado, pp.monto_en_moneda_factura,
            pp.monto,pp.moneda::text,pp.tipo_cambio_usd,pf.moneda::text) IS NULL) AS pago_sin_tc,
      EXISTS (SELECT 1 FROM proveedor_notas_credito nc
        WHERE nc.proveedor_factura_id=pf.id AND nc.organization_id=v_emb.organization_id
          AND nc.deleted_at IS NULL AND nc.estado='Aplicada'
          AND public.monto_pago_en_moneda_factura(
            nc.monto,nc.moneda::text,nc.tipo_cambio,pf.moneda::text) IS NULL) AS nc_sin_tc
    FROM facturas_cxp pf
  ), saldos AS (
    SELECT *, GREATEST(total-pagado-notas_credito,0)*factor AS saldo,
      -- Evaluar por factura antes del reparto: una deuda íntegra no es redondeo.
      total-pagado-notas_credito>0 AND pagado+notas_credito<=0 AS sin_cobertura
    FROM importes
  ), agg AS (
    SELECT moneda, SUM(total*factor) AS total, SUM(pagado*factor) AS pagado,
      SUM(notas_credito*factor) AS notas_credito, SUM(saldo) AS saldo,
      COUNT(*) FILTER (WHERE saldo>0.01 OR sin_cobertura) AS facturas_pendientes,
      COUNT(*) FILTER (WHERE sin_cobertura) AS facturas_sin_cobertura,
      COUNT(*) FILTER (WHERE pago_sin_tc) AS pagos_sin_tipo_cambio,
      COUNT(*) FILTER (WHERE nc_sin_tc) AS notas_sin_tipo_cambio,
      BOOL_OR(factor<1) AS reparto_proporcional
    FROM saldos GROUP BY moneda
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'moneda',moneda,'total',total,'pagado',pagado,'notas_credito',notas_credito,
      'saldo',saldo,'facturas_pendientes',facturas_pendientes,
      'facturas_sin_cobertura',facturas_sin_cobertura,
      'pagos_sin_tipo_cambio',pagos_sin_tipo_cambio,'notas_sin_tipo_cambio',notas_sin_tipo_cambio,
      'reparto_proporcional',reparto_proporcional
    ) ORDER BY moneda),'[]'::jsonb), COALESCE(SUM(saldo),0)
  INTO v_cxp_por_moneda, v_cxp_saldo FROM agg;
  -- BUG-13: el umbral se evalúa POR moneda; sumar saldos de monedas distintas
  -- mezcla unidades y puede pasar con USD pendiente compensado con MXN.
  v_ok := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_cxp_por_moneda) m
    WHERE (m->>'saldo')::numeric > 0.01
      OR (m->>'facturas_sin_cobertura')::integer > 0
      OR (m->>'pagos_sin_tipo_cambio')::integer > 0
      OR (m->>'notas_sin_tipo_cambio')::integer > 0);
  v_puede := v_puede AND v_ok;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'regla','cxp_pagada','ok',v_ok,
    'detalle', jsonb_build_object('por_moneda', v_cxp_por_moneda, 'saldo_total', v_cxp_saldo)));
  -- P1-1 (v13.824.x): `estado_facturacion='facturado'` se enciende en cuanto la
  -- proforma queda 'facturada', y eso ocurre al crear una factura BORRADOR.
  -- Fail-closed: un concepto sólo cuenta como facturado si (a) existe factura
  -- vigente EMITIDA ligada a su proforma y (b) NO queda ninguna factura vigente
  -- de esa misma proforma sin emitir (Borrador/Por timbrar). Esto cubre la
  -- proforma partida por moneda (facturas USD + MXN comparten proforma_id):
  -- emitir sólo una ya no da OK. Cancelada/Sustituida no bloquean ni acreditan.
  -- P1 (v13.824.x): el vínculo además exige MISMA MONEDA que el concepto
  -- (conceptos_venta.moneda ↔ facturas.moneda), porque construirFacturasAEmitir
  -- genera una factura por moneda desde total_usd/total_mxn: una proforma mixta
  -- con la USD Emitida y la MXN Cancelada dejaba el concepto MXN sin cubrir y
  -- daba OK. Una factura emitida en otra moneda no acredita al concepto.
  -- El vínculo factura↔proforma usa facturas.proforma_id, los punteros
  -- proformas.factura_id / factura_secundaria_id y conceptos_factura
  -- .proforma_id_origen (consolidadas). Conceptos legacy sin proforma se
  -- validan contra cualquier factura emitida del embarque en su moneda.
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
  -- AUD54: clasificar en moneda documental antes de cualquier agregado.
  -- Pagada sin pago aplicado vigente conserva el alcance histórico: no inventar deuda.
  -- El saldo exacto y los hechos de pago/NC siguen en el canon, sin escritura.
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
  -- La suma ya contiene saldos monetarios positivos POR factura y moneda.
  -- Sobrepagos o residuos subcentavo de otra factura no compensan deuda real.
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
  -- Ola 2 · O2.2: se bloquea por pendientes REALES (nota de pendiente o
  -- cola de recálculo), no por la bandera `definitiva` que sólo se marca al
  -- cerrar (círculo vicioso que obligaba a "forzar" todos los cierres).
  -- v13.823.291: si el embarque no genera comisión (override propio o cliente
  -- marcado `sin_comision`), el check NO bloquea: la UI ya lo muestra en gris
  -- "No aplica" y el checklist se veía completo mientras el candado contaba una
  -- comisión huérfana (ELIMP00298: nota "Sin vendedora asignada al embarque").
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

-- 2. public.trg_cotizacion_subtotal_server + trigger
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

    -- Existing canonical helper validates concepts and rounds each sales line
    -- before summing each currency. IVA never enters the header subtotal.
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

  -- Unchanged legacy behavior for quotations without Pricing lineage.
  v_n := CASE WHEN jsonb_typeof(NEW.conceptos_venta) = 'array'
              THEN jsonb_array_length(NEW.conceptos_venta) ELSE 0 END;
  IF v_n = 0 THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_t FROM public.cotizacion_totales_conceptos(NEW.conceptos_venta);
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
  BEFORE INSERT OR UPDATE OF conceptos_venta, moneda
  ON public.cotizaciones
  FOR EACH ROW EXECUTE FUNCTION public.trg_cotizacion_subtotal_server();

-- 3. public.cobranza_agregados, cobranza_conteo_vencidas, cobranza_listado
-- AUD54: deuda monetaria visible, sin reescribir estados ni inferir pagos históricos.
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

REVOKE ALL ON FUNCTION public.cobranza_agregados(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobranza_agregados(uuid, text) TO authenticated, service_role;

-- Audit141: same balance, eligibility, threshold and Mexico business day as cobranza_listado.
-- Aggregate the complete tenant portfolio; never count a truncated client page.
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
    AND f.fecha_vencimiento < public.fecha_negocio_mx()
    AND ROUND(f.total - COALESCE(pg.pagado, 0)
      - COALESCE(public._nc_aplicadas_moneda_factura(f.id), 0),2) > 0;
$$;
REVOKE ALL ON FUNCTION public.cobranza_conteo_vencidas(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobranza_conteo_vencidas(uuid) TO authenticated, service_role;

-- AUD54: deuda monetaria visible, sin reescribir estados ni inferir pagos históricos.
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

REVOKE ALL ON FUNCTION public.cobranza_listado(uuid, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobranza_listado(uuid, text, text, text, integer) TO authenticated, service_role;
