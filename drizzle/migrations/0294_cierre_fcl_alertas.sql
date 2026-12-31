-- El cierre manual y el automático usan el servicio marítimo en las dos reglas de contenedor.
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
  v_es_fcl boolean;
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
  -- El servicio FCL/LCL prevalece sobre la descripción de carga. Para los
  -- expedientes históricos sin servicio se conserva la identificación anterior.
  v_es_fcl := v_emb.modo='Marítimo' AND
    COALESCE(v_emb.tipo_servicio::text,btrim(v_emb.tipo_carga),'') ILIKE 'FCL%';
  IF v_es_fcl THEN
    SELECT COUNT(*), COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_cont_incompletos, v_cont_ids
    FROM embarque_contenedores WHERE embarque_id=p_embarque_id AND organization_id=v_emb.organization_id AND deleted_at IS NULL
      AND (peso_kg IS NULL OR peso_kg<=0 OR volumen_m3 IS NULL OR volumen_m3<=0);
    v_ok := (v_cont_incompletos=0); v_puede := v_puede AND v_ok;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'regla','contenedores_datos_completos','ok',v_ok,
      'detalle', jsonb_build_object('contenedores_incompletos', v_cont_incompletos, 'ids', v_cont_ids)));
  END IF;
  SELECT EXISTS (SELECT 1 FROM embarque_contenedores
    WHERE embarque_id=p_embarque_id AND organization_id=v_emb.organization_id AND deleted_at IS NULL) INTO v_tiene_contenedores;
  -- v13.820.6: las fechas de descarga/devolución sólo aplican a contenedores
  -- completos (Marítimo FCL). En LCL (caja compartida) y otros modos no hay
  -- contenedor que descargar/devolver, aunque existan filas de agrupación.
  IF v_tiene_contenedores AND v_es_fcl THEN
    SELECT COUNT(*), COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_cont_sin_fechas, v_cont_fechas_ids
    FROM embarque_contenedores WHERE embarque_id=p_embarque_id AND organization_id=v_emb.organization_id AND deleted_at IS NULL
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
--> statement-breakpoint
-- El detalle distingue el histórico sin servicio verificable de un LCL explícito.
CREATE FUNCTION mcp_privado.es_fcl(e public.embarques) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE
   WHEN e.modo<>'Marítimo' THEN false
   WHEN e.tipo_servicio IS NOT NULL THEN e.tipo_servicio='FCL'
   WHEN btrim(e.tipo_carga) ILIKE 'FCL%' THEN true
   WHEN btrim(e.tipo_carga) ILIKE 'LCL%' THEN false
 END
