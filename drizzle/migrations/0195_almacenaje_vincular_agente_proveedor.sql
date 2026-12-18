CREATE OR REPLACE FUNCTION public.crear_tarifa_con_recargos_rpc(p_organization_id uuid, p_tarifa jsonb, p_recargos jsonb)
 RETURNS costeo_tarifas
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row public.costeo_tarifas;
  v_agente_id uuid := NULLIF(p_tarifa->>'agente_id', '')::uuid;
  v_modo text := COALESCE(NULLIF(p_tarifa->>'modo', ''), 'Marítimo');
  v_moneda text := upper(COALESCE(NULLIF(btrim(p_tarifa->>'moneda'), ''), 'USD'));
  v_escalas text[];
BEGIN
  IF v_modo = 'Marítimo' THEN
    v_moneda := 'USD';
  ELSIF v_moneda NOT IN ('USD', 'MXN') THEN
    RAISE EXCEPTION 'Moneda no soportada para tarifa %: %', v_modo, v_moneda USING ERRCODE = '22023';
  END IF;

  IF v_modo = 'Almacenaje' AND v_agente_id IS NULL THEN
    SELECT a.id INTO v_agente_id
      FROM public.costeo_agentes a
      JOIN public.proveedores p ON p.id = a.proveedor_id
     WHERE a.organization_id = p_organization_id
       AND a.proveedor_id = NULLIF(p_tarifa->>'proveedor_id', '')::uuid
       AND a.activo = true
       AND p.organization_id = p_organization_id
     ORDER BY a.created_at
     LIMIT 1;
    IF v_agente_id IS NULL THEN
      INSERT INTO public.costeo_agentes (organization_id, proveedor_id, nombre, pais)
      SELECT p_organization_id, p.id, p.nombre, COALESCE(p.pais, 'MX')
        FROM public.proveedores p
       WHERE p.id = NULLIF(p_tarifa->>'proveedor_id', '')::uuid
         AND p.organization_id = p_organization_id
      RETURNING id INTO v_agente_id;
    END IF;
    IF v_agente_id IS NULL THEN
      RAISE EXCEPTION 'LC_ALMACEN_PROVEEDOR_INVALIDO' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF jsonb_typeof(p_tarifa->'escalas') = 'array' THEN
    SELECT array_agg(upper(btrim(e)) ORDER BY o) INTO v_escalas
    FROM jsonb_array_elements_text(p_tarifa->'escalas') WITH ORDINALITY AS x(e, o)
    WHERE btrim(e) <> '';
  END IF;

  INSERT INTO public.costeo_tarifas (
    organization_id, agente_id, naviera_id, ruta_id, tipo_contenedor_id,
    flete_base, dias_libres_demoras, vigente_desde, vigente_hasta,
    transit_time_dias, notas, moneda, estado,
    solicitud_pricing_id, carta_garantia, unidad_flete,
    modo, aeropuerto_origen, aeropuerto_destino, aerolinea,
    origen_cp, destino_cp, origen_ciudad, destino_ciudad, submodalidad, tipo_unidad, minimo, escalas,
    proveedor_id, almacenaje_unidad_cobro, almacenaje_periodicidad
  ) VALUES (
    p_organization_id,
    v_agente_id,
    NULLIF(p_tarifa->>'naviera_id', '')::uuid,
    NULLIF(p_tarifa->>'ruta_id', '')::uuid,
    NULLIF(p_tarifa->>'tipo_contenedor_id', '')::uuid,
    NULLIF(p_tarifa->>'flete_base', '')::numeric,
    COALESCE(NULLIF(p_tarifa->>'dias_libres_demoras', '')::integer, 0),
    NULLIF(p_tarifa->>'vigente_desde', '')::date,
    NULLIF(p_tarifa->>'vigente_hasta', '')::date,
    NULLIF(p_tarifa->>'transit_time_dias', '')::integer,
    NULLIF(p_tarifa->>'notas', ''),
    v_moneda,
    'vigente',
    NULLIF(p_tarifa->>'solicitud_pricing_id', '')::uuid,
    NULLIF(p_tarifa->>'carta_garantia', '')::boolean,
    NULLIF(btrim(COALESCE(p_tarifa->>'unidad_flete', '')), ''),
    v_modo,
    NULLIF(upper(btrim(COALESCE(p_tarifa->>'aeropuerto_origen', ''))), ''),
    NULLIF(upper(btrim(COALESCE(p_tarifa->>'aeropuerto_destino', ''))), ''),
    NULLIF(btrim(COALESCE(p_tarifa->>'aerolinea', '')), ''),
    NULLIF(btrim(COALESCE(p_tarifa->>'origen_cp', '')), ''),
    NULLIF(btrim(COALESCE(p_tarifa->>'destino_cp', '')), ''),
    NULLIF(btrim(COALESCE(p_tarifa->>'origen_ciudad', '')), ''),
    NULLIF(btrim(COALESCE(p_tarifa->>'destino_ciudad', '')), ''),
    NULLIF(p_tarifa->>'submodalidad', ''),
    NULLIF(btrim(COALESCE(p_tarifa->>'tipo_unidad', '')), ''),
    NULLIF(p_tarifa->>'minimo', '')::numeric,
    v_escalas,
    NULLIF(p_tarifa->>'proveedor_id', '')::uuid,
    NULLIF(p_tarifa->>'almacenaje_unidad_cobro', ''),
    NULLIF(p_tarifa->>'almacenaje_periodicidad', '')
  )
  RETURNING * INTO v_row;

  INSERT INTO public.costeo_tarifa_recargos (
    tarifa_id, organization_id, concepto, lado, monto, moneda, base, incluido_en_total, minimo, proveedor, ambito, aplica_impuesto
  )
  SELECT
    v_row.id, v_row.organization_id, btrim(r->>'concepto'),
    COALESCE(NULLIF(r->>'lado', ''), 'origen'),
    (r->>'monto')::numeric, (CASE WHEN r->>'ambito' = 'local' THEN 'MXN' WHEN r->>'ambito' = 'internacional' THEN 'USD' ELSE v_moneda END),
    CASE WHEN NULLIF(r->>'base', '') = 'por_embarque' THEN 'por_embarque' ELSE 'por_unidad' END,
    COALESCE((r->>'incluido_en_total')::boolean, true),
    NULLIF(NULLIF(r->>'minimo', '')::numeric, 0),
    NULLIF(btrim(COALESCE(r->>'proveedor', '')), ''),
    (CASE WHEN (CASE WHEN r->>'ambito' = 'local' THEN 'MXN' WHEN r->>'ambito' = 'internacional' THEN 'USD' ELSE v_moneda END) = 'MXN' THEN 'local' ELSE 'internacional' END), COALESCE((r->>'aplica_impuesto')::boolean, false)
  FROM jsonb_array_elements(COALESCE(p_recargos, '[]'::jsonb)) AS r
  WHERE NULLIF(btrim(COALESCE(r->>'concepto', '')), '') IS NOT NULL
    AND COALESCE((r->>'monto')::numeric, 0) > 0;

  INSERT INTO public.costeo_tarifa_tramos (tarifa_id, organization_id, desde_kg, precio)
  SELECT v_row.id, v_row.organization_id, (t->>'desde_kg')::numeric, (t->>'precio')::numeric
  FROM jsonb_array_elements(COALESCE(p_tarifa->'tramos', '[]'::jsonb)) AS t
  WHERE NULLIF(t->>'desde_kg', '') IS NOT NULL AND NULLIF(t->>'precio', '') IS NOT NULL;

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.crear_tarifa_con_recargos_rpc(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crear_tarifa_con_recargos_rpc(uuid, jsonb, jsonb) TO authenticated, service_role;