$$;
REVOKE ALL ON FUNCTION mcp_privado.es_fcl(public.embarques) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo la preparación autorizada solicita información financiera. Las alertas operativas
-- no devuelven la existencia de ventas, proveedores ni montos de las facturas.
CREATE FUNCTION mcp_privado.observaciones_embarque(p_org uuid,p_embarque uuid,p_financiero boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 e public.embarques;
 fcl boolean;
 faltantes jsonb:='[]';
 avisos text[]:='{}';
 sin_comprobar text[]:='{}';
BEGIN
 SELECT * INTO e FROM public.embarques
 WHERE organization_id=p_org AND id=p_embarque AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 fcl:=mcp_privado.es_fcl(e);
 IF fcl IS NULL THEN
   sin_comprobar:=array_append(sin_comprobar,'servicio_maritimo');
 ELSIF fcl THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,
      'faltaDescarga',c.fecha_descarga IS NULL,'faltaDevolucion',c.fecha_devolucion IS NULL)
      ORDER BY c.orden,c.id),'[]') INTO faltantes
   FROM public.embarque_contenedores c
   WHERE c.organization_id=p_org AND c.embarque_id=e.id AND c.deleted_at IS NULL
     AND (c.fecha_descarga IS NULL OR c.fecha_devolucion IS NULL);
   IF jsonb_array_length(faltantes)>0 THEN avisos:=array_append(avisos,'fechas_contenedor'); END IF;
 END IF;
 IF e.estado NOT IN ('Cerrado','Cancelado') AND e.cerrado_at IS NOT NULL
    AND (e.reabierto_at IS NULL OR e.reabierto_at<=e.cerrado_at) THEN
   avisos:=array_append(avisos,'revisar_reapertura');
 END IF;
 IF e.modo='Marítimo' AND (
    SELECT count(DISTINCT d.nombre) FILTER (WHERE d.estado='No aplica'
        AND d.nombre IN ('Bill of Lading (BL Master)','Bill of Lading (BL House)'))=2
      AND bool_or(d.nombre='Otros' AND d.estado IN ('Recibido','Validado'))
      AND NOT bool_or(d.nombre<>'Otros' AND d.estado IN ('Recibido','Validado'))
    FROM public.documentos_embarque d
    WHERE d.organization_id=p_org AND d.embarque_id=e.id AND d.deleted_at IS NULL
 ) THEN avisos:=array_append(avisos,'bl_no_aplican_solo_otros'); END IF;
 IF p_financiero IS TRUE THEN
   -- Si existe una asignación positiva vigente, la cabecera de la compra ya no
   -- determina su pertenencia. No contar el ajuste automático como otro costo.
   IF NOT EXISTS (SELECT FROM public.conceptos_costo c WHERE c.organization_id=p_org
       AND c.embarque_id=e.id AND c.deleted_at IS NULL AND c.origen<>'ajuste_factura_proveedor')
    AND NOT EXISTS (
      SELECT FROM public.proveedor_facturas pf WHERE pf.organization_id=p_org
        AND pf.embarque_id=e.id AND pf.deleted_at IS NULL AND pf.estado NOT IN ('Cancelada','Borrador')
        AND NOT EXISTS (
          SELECT FROM public.proveedor_facturas_conceptos pc
          JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id AND c.organization_id=p_org
            AND c.deleted_at IS NULL AND c.origen<>'ajuste_factura_proveedor'
          WHERE pc.organization_id=p_org AND pc.proveedor_factura_id=pf.id
            AND pc.monto>0 AND pc.monto*coalesce(nullif(pc.cantidad,0),1)>0))
    -- La atribución de ventas y NC por concepto, vínculo o cabecera ya existe.
    AND EXISTS (SELECT FROM public._venta_facturada_por_embarque(p_org) f
      WHERE f.embarque_id=e.id AND f.venta_doc>0)
   THEN avisos:=array_append(avisos,'venta_sin_costos_ni_compras'); END IF;
 END IF;
 RETURN jsonb_build_object('avisos',avisos,'contenedores',faltantes,'sinComprobar',sin_comprobar);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.observaciones_embarque(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Se mantienen los límites y la paginación de Compras. El origen del pago se lee del registro.
CREATE OR REPLACE FUNCTION public._ag06_consulta(empresa uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE vista text:=args->>'vista'; doc jsonb; fid uuid:=(args->>'factura')::uuid;
 proveedor uuid:=(args->>'proveedor')::uuid; e public.embarques; pagina int:=coalesce((args->>'pagina')::int,0);
BEGIN
 IF pagina NOT BETWEEN 0 AND 9999 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF vista='expediente_proveedor' THEN
   doc:=public._ag06_factura(empresa,fid);
   IF doc IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   RETURN doc||jsonb_build_object(
    'pagos',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM (
      SELECT x.id,x.fecha_pago fecha,x.monto importe,x.moneda,x.es_ajuste ajuste,
        x.es_anticipo_aplicado "anticipoAplicado",x.cuenta_bancaria_id cuenta,
        x.lote_id lote,m.id movimiento
      FROM public.pagos_proveedor x LEFT JOIN public.bbva_movimientos m ON m.organization_id=empresa
       AND m.deleted_at IS NULL AND (m.pago_proveedor_id=x.id OR m.pago_proveedor_lote_id=x.lote_id)
      WHERE x.organization_id=empresa AND x.proveedor_factura_id=fid AND x.deleted_at IS NULL
      ORDER BY x.fecha_pago,x.id,m.id LIMIT 50 OFFSET pagina*50) p),'[]'),
    'costos',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT c.id,c.embarque_id embarque,c.moneda,sum(l.monto*coalesce(l.cantidad,1)) importe
      FROM public.proveedor_facturas_conceptos l JOIN public.conceptos_costo c ON c.id=l.concepto_costo_id
       AND c.organization_id=empresa AND c.deleted_at IS NULL
      WHERE l.proveedor_factura_id=fid AND l.organization_id=empresa GROUP BY c.id ORDER BY c.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'pagina',pagina,'limite',50);
 ELSIF vista='duplicados_proveedor' THEN
   IF proveedor IS NULL OR nullif(btrim(args->>'folio'),'') IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT jsonb_build_object('total',count(*),'pagina',pagina,'siguientePagina',CASE WHEN count(*)>(pagina+1)*20 THEN pagina+1 END,
      'documentos',coalesce(jsonb_agg(public._ag06_factura(empresa,f.id)||
         jsonb_build_object('mismaFecha',f.fecha_emision=(args->>'fecha')::date) ORDER BY n)
        FILTER (WHERE n BETWEEN pagina*20+1 AND pagina*20+20),'[]')) INTO doc
   FROM (SELECT p.id,p.fecha_emision,row_number() over(order by p.fecha_emision,p.id) n FROM public.proveedor_facturas p
     WHERE p.organization_id=empresa AND p.proveedor_id=proveedor AND p.deleted_at IS NULL
      AND upper(trim(p.folio_proveedor))=upper(trim(args->>'folio'))) f;
   RETURN doc;
 ELSIF vista='embarque' THEN
   IF num_nonnulls(args->>'embarque',args->>'expediente')<>1 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT b.* INTO e FROM public.embarques b WHERE b.organization_id=empresa AND b.deleted_at IS NULL
    AND (b.id=(args->>'embarque')::uuid OR b.expediente=args->>'expediente');
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('embarque',e.id,'expediente',e.expediente,'estado',e.estado,'house',e.bl_house,'master',e.bl_master,'contenedor',e.contenedor,
    'pagina',pagina,'limite',50,
    'fechasFclAplican',mcp_privado.es_fcl(e),
    'contenedores',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT c.id,c.numero_contenedor numero,c.bl_house house,
        c.fecha_descarga "fechaDescarga",c.fecha_devolucion "fechaDevolucion"
      FROM public.embarque_contenedores c
      WHERE c.organization_id=empresa AND c.embarque_id=e.id AND c.deleted_at IS NULL ORDER BY c.orden,c.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'entrantes',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT a.id,a.proveedor_id proveedor,a.estado,a.folio_detectado folio,a.monto_declarado importe,
       a.moneda_declarada moneda,a.proveedor_factura_id factura,a.archivo_path IS NOT NULL "tienePDF"
      FROM public.embarque_facturas_entrantes a WHERE a.organization_id=empresa AND a.embarque_id=e.id AND a.deleted_at IS NULL
      ORDER BY a.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'costos',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
      SELECT c.id,c.moneda,c.monto,c.estado_liquidacion estado,c.proveedor_id proveedor FROM public.conceptos_costo c
       WHERE c.organization_id=empresa AND c.embarque_id=e.id AND c.deleted_at IS NULL ORDER BY c.id LIMIT 50 OFFSET pagina*50)t),'[]'),
    'facturas',coalesce((SELECT jsonb_agg(public._ag06_factura(empresa,t.id)) FROM (
      SELECT p.id FROM public.proveedor_facturas p WHERE p.organization_id=empresa AND p.deleted_at IS NULL AND
       (p.embarque_id=e.id OR EXISTS(SELECT FROM public.proveedor_facturas_conceptos l
         JOIN public.conceptos_costo c ON c.id=l.concepto_costo_id AND c.organization_id=empresa AND c.deleted_at IS NULL
         WHERE c.embarque_id=e.id AND l.organization_id=empresa AND l.proveedor_factura_id=p.id AND l.monto>0))
       ORDER BY p.id LIMIT 50 OFFSET pagina*50)t),'[]'));
 END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;
REVOKE ALL ON FUNCTION public._ag06_consulta(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Los operadores sólo pueden consultar los expedientes que el tablero les asigna.
-- El acceso gerencial permite ver el equipo y acotar por miembro activo, sin exponer correos.
CREATE OR REPLACE FUNCTION mcp_privado.alertas(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 hoy date:=mcp_privado.hoy(); actor uuid:=(p->>'responsable')::uuid; uno uuid:=(p->>'embarque')::uuid;
 dias int:=(p->>'horizonteDias')::int; filas jsonb; resumen jsonb;
 sin_responsable boolean:=p?'sinResponsableActivo';
 sin_bloqueos boolean:=p?'soloSinBloqueosCierre';
BEGIN
 IF p-ARRAY['estado','responsable','embarque','horizonteDias','soloAlertas','cursor',
            'sinResponsableActivo','soloSinBloqueosCierre']<>'{}'
    OR (sin_responsable AND (p->'sinResponsableActivo'<>'true'::jsonb OR actor IS NOT NULL))
    OR (sin_bloqueos AND p->'soloSinBloqueosCierre'<>'true'::jsonb)
    OR dias NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF coalesce(a.perfil->>'rol','') NOT IN ('admin','admin_org','gerente_visor','gerente_operaciones') THEN
   IF sin_responsable OR a.persona IS NULL OR (actor IS NOT NULL AND actor<>a.persona)
     THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   actor:=a.persona;
 END IF;
 WITH equipo AS MATERIALIZED (
   SELECT (array_agg(m.user_id))[1] user_id,u.email FROM public.organization_members m JOIN auth.users u ON u.id=m.user_id
   WHERE m.organization_id=a.org AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
     AND u.email IS NOT NULL AND u.email<>''
   GROUP BY u.email HAVING count(*)=1
 ), activos AS MATERIALIZED (
   -- Reabrir conserva la fecha del cierre histórico. El estado determina la
   -- actividad y la cronología se informa por separado para su revisión.
   SELECT e.id,e.expediente,e.estado,e.eta,m.user_id responsable,
     CASE WHEN e.cerrado_at IS NOT NULL AND (e.reabierto_at IS NULL OR e.reabierto_at<=e.cerrado_at)
             THEN 'revisar_reapertura'
          WHEN e.reabierto_at IS NOT NULL THEN 'reapertura' END reapertura
   FROM public.embarques e
   LEFT JOIN equipo m ON m.email=e.operador
   WHERE e.organization_id=a.org AND e.deleted_at IS NULL
     AND e.estado IN ('Confirmado','En Tránsito','En Proceso','Arribo','En Aduana','Entregado','EIR','Por liquidar')
     AND (NOT sin_responsable OR m.user_id IS NULL)
     AND (NOT sin_bloqueos OR e.estado IN ('Entregado','EIR','Por liquidar'))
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
 ), validaciones AS MATERIALIZED (
   SELECT a1.*,CASE WHEN a1.estado IN ('Entregado','EIR','Por liquidar')
     THEN public.validar_cierre_embarque(a1.id) END cierre FROM activos a1
 ), expediente AS MATERIALIZED (
   SELECT e.*,hoy-(v.ultimo AT TIME ZONE 'America/Mexico_City')::date antiguedad,
     e.estado='En Tránsito' AND e.eta BETWEEN hoy AND hoy+2
       AND (v.ultimo IS NULL OR v.ultimo<((e.eta-2)::timestamp AT TIME ZONE 'America/Mexico_City')) prearribo,
     coalesce(d.cantidad,0) faltan,coalesce(d.ids,'[]') documentos,coalesce(m.cantidad,0) autorizaciones,
     CASE WHEN jsonb_array_length(e.cierre->'checks')>0 THEN ARRAY(
       SELECT x->>'regla' FROM jsonb_array_elements(e.cierre->'checks') x
       WHERE x->>'ok' IS DISTINCT FROM 'true' ORDER BY 1) END bloqueos
   FROM validaciones e LEFT JOIN eventos v ON e.id=v.embarque_id
   LEFT JOIN pendientes d ON e.id=d.embarque_id LEFT JOIN demoras m ON e.id=m.embarque_id
 ), clasificacion AS (
   SELECT *,array_remove(ARRAY[
     CASE WHEN prearribo THEN 'prearribo' END,
     CASE WHEN estado='En Tránsito' AND (antiguedad IS NULL OR antiguedad>=7) THEN 'sin_seguimiento' END,
     CASE WHEN faltan>0 THEN 'documentos' END,CASE WHEN autorizaciones>0 THEN 'demoras' END,
     CASE WHEN cardinality(bloqueos)>0 THEN 'cierre' END,reapertura],NULL) motivos
   FROM expediente
   WHERE NOT sin_bloqueos OR (cardinality(bloqueos)=0 AND cierre->'puede_cerrar'='true'::jsonb
     AND reapertura IS DISTINCT FROM 'revisar_reapertura')
 )
 SELECT jsonb_agg(jsonb_build_object('id',id,'expediente',expediente,'estado',estado,'responsable',responsable,
     'eta',eta,'diasSinSeguimiento',antiguedad,'motivos',motivos,'faltantes',faltan,
     'documentos',CASE WHEN uno IS NOT NULL THEN documentos ELSE '[]' END,
     'demorasPendientes',autorizaciones,'bloqueos',bloqueos,
     'fechasContenedor',CASE WHEN uno IS NOT NULL THEN
       mcp_privado.observaciones_embarque(a.org,id,false)->'contenedores' ELSE '[]'::jsonb END)
     ORDER BY prearribo DESC NULLS LAST,eta ASC NULLS LAST,cardinality(motivos) DESC,antiguedad DESC NULLS FIRST,id),
   jsonb_build_object('expedientes',count(*),'alertas',coalesce(sum(cardinality(motivos)),0),
     'activos',(SELECT count(*) FROM clasificacion))
 INTO filas,resumen FROM clasificacion
 WHERE uno IS NOT NULL OR cardinality(motivos)>0 OR p->>'soloAlertas'='false'
    OR sin_bloqueos OR (sin_responsable AND NOT p?'soloAlertas');
 IF uno IS NOT NULL AND filas IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.pagina(a,'lc_alertas_embarques',p,filas,resumen);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.alertas(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
