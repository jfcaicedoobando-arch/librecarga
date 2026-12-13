-- COM-03. Conservar los kg tasables de costos aéreos/LTL, incluidos recargos por kg.
ALTER TABLE public.cotizacion_costos
  DROP CONSTRAINT cotizacion_costos_cantidad_pos,
  ADD CONSTRAINT cotizacion_costos_cantidad_pos
    CHECK (cantidad >= 1 OR (unidad_medida = 'kg' AND cantidad > 0));

-- COM-06. Campo calculado PostgREST: activos por ETA ascendente, cerrados
-- por ETA descendente y las fechas pendientes al final de cada grupo.
CREATE FUNCTION public.portal_orden_eta(fila public.embarques)
RETURNS integer[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT ARRAY[
    cerrada::integer,
    (fila.eta IS NULL)::integer,
    CASE WHEN cerrada THEN DATE '2000-01-01' - fila.eta ELSE fila.eta - DATE '2000-01-01' END
  ]
  FROM (SELECT fila.estado IN ('Entregado', 'Cerrado', 'Cancelado', 'EIR', 'Por liquidar') AS cerrada) AS prioridad;
$$;
REVOKE ALL ON FUNCTION public.portal_orden_eta(public.embarques) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_orden_eta(public.embarques) TO authenticated, service_role;

--> statement-breakpoint

-- FIN-01, FIN-02 y FIN-08. Se conservan firmas, permisos y bloqueos.
CREATE OR REPLACE FUNCTION public.absorber_espejos_importacion(p_cuenta_bancaria_id uuid, p_filas jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_fila jsonb;
  v_plan jsonb;
  v_planes jsonb := '[]'::jsonb;
  v_huella jsonb;
  v_mov public.bbva_movimientos;
  v_cand uuid;
  v_esperado uuid;
  v_usados uuid[] := ARRAY[]::uuid[];
  v_hashes text[] := ARRAY[]::text[];
  v_egresos_duplicados text[] := ARRAY[]::text[];
  v_hash text;
  v_cuantos int;
  v_total int;
  v_con_revision int;
  v_revisado boolean;
  v_precision_distinta boolean;
  v_actualizados int;
  v_absorbidos int := 0;
BEGIN
  SELECT organization_id INTO v_org
    FROM public.cuentas_bancarias
   WHERE id = p_cuenta_bancaria_id AND deleted_at IS NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_CUENTA_NO_ENCONTRADA: la cuenta bancaria no existe o está dada de baja'
      USING ERRCODE = '22023';
  END IF;
  -- La conciliación admite a Tesorería dentro de su organización activa.
  -- Los demás roles conservan la autorización anterior.
  IF public.org_scope() IS DISTINCT FROM v_org OR NOT EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = v_org AND om.user_id = auth.uid() AND om.role = 'tesorero'
  ) THEN
    PERFORM public._assert_writer(v_org);
  END IF;
  IF p_filas IS NOT NULL AND jsonb_typeof(p_filas) <> 'array' THEN
    RAISE EXCEPTION 'LC_IMPORTACION_REVISION_INVALIDA: las filas deben ser un arreglo'
      USING ERRCODE = '22023';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE value ? 'espejo_revisado_id')
    INTO v_total, v_con_revision
    FROM jsonb_array_elements(COALESCE(p_filas, '[]'::jsonb));
  IF v_con_revision <> 0 AND v_con_revision <> v_total THEN
    RAISE EXCEPTION 'LC_IMPORTACION_REVISION_INVALIDA: todas las filas deben pertenecer a la misma revisión'
      USING ERRCODE = '22023';
  END IF;
  v_revisado := v_con_revision > 0;
  -- Serializar importaciones de esta cuenta. El lock también bloquea nuevas
  -- referencias FK a la cuenta durante la validación y absorción.
  PERFORM 1 FROM public.cuentas_bancarias
   WHERE id = p_cuenta_bancaria_id AND organization_id = v_org AND deleted_at IS NULL AND activa IS TRUE
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: la cuenta cambió; vuelve a revisar el archivo'
      USING ERRCODE = '23514';
  END IF;
  -- Estabilizar ediciones/restauraciones existentes; ningún lock global ni
  -- escritura en otras cuentas. Orden estable para importaciones concurrentes.
  PERFORM m.id FROM public.bbva_movimientos m
   WHERE m.cuenta_bancaria_id = p_cuenta_bancaria_id
   ORDER BY m.id FOR UPDATE;
  FOR v_fila IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_filas, '[]'::jsonb))
      WITH ORDINALITY AS filas(value, orden) ORDER BY NULLIF(btrim(value->>'referencia'), '') IS NULL, orden
  LOOP
    v_hash := v_fila->>'hash_dedupe';
    IF jsonb_typeof(v_fila) <> 'object' OR NULLIF(v_hash, '') IS NULL
       OR v_fila->>'fecha' IS NULL THEN
      RAISE EXCEPTION 'LC_IMPORTACION_REVISION_INVALIDA: una fila no contiene fecha o huella bancaria válida'
        USING ERRCODE = '22023';
    END IF;
    -- Reintentos y filas idénticas no consumen otro espejo.
    CONTINUE WHEN v_hash = ANY(v_hashes);
    v_hashes := array_append(v_hashes, v_hash);
    PERFORM 1 FROM public.bbva_movimientos
     WHERE cuenta_bancaria_id = p_cuenta_bancaria_id
       AND hash_dedupe = v_hash AND deleted_at IS NULL;
    CONTINUE WHEN FOUND;
    -- Cobros dentro de la ventana habitual o egresos CxP ya conciliados
    -- con fecha y referencia exactas. Una fila existente sólo se usa una vez.
    SELECT count(*), (array_agg(m.id ORDER BY m.id))[1],
           bool_or(m.cargo IS DISTINCT FROM COALESCE((v_fila->>'cargo')::numeric, 0)
                OR m.abono IS DISTINCT FROM COALESCE((v_fila->>'abono')::numeric, 0))
      INTO v_cuantos, v_cand, v_precision_distinta
      FROM (
        SELECT m.*, dense_rank() OVER (ORDER BY
          (NULLIF(btrim(m.referencia), '') IS NOT NULL AND btrim(m.referencia) = COALESCE(btrim(v_fila->>'referencia'), '')) DESC
        ) AS prioridad
        FROM public.bbva_movimientos m
     WHERE m.cuenta_bancaria_id = p_cuenta_bancaria_id
       AND m.organization_id = v_org AND m.deleted_at IS NULL
       AND NOT (m.id = ANY(v_usados))
       AND round(m.cargo, 2) = round(COALESCE((v_fila->>'cargo')::numeric, 0), 2)
       AND round(m.abono, 2) = round(COALESCE((v_fila->>'abono')::numeric, 0), 2)
       AND (
         (m.hash_dedupe LIKE 'cobro-%' AND (m.pago_factura_id IS NOT NULL OR m.pago_factura_lote_id IS NOT NULL)
           AND abs(m.fecha - (v_fila->>'fecha')::date) <= 3
           AND (NULLIF(btrim(m.referencia), '') IS NULL OR NULLIF(btrim(v_fila->>'referencia'), '') IS NULL
                OR btrim(m.referencia) = btrim(v_fila->>'referencia')))
         OR
         ((m.pago_proveedor_id IS NOT NULL OR m.pago_proveedor_lote_id IS NOT NULL) AND m.estado_conciliacion = 'Conciliado'
           AND m.cargo > 0 AND m.abono = 0 AND m.fecha = (v_fila->>'fecha')::date
           AND m.referencia = v_fila->>'referencia' AND m.referencia ~ '[^[:space:]]')
       )
      ) m WHERE m.prioridad = 1;
    IF v_precision_distinta THEN
      RAISE EXCEPTION 'LC_IMPORTACION_PRECISION: el importe difiere del movimiento existente; resuelve la diferencia antes de importar'
        USING ERRCODE = '23514';
    END IF;
    IF v_revisado THEN
      IF jsonb_typeof(v_fila->'espejo_revisado_id') NOT IN ('null', 'string') THEN
        RAISE EXCEPTION 'LC_IMPORTACION_REVISION_INVALIDA: el identificador revisado no es válido'
          USING ERRCODE = '22023';
      END IF;
      v_esperado := (v_fila->>'espejo_revisado_id')::uuid;
      IF v_esperado IS NULL THEN
        IF v_cuantos = 1 THEN
          RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: apareció una coincidencia no revisada; vuelve a revisar el archivo'
            USING ERRCODE = '23514';
        END IF;
        CONTINUE;
      END IF;
      IF v_cuantos <> 1 OR v_cand IS DISTINCT FROM v_esperado THEN
        RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: la coincidencia revisada cambió o es ambigua; vuelve a revisar el archivo'
          USING ERRCODE = '23514';
      END IF;
      v_huella := v_fila->'espejo_revisado_huella';
      IF v_huella IS NULL OR jsonb_typeof(v_huella) <> 'object'
         OR NOT (v_huella ?& ARRAY['cuenta_bancaria_id','hash_dedupe','pago_factura_id','fecha','cargo','abono']) THEN
        RAISE EXCEPTION 'LC_IMPORTACION_REVISION_INVALIDA: falta la huella del espejo revisado'
          USING ERRCODE = '22023';
      END IF;
    ELSE
      CONTINUE WHEN v_cuantos <> 1;
    END IF;
    SELECT * INTO v_mov FROM public.bbva_movimientos WHERE id = v_cand;
    IF v_revisado THEN
      IF v_mov.cuenta_bancaria_id IS DISTINCT FROM (v_huella->>'cuenta_bancaria_id')::uuid
         OR v_mov.hash_dedupe IS DISTINCT FROM v_huella->>'hash_dedupe'
         OR v_mov.pago_factura_id IS DISTINCT FROM (v_huella->>'pago_factura_id')::uuid
         OR v_mov.pago_factura_lote_id IS DISTINCT FROM (v_huella->>'pago_factura_lote_id')::uuid
         OR v_mov.pago_proveedor_lote_id IS DISTINCT FROM (v_huella->>'pago_proveedor_lote_id')::uuid
         OR (v_huella ? 'referencia' AND v_mov.referencia IS DISTINCT FROM v_huella->>'referencia')
         OR v_mov.fecha IS DISTINCT FROM (v_huella->>'fecha')::date
         OR v_mov.cargo IS DISTINCT FROM (v_huella->>'cargo')::numeric
         OR v_mov.abono IS DISTINCT FROM (v_huella->>'abono')::numeric THEN
        RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: el espejo ya no coincide con los datos revisados; vuelve a revisar el archivo'
          USING ERRCODE = '23514';
      END IF;
    END IF;
    v_usados := array_append(v_usados, v_cand);
    IF v_mov.pago_proveedor_id IS NOT NULL OR v_mov.pago_proveedor_lote_id IS NOT NULL THEN
      IF NOT v_revisado OR v_mov.pago_proveedor_id IS DISTINCT FROM (v_huella->>'pago_proveedor_id')::uuid
         OR v_mov.estado_conciliacion::text IS DISTINCT FROM v_huella->>'estado_conciliacion'
         OR v_mov.referencia IS DISTINCT FROM v_huella->>'referencia' THEN
        RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: revisa el egreso conciliado antes de importar'
          USING ERRCODE = '23514';
      END IF;
      v_egresos_duplicados := array_append(v_egresos_duplicados, v_hash);
      CONTINUE;
    END IF;
    v_planes := v_planes || jsonb_build_array(jsonb_build_object('id', v_cand, 'fila', v_fila));
  END LOOP;
  -- TODAS las precondiciones están comprobadas. Aplicar sólo IDs planificados
  -- sin buscar un candidato alternativo ni modificar el vínculo con el pago.
  FOR v_plan IN
    SELECT value FROM jsonb_array_elements(v_planes)
      WITH ORDINALITY AS planes(value, orden) ORDER BY orden
  LOOP
    v_fila := v_plan->'fila';
    v_cand := (v_plan->>'id')::uuid;
    UPDATE public.bbva_movimientos
       SET hash_dedupe = v_fila->>'hash_dedupe',
           origen = 'estado_cuenta',
           fecha = (v_fila->>'fecha')::date,
           concepto = COALESCE(NULLIF(v_fila->>'concepto', ''), concepto),
           referencia = COALESCE(NULLIF(v_fila->>'referencia', ''), referencia),
           saldo = COALESCE((v_fila->>'saldo')::numeric, saldo)
     WHERE id = v_cand AND organization_id = v_org
       AND cuenta_bancaria_id = p_cuenta_bancaria_id AND deleted_at IS NULL
       AND hash_dedupe LIKE 'cobro-%' AND (pago_factura_id IS NOT NULL OR pago_factura_lote_id IS NOT NULL);
    GET DIAGNOSTICS v_actualizados = ROW_COUNT;
    IF v_actualizados <> 1 THEN
      RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: no se pudo conservar el espejo revisado; vuelve a revisar el archivo'
        USING ERRCODE = '23514';
    END IF;
    v_absorbidos := v_absorbidos + 1;
    PERFORM public.registrar_bitacora(
      'tesoreria', 'absorber_espejo_cobro_importacion', v_cand,
      COALESCE(v_fila->>'concepto', ''),
      jsonb_build_object('hash_dedupe', v_fila->>'hash_dedupe',
                         'cuenta_bancaria_id', p_cuenta_bancaria_id),
      v_org, auth.uid()
    );
  END LOOP;
  RETURN jsonb_build_object('absorbidos', v_absorbidos, 'egresos_duplicados', v_egresos_duplicados);
END;
$$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.reversar_movimiento_cobro_rep_cancelado(p_pago_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_mov bbva_movimientos%ROWTYPE;
  v_motivo text := 'REP cancelado: el cobro se anuló';
  v_accion text;
  v_lote uuid;
  v_org uuid;
  v_es_espejo boolean;
BEGIN
  SELECT * INTO v_mov
    FROM bbva_movimientos
   WHERE pago_factura_id = p_pago_id
     AND deleted_at IS NULL
   ORDER BY importado_en NULLS LAST, id
   LIMIT 1;
  IF NOT FOUND THEN
    -- Cobro en lote: el movimiento espejo cuelga del lote.
    SELECT lote_id, organization_id INTO v_lote, v_org FROM public.pagos_factura WHERE id = p_pago_id;
    IF v_lote IS NULL THEN
      RETURN jsonb_build_object('reversado', false, 'motivo', 'sin_movimiento');
    END IF;
    RETURN public._revisar_lote_cobro(v_lote, v_org, p_pago_id, v_motivo);
  END IF;
  -- Espejo generado por el sistema => soft-delete.
  -- Las absorciones antiguas conservaban origen=sistema; la bitácora prueba que la fila fue leída del banco.
  v_es_espejo := v_mov.origen = 'sistema' AND NOT EXISTS (
    SELECT 1 FROM public.bitacora_actividad b WHERE b.organization_id = v_mov.organization_id
      AND b.entidad_id = v_mov.id AND b.accion = 'absorber_espejo_cobro_importacion'
      AND b.detalles->>'hash_dedupe' = v_mov.hash_dedupe
      AND b.detalles->>'cuenta_bancaria_id' = v_mov.cuenta_bancaria_id::text
  );
  IF v_es_espejo THEN
    UPDATE bbva_movimientos
       SET deleted_at = now(),
           deleted_by = auth.uid(),
           motivo_ignorar = v_motivo
     WHERE id = v_mov.id;
    v_accion := 'reversar_movimiento_cobro_rep_cancelado';
  ELSE
    -- Línea real del estado de cuenta: el dinero existe, sólo se desvincula.
    UPDATE bbva_movimientos
       SET origen = 'estado_cuenta', pago_factura_id = NULL,
           estado_conciliacion = 'Pendiente',
           conciliado_por = NULL, conciliado_at = NULL,
           motivo_ignorar = v_motivo
     WHERE id = v_mov.id;
    v_accion := 'desvincular_movimiento_cobro_rep_cancelado';
  END IF;
  PERFORM public.registrar_bitacora(
    'tesoreria',
    v_accion,
    v_mov.id,
    COALESCE(v_mov.concepto, ''),
    jsonb_build_object(
      'pago_factura_id', p_pago_id,
      'cuenta_bancaria_id', v_mov.cuenta_bancaria_id,
      'abono', v_mov.abono,
      'motivo', v_motivo,
      'origen', COALESCE(v_mov.origen, 'estado_cuenta')
    ),
    v_mov.organization_id,
    auth.uid()
  );
  RETURN jsonb_build_object('reversado', true, 'movimiento_id', v_mov.id, 'accion', v_accion);
END;
$$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.duplicar_embarque_completo(p_embarque_origen_id uuid, p_copias jsonb, p_request_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  origen embarques%ROWTYPE;
  copia jsonb;
  nuevo_id uuid;
  nuevo_expediente text;
  hijo record;
  hijo_id uuid;
  peso_principal numeric;
  volumen_principal numeric;
  piezas_principal integer;
  creados jsonb := '[]'::jsonb;
  v_resp jsonb;
  v_mapping jsonb;
BEGIN
  v_resp := public.idempotency_claim(p_request_id, 'duplicar_embarque_completo');
  IF v_resp IS NOT NULL THEN RETURN v_resp; END IF;
  SELECT * INTO origen FROM embarques WHERE id = p_embarque_origen_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Embarque origen no encontrado'; END IF;
  PERFORM public._assert_writer(origen.organization_id);
  IF NOT public.has_any_role_in_org(auth.uid(),
    ARRAY['admin','operador','contador']::public.app_role[], origen.organization_id) THEN
    RAISE EXCEPTION 'Permisos insuficientes' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_copias) IS DISTINCT FROM 'array' OR jsonb_array_length(p_copias) NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'Captura entre 1 y 5 copias.' USING ERRCODE = '23514';
  END IF;
  FOR copia IN SELECT * FROM jsonb_array_elements(p_copias)
  LOOP
    IF COALESCE(copia->>'num_contenedor', '') !~ '^[A-Z]{4}[0-9]{7}$' THEN
      RAISE EXCEPTION 'Captura un número de contenedor de cuatro letras y siete dígitos.' USING ERRCODE = '23514';
    END IF;
    nuevo_expediente := public.generar_expediente(origen.tipo::text);
    INSERT INTO embarques (
      expediente, estado, cliente_id, cliente_nombre, modo, tipo, incoterm,
      bl_master, bl_house, naviera, puerto_origen, puerto_destino,
      aeropuerto_origen, aeropuerto_destino, ciudad_origen, ciudad_destino,
      aerolinea, transportista, agente, shipper, consignatario,
      descripcion_mercancia, tipo_carga, tipo_servicio, operador,
      mawb, hawb, carta_porte, etd, eta,
      tipo_cambio_usd, tipo_cambio_eur,
      contenedor, tipo_contenedor, peso_kg, volumen_m3, piezas, organization_id
    ) VALUES (
      nuevo_expediente, 'Confirmado', origen.cliente_id, origen.cliente_nombre,
      origen.modo, origen.tipo, origen.incoterm,
      origen.bl_master, NULL, origen.naviera,
      origen.puerto_origen, origen.puerto_destino,
      origen.aeropuerto_origen, origen.aeropuerto_destino,
      origen.ciudad_origen, origen.ciudad_destino,
      origen.aerolinea, origen.transportista, origen.agente,
      origen.shipper, origen.consignatario,
      origen.descripcion_mercancia, origen.tipo_carga, origen.tipo_servicio,
      origen.operador, origen.mawb, origen.hawb, origen.carta_porte,
      origen.etd, origen.eta,
      origen.tipo_cambio_usd, origen.tipo_cambio_eur,
      NULLIF(copia->>'num_contenedor', ''), NULLIF(copia->>'tipo_contenedor', ''),
      (copia->>'peso_kg')::numeric, (copia->>'volumen_m3')::numeric, (copia->>'piezas')::int,
      origen.organization_id
    ) RETURNING id INTO nuevo_id;
    -- Los identificadores físicos del origen son únicos. La captura identifica
    -- al primer contenedor. Los demás se conservan como renglones por asignar.
    v_mapping := '{}'::jsonb;
    FOR hijo IN
      SELECT ec.*, row_number() OVER w AS posicion,
             sum(ec.peso_kg) OVER () AS peso_total,
             sum(ec.volumen_m3) OVER () AS volumen_total,
             sum(ec.piezas) OVER () AS piezas_total
      FROM public.embarque_contenedores ec
      WHERE ec.embarque_id = p_embarque_origen_id AND ec.deleted_at IS NULL
      WINDOW w AS (ORDER BY ec.orden, ec.created_at, ec.id)
      ORDER BY ec.orden, ec.created_at, ec.id
    LOOP
      IF hijo.posicion = 1 THEN
        peso_principal := (copia->>'peso_kg')::numeric - (hijo.peso_total - hijo.peso_kg);
        volumen_principal := (copia->>'volumen_m3')::numeric - (hijo.volumen_total - hijo.volumen_m3);
        piezas_principal := (copia->>'piezas')::integer - (hijo.piezas_total - hijo.piezas);
        IF least(peso_principal, volumen_principal, piezas_principal) < 0 THEN
          RAISE EXCEPTION 'Los totales de la copia deben cubrir las medidas de los contenedores secundarios.' USING ERRCODE = '23514';
        END IF;
      END IF;
      INSERT INTO public.embarque_contenedores (
        embarque_id, organization_id, numero_contenedor, tipo_contenedor,
        peso_kg, volumen_m3, piezas, orden
      ) VALUES (
        nuevo_id, origen.organization_id,
        CASE WHEN hijo.posicion = 1 THEN copia->>'num_contenedor' ELSE '' END,
        CASE WHEN hijo.posicion = 1 THEN copia->>'tipo_contenedor' ELSE hijo.tipo_contenedor END,
        CASE WHEN hijo.posicion = 1 THEN peso_principal ELSE hijo.peso_kg END,
        CASE WHEN hijo.posicion = 1 THEN volumen_principal ELSE hijo.volumen_m3 END,
        CASE WHEN hijo.posicion = 1 THEN piezas_principal ELSE hijo.piezas END,
        hijo.posicion
      ) RETURNING id INTO hijo_id;
      v_mapping := v_mapping || jsonb_build_object(hijo.id::text, hijo_id);
    END LOOP;
    IF v_mapping = '{}'::jsonb AND origen.modo = 'Marítimo' AND origen.tipo_servicio = 'FCL' THEN
      INSERT INTO public.embarque_contenedores (
        embarque_id, organization_id, numero_contenedor, tipo_contenedor, peso_kg, volumen_m3, piezas
      ) VALUES (nuevo_id, origen.organization_id, copia->>'num_contenedor', copia->>'tipo_contenedor',
                (copia->>'peso_kg')::numeric, (copia->>'volumen_m3')::numeric, (copia->>'piezas')::integer);
    END IF;
    INSERT INTO conceptos_venta (
      embarque_id, descripcion, cantidad, precio_unitario, moneda, total,
      organization_id, contenedor_id, aplica_iva, tipo_iva
    )
    SELECT
      nuevo_id, descripcion, cantidad, precio_unitario, moneda, total,
      origen.organization_id,
      CASE
        WHEN contenedor_id IS NOT NULL AND v_mapping ? contenedor_id::text
          THEN (v_mapping->>contenedor_id::text)::uuid
        ELSE NULL
      END,
      aplica_iva, tipo_iva
    FROM conceptos_venta
    WHERE embarque_id = p_embarque_origen_id AND deleted_at IS NULL;
    INSERT INTO conceptos_costo (
      embarque_id, concepto, proveedor_nombre, proveedor_id, moneda, monto,
      organization_id, contenedor_id
    )
    SELECT
      nuevo_id, concepto, proveedor_nombre, proveedor_id, moneda, monto,
      origen.organization_id,
      CASE
        WHEN contenedor_id IS NOT NULL AND v_mapping ? contenedor_id::text
          THEN (v_mapping->>contenedor_id::text)::uuid
        ELSE NULL
      END
    FROM conceptos_costo
    WHERE embarque_id = p_embarque_origen_id AND deleted_at IS NULL;
    INSERT INTO notas_embarque (embarque_id, contenido, tipo, organization_id)
    VALUES (nuevo_id, 'Embarque duplicado desde ' || origen.expediente, 'sistema', origen.organization_id);
    creados := creados || jsonb_build_object('id', nuevo_id, 'expediente', nuevo_expediente);
  END LOOP;
  PERFORM public.idempotency_store(p_request_id, creados);
  RETURN creados;
END;
$$;

CREATE OR REPLACE FUNCTION public.actualizar_embarque_completo(p_embarque_id uuid, p_embarque jsonb, p_conceptos_venta jsonb DEFAULT '[]'::jsonb, p_conceptos_costo jsonb DEFAULT '[]'::jsonb, p_request_id uuid DEFAULT NULL::uuid, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org_id uuid;
  v_resp jsonb;
  cv jsonb;
  cc jsonb;
  v_incoming_venta_ids uuid[];
  v_incoming_costo_ids uuid[];
  v_new_id uuid;
  v_current_updated_at timestamptz;
  v_embarque_actual public.embarques;
  v_cliente_nuevo uuid;
  v_plan_fiscal jsonb;
  v_confirmacion_fiscal jsonb := p_embarque->'revision_fiscal';
  v_revision_id uuid;
  v_lineas_guardadas jsonb;
  v_lineas_confirmadas jsonb;
  v_importes_antes jsonb;
  v_importes_despues jsonb;
  v_tc_usd numeric;
  v_tc_eur numeric;
BEGIN
  SELECT * INTO v_embarque_actual
    FROM embarques
   WHERE id = p_embarque_id
   FOR UPDATE;
  v_org_id := v_embarque_actual.organization_id;
  v_current_updated_at := v_embarque_actual.updated_at;
  v_cliente_nuevo := COALESCE(NULLIF(p_embarque->>'cliente_id','')::uuid, v_embarque_actual.cliente_id);
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'Embarque no encontrado'; END IF;
  PERFORM public._assert_writer(v_org_id);
  v_resp := public.idempotency_claim(p_request_id, 'actualizar_embarque_completo');
  IF v_resp IS NOT NULL THEN
    IF v_resp->>'embarque_id' IS DISTINCT FROM p_embarque_id::text THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    RETURN v_resp;
  END IF;
  IF p_expected_updated_at IS NOT NULL
     AND v_current_updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'LC_CONFLICTO_CONCURRENCIA: otro usuario modificó este embarque. Recarga y vuelve a intentar.'
      USING ERRCODE = '40001',
            HINT = json_build_object(
              'server_updated_at', v_current_updated_at,
              'client_expected_updated_at', p_expected_updated_at
            )::text;
  END IF;
  PERFORM public._assert_relaciones_embarque(
    v_org_id,
    v_cliente_nuevo,
    NULLIF(p_embarque->>'cotizacion_id','')::uuid,
    p_conceptos_costo
  );
  IF v_embarque_actual.estado NOT IN ('Borrador', 'Cotización') THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(lado, moneda, monto) ORDER BY lado, moneda, monto), '[]'::jsonb)
      INTO v_importes_antes
      FROM (
        SELECT 'venta' AS lado, moneda, total AS monto FROM public.conceptos_venta
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
        UNION ALL
        SELECT 'costo', moneda, monto FROM public.conceptos_costo
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
      ) importes;
  END IF;
  v_plan_fiscal := public._isr_plan_revision_embarque(p_embarque_id, v_cliente_nuevo, p_conceptos_venta);
  IF v_plan_fiscal IS NOT NULL OR v_confirmacion_fiscal IS NOT NULL THEN
    IF v_org_id IS DISTINCT FROM public.org_scope() OR NOT public.has_any_role_in_org_exact(auth.uid(),
      ARRAY['admin','admin_org','contador']::public.app_role[], v_org_id) THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_SIN_PERMISO' USING ERRCODE = '42501';
    END IF;
    IF v_plan_fiscal IS NULL OR v_embarque_actual.deleted_at IS NOT NULL OR p_expected_updated_at IS NULL
      OR v_confirmacion_fiscal->>'huella' IS DISTINCT FROM v_plan_fiscal->>'huella'
      OR length(btrim(COALESCE(v_confirmacion_fiscal->>'motivo', ''))) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.embarque_revisiones_fiscales (organization_id, embarque_id, actor_id, transaccion,
      motivo, snapshot_anterior, snapshot_nuevo, conceptos_anteriores)
    VALUES (v_org_id, p_embarque_id, auth.uid(), txid_current(), btrim(v_confirmacion_fiscal->>'motivo'),
      v_plan_fiscal->'antes', v_plan_fiscal->'despues', v_plan_fiscal->'conceptos_anteriores')
    RETURNING id INTO v_revision_id;
  END IF;
  IF NULLIF(p_embarque->>'tarifa_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    WHERE t.id = (p_embarque->>'tarifa_id')::uuid AND t.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_TARIFA_INVALIDA: la tarifa no pertenece a tu organización'
      USING ERRCODE = 'P0001';
  END IF;
  UPDATE embarques SET
    cliente_id = COALESCE((p_embarque->>'cliente_id')::uuid, cliente_id),
    cliente_nombre = COALESCE(p_embarque->>'cliente_nombre', cliente_nombre),
    modo = COALESCE((p_embarque->>'modo')::modo_transporte, modo),
    tipo = COALESCE((p_embarque->>'tipo')::tipo_operacion, tipo),
    incoterm = COALESCE((p_embarque->>'incoterm')::incoterm, incoterm),
    bl_master = CASE WHEN p_embarque ? 'bl_master' THEN p_embarque->>'bl_master' ELSE bl_master END,
    bl_house = CASE WHEN p_embarque ? 'bl_house' THEN p_embarque->>'bl_house' ELSE bl_house END,
    naviera = CASE WHEN p_embarque ? 'naviera' THEN p_embarque->>'naviera' ELSE naviera END,
    naviera_id = CASE WHEN p_embarque ? 'naviera_id' THEN NULLIF(p_embarque->>'naviera_id','')::uuid ELSE naviera_id END,
    puerto_origen = CASE WHEN p_embarque ? 'puerto_origen' THEN p_embarque->>'puerto_origen' ELSE puerto_origen END,
    puerto_destino = CASE WHEN p_embarque ? 'puerto_destino' THEN p_embarque->>'puerto_destino' ELSE puerto_destino END,
    aeropuerto_origen = CASE WHEN p_embarque ? 'aeropuerto_origen' THEN p_embarque->>'aeropuerto_origen' ELSE aeropuerto_origen END,
    aeropuerto_destino = CASE WHEN p_embarque ? 'aeropuerto_destino' THEN p_embarque->>'aeropuerto_destino' ELSE aeropuerto_destino END,
    ciudad_origen = CASE WHEN p_embarque ? 'ciudad_origen' THEN p_embarque->>'ciudad_origen' ELSE ciudad_origen END,
    ciudad_destino = CASE WHEN p_embarque ? 'ciudad_destino' THEN p_embarque->>'ciudad_destino' ELSE ciudad_destino END,
    aerolinea = CASE WHEN p_embarque ? 'aerolinea' THEN p_embarque->>'aerolinea' ELSE aerolinea END,
    transportista = CASE WHEN p_embarque ? 'transportista' THEN p_embarque->>'transportista' ELSE transportista END,
    agente = CASE WHEN p_embarque ? 'agente' THEN p_embarque->>'agente' ELSE agente END,
    agente_id = CASE WHEN p_embarque ? 'agente_id' THEN NULLIF(p_embarque->>'agente_id','')::uuid ELSE agente_id END,
    shipper = COALESCE(p_embarque->>'shipper', shipper),
    consignatario = COALESCE(p_embarque->>'consignatario', consignatario),
    descripcion_mercancia = COALESCE(p_embarque->>'descripcion_mercancia', descripcion_mercancia),
    tipo_carga = COALESCE(p_embarque->>'tipo_carga', tipo_carga),
    tipo_servicio = CASE WHEN p_embarque ? 'tipo_servicio' THEN (p_embarque->>'tipo_servicio')::tipo_servicio_maritimo ELSE tipo_servicio END,
    operador = COALESCE(p_embarque->>'operador', operador),
    contenedor = CASE WHEN p_embarque ? 'contenedor' THEN p_embarque->>'contenedor' ELSE contenedor END,
    tipo_contenedor = CASE WHEN p_embarque ? 'tipo_contenedor' THEN p_embarque->>'tipo_contenedor' ELSE tipo_contenedor END,
    peso_kg = COALESCE((p_embarque->>'peso_kg')::numeric, peso_kg),
    volumen_m3 = COALESCE((p_embarque->>'volumen_m3')::numeric, volumen_m3),
    piezas = COALESCE((p_embarque->>'piezas')::int, piezas),
    mawb = CASE WHEN p_embarque ? 'mawb' THEN p_embarque->>'mawb' ELSE mawb END,
    hawb = CASE WHEN p_embarque ? 'hawb' THEN p_embarque->>'hawb' ELSE hawb END,
    carta_porte = CASE WHEN p_embarque ? 'carta_porte' THEN p_embarque->>'carta_porte' ELSE carta_porte END,
    etd = CASE WHEN p_embarque ? 'etd' THEN (p_embarque->>'etd')::date ELSE etd END,
    eta = CASE WHEN p_embarque ? 'eta' THEN (p_embarque->>'eta')::date ELSE eta END,
    tipo_cambio_usd = COALESCE(NULLIF(NULLIF(p_embarque->>'tipo_cambio_usd','')::numeric, 0), tipo_cambio_usd),
    tipo_cambio_eur = COALESCE(NULLIF(NULLIF(p_embarque->>'tipo_cambio_eur','')::numeric, 0), tipo_cambio_eur),
    msds_archivo = CASE WHEN p_embarque ? 'msds_archivo' THEN p_embarque->>'msds_archivo' ELSE msds_archivo END,
    tarifa_id = CASE WHEN p_embarque ? 'tarifa_id' THEN NULLIF(p_embarque->>'tarifa_id', '')::uuid ELSE tarifa_id END,
    carta_garantia = CASE WHEN p_embarque ? 'carta_garantia' THEN COALESCE((p_embarque->>'carta_garantia')::boolean, false) ELSE carta_garantia END,
    dias_libres_destino = CASE WHEN p_embarque ? 'dias_libres_destino' THEN COALESCE((p_embarque->>'dias_libres_destino')::integer, 0) ELSE dias_libres_destino END,
    dias_almacenaje = CASE WHEN p_embarque ? 'dias_almacenaje' THEN COALESCE((p_embarque->>'dias_almacenaje')::integer, 0) ELSE dias_almacenaje END,
    seguro = CASE WHEN p_embarque ? 'seguro' THEN COALESCE((p_embarque->>'seguro')::boolean, false) ELSE seguro END,
    valor_seguro_usd = CASE WHEN p_embarque ? 'valor_seguro_usd' THEN NULLIF(p_embarque->>'valor_seguro_usd', '')::numeric ELSE valor_seguro_usd END,
    notas = CASE WHEN p_embarque ? 'notas' THEN NULLIF(p_embarque->>'notas', '') ELSE notas END,
    updated_at = now()
  WHERE id = p_embarque_id;
  v_incoming_venta_ids := ARRAY(
    SELECT (elem->>'id')::uuid
      FROM jsonb_array_elements(p_conceptos_venta) elem
     WHERE elem ? 'id' AND elem->>'id' IS NOT NULL AND elem->>'id' <> ''
  );
  FOR cv IN SELECT * FROM jsonb_array_elements(p_conceptos_venta) LOOP
    IF COALESCE((cv->>'tasa_ret_iva')::numeric, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_ISR_RETENCION_NO_SOPORTADA' USING ERRCODE = '22023';
    END IF;
    IF cv ? 'id' AND cv->>'id' IS NOT NULL AND cv->>'id' <> '' THEN
      IF cv ? 'cotizacion_concepto_origen_id' AND EXISTS (
        SELECT 1 FROM public.conceptos_venta c
         WHERE c.id = (cv->>'id')::uuid AND c.embarque_id = p_embarque_id
           AND c.cotizacion_concepto_origen_id IS DISTINCT FROM cv->>'cotizacion_concepto_origen_id'
      ) THEN
        RAISE EXCEPTION 'LC_ISR_LINAJE_INVALIDO' USING ERRCODE = '23514';
      END IF;
      -- El trigger conserva el vínculo y calcula el ISR con los datos vigentes.
      UPDATE conceptos_venta SET
        descripcion = COALESCE(cv->>'descripcion', descripcion),
        cantidad = COALESCE((cv->>'cantidad')::numeric, cantidad),
        precio_unitario = COALESCE((cv->>'precio_unitario')::numeric, precio_unitario),
        moneda = COALESCE((cv->>'moneda')::moneda, moneda),
        total = COALESCE((cv->>'total')::numeric, total),
        aplica_iva = COALESCE((cv->>'aplica_iva')::boolean, aplica_iva),
        -- C22 (v13.823.380): una línea exenta jamás conserva tasa > 0, ni
        -- cuando el payload omite la tasa ni cuando arrastra una legacy (0.16).
        -- La columna es NOT NULL, así que la convención es 0, no NULL.
        -- C28 (v13.823.381): reactivar el IVA de una línea antes exenta dejaba
        -- tasa 0 (línea gravada sin IVA). Orden: tasa positiva enviada →
        -- tasa positiva previa → fallback canónico 0.16.
        tasa_iva_aplicada = CASE
          WHEN COALESCE((cv->>'aplica_iva')::boolean, aplica_iva) = false THEN 0
          ELSE COALESCE(
            NULLIF((cv->>'tasa_iva_aplicada')::numeric, 0),
            NULLIF(tasa_iva_aplicada, 0),
            0.16)
        END,
        tipo_iva = CASE
          WHEN cv ? 'tipo_iva' THEN NULLIF(cv->>'tipo_iva', '')
          ELSE tipo_iva
        END
      WHERE id = (cv->>'id')::uuid
        AND embarque_id = p_embarque_id
        AND deleted_at IS NULL
        AND estado_facturacion IN ('pendiente', 'en_proforma');
    ELSE
      INSERT INTO conceptos_venta (
        embarque_id, descripcion, cantidad, precio_unitario, moneda, total, contenedor_id,
        aplica_iva, tasa_iva_aplicada, tipo_iva, organization_id
      ) VALUES (
        p_embarque_id,
        cv->>'descripcion',
        COALESCE((cv->>'cantidad')::numeric, 1),
        COALESCE((cv->>'precio_unitario')::numeric, 0),
        COALESCE((cv->>'moneda')::moneda, 'MXN'::moneda),
        COALESCE((cv->>'total')::numeric, 0),
        NULLIF(cv->>'contenedor_id','')::uuid,
        COALESCE((cv->>'aplica_iva')::boolean, false),
        -- C22: alta coherente — exento => 0; gravado => tasa explícita o el
        -- fallback canónico vigente (0.16).
        CASE
          WHEN COALESCE((cv->>'aplica_iva')::boolean, false) = false THEN 0
          ELSE COALESCE(NULLIF((cv->>'tasa_iva_aplicada')::numeric, 0), 0.16)
        END,
        NULLIF(cv->>'tipo_iva', ''),
        v_org_id
      )
      RETURNING id INTO v_new_id;
      v_incoming_venta_ids := array_append(v_incoming_venta_ids, v_new_id);
    END IF;
  END LOOP;
  UPDATE conceptos_venta
     SET deleted_at = now()
   WHERE embarque_id = p_embarque_id
     AND deleted_at IS NULL
     AND estado_facturacion = 'pendiente'
     AND NOT (id = ANY(v_incoming_venta_ids));
  IF v_revision_id IS NOT NULL THEN
    -- Reconcile the approved fiscal inputs with the exact data saved by the normal writer.
    SELECT COALESCE(jsonb_agg(datos ORDER BY datos), '[]') INTO v_lineas_guardadas
    FROM (SELECT public._isr_base_revision_venta(to_jsonb(c)) ||
        jsonb_build_object('evaluacion_fiscal', c.evaluacion_fiscal) datos
      FROM public.conceptos_venta c WHERE c.embarque_id = p_embarque_id AND c.deleted_at IS NULL) guardadas;
    SELECT COALESCE(jsonb_agg(datos ORDER BY datos), '[]') INTO v_lineas_confirmadas
    FROM (SELECT public._isr_base_revision_venta(l) || jsonb_build_object('evaluacion_fiscal', l->'evaluacion_fiscal') datos
      FROM jsonb_array_elements(v_plan_fiscal->'conceptos_nuevos') l) confirmadas;
    IF v_lineas_guardadas IS DISTINCT FROM v_lineas_confirmadas THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    UPDATE public.embarque_revisiones_fiscales SET aplicada_at = clock_timestamp() WHERE id = v_revision_id;
  END IF;
  v_incoming_costo_ids := ARRAY(
    SELECT (elem->>'id')::uuid
      FROM jsonb_array_elements(p_conceptos_costo) elem
     WHERE elem ? 'id' AND elem->>'id' IS NOT NULL AND elem->>'id' <> ''
  );
  FOR cc IN SELECT * FROM jsonb_array_elements(p_conceptos_costo) LOOP
    IF cc ? 'id' AND cc->>'id' IS NOT NULL AND cc->>'id' <> '' THEN
      UPDATE conceptos_costo SET
        concepto = COALESCE(cc->>'concepto', concepto),
        proveedor_nombre = CASE
          WHEN cc ? 'proveedor_nombre' AND COALESCE(btrim(cc->>'proveedor_nombre'), '') <> ''
            THEN cc->>'proveedor_nombre'
          ELSE proveedor_nombre
        END,
        proveedor_id = CASE
          WHEN cc ? 'proveedor_id' AND cc->>'proveedor_id' IS NOT NULL AND cc->>'proveedor_id' <> ''
            THEN (cc->>'proveedor_id')::uuid
          ELSE proveedor_id
        END,
        moneda = COALESCE((cc->>'moneda')::moneda, moneda),
        monto = COALESCE((cc->>'monto')::numeric, monto)
      WHERE id = (cc->>'id')::uuid
        AND embarque_id = p_embarque_id
        AND COALESCE(estado_liquidacion, 'Pendiente') <> 'Pagado';
    ELSE
      INSERT INTO conceptos_costo (
        embarque_id, concepto, proveedor_id, proveedor_nombre, moneda, monto, contenedor_id, organization_id
      ) VALUES (
        p_embarque_id,
        cc->>'concepto',
        NULLIF(cc->>'proveedor_id','')::uuid,
        COALESCE(cc->>'proveedor_nombre',''),
        COALESCE((cc->>'moneda')::moneda, 'MXN'::moneda),
        COALESCE((cc->>'monto')::numeric, 0),
        NULLIF(cc->>'contenedor_id','')::uuid,
        v_org_id
      )
      RETURNING id INTO v_new_id;
      v_incoming_costo_ids := array_append(v_incoming_costo_ids, v_new_id);
    END IF;
  END LOOP;
  UPDATE conceptos_costo
     SET deleted_at = now()
   WHERE embarque_id = p_embarque_id
     AND deleted_at IS NULL
     AND COALESCE(estado_liquidacion, 'Pendiente') <> 'Pagado'
     AND NOT EXISTS (
       SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        WHERE pfc.concepto_costo_id = conceptos_costo.id
     )
     AND NOT (id = ANY(v_incoming_costo_ids));
  IF v_importes_antes IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(lado, moneda, monto) ORDER BY lado, moneda, monto), '[]'::jsonb)
      INTO v_importes_despues
      FROM (
        SELECT 'venta' AS lado, moneda, total AS monto FROM public.conceptos_venta
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
        UNION ALL
        SELECT 'costo', moneda, monto FROM public.conceptos_costo
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
      ) importes;
    SELECT tipo_cambio_usd, tipo_cambio_eur INTO v_tc_usd, v_tc_eur FROM public.embarques WHERE id = p_embarque_id;
    IF (v_importes_antes IS DISTINCT FROM v_importes_despues
        OR v_tc_usd IS DISTINCT FROM v_embarque_actual.tipo_cambio_usd
        OR v_tc_eur IS DISTINCT FROM v_embarque_actual.tipo_cambio_eur)
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_importes_despues) fila
         WHERE (fila->>1 <> 'USD' AND NOT (COALESCE(v_tc_usd, 0) > 0 AND v_tc_usd < 'Infinity'::numeric))
            OR (fila->>1 = 'EUR' AND NOT (COALESCE(v_tc_eur, 0) > 0 AND v_tc_eur < 'Infinity'::numeric))
       ) THEN
      RAISE EXCEPTION 'LC_MARGEN_TC_REQUERIDO: captura los tipos de cambio para calcular el margen.'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  v_resp := jsonb_build_object('ok', true, 'embarque_id', p_embarque_id);
  PERFORM public.idempotency_store(p_request_id, v_resp);
  RETURN v_resp;
END;
$$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.auditoria_embarques_org(p_organization_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_result jsonb;
  v_margen_min_pct numeric;
  v_dias_prof_venc int;
  v_dias_huerfano int;
  v_dias_borrador_abandonado int;
  v_dias_cxc_vencida int;
  v_dias_cxp_captura int;
  v_dias_cxp_vencida int;
  v_fecha_corte_facturacion constant date := DATE '2026-04-01';
BEGIN
  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'p_organization_id es obligatorio';
  END IF;
  PERFORM public._assert_internal_reader(p_organization_id);
  SELECT u.margen_min_pct, u.dias_prof_venc, u.dias_huerfano,
         u.dias_borrador_abandonado, u.dias_cxc_vencida,
         u.dias_cxp_captura, u.dias_cxp_vencida
    INTO v_margen_min_pct, v_dias_prof_venc, v_dias_huerfano,
         v_dias_borrador_abandonado, v_dias_cxc_vencida,
         v_dias_cxp_captura, v_dias_cxp_vencida
    FROM public._audit_embarques_umbrales(p_organization_id) u;
  WITH
  emb AS (
    SELECT id, expediente, cliente_nombre, modo, estado, etd, eta,
           fecha_llegada_real, tipo_servicio, tipo_carga, operador,
           tipo_cambio_usd, tipo_cambio_eur, fecha_creacion
    FROM embarques
    WHERE estado <> 'Cancelado'
      AND deleted_at IS NULL
      AND organization_id = p_organization_id
  ),
  docs_existentes AS (
    SELECT embarque_id, nombre,
           bool_or(archivo IS NOT NULL OR estado = 'No aplica') AS satisfecho
    FROM documentos_embarque
    WHERE embarque_id IN (SELECT id FROM emb) AND deleted_at IS NULL
    GROUP BY embarque_id, nombre
  ),
  exigidos AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           d.doc_nombre
    FROM emb e
    CROSS JOIN LATERAL unnest(
      public._docs_requeridos_por_estado(e.modo::text, e.estado::text)
    ) AS d(doc_nombre)
  ),
  hall_docs_faltantes AS (
    SELECT jsonb_build_object(
      'embarque_id', x.embarque_id, 'expediente', x.expediente,
      'cliente_nombre', x.cliente_nombre, 'modo', x.modo::text, 'estado', x.estado::text, 'eta', x.eta,
      'regla', 'docs_faltantes', 'severidad', 'critico',
      'detalle', 'Documentos faltantes para estado ' || x.estado::text || ': ' || string_agg(x.doc_nombre, ', '),
      'documentos_faltantes', to_jsonb(array_agg(x.doc_nombre))
    ) AS h
    FROM exigidos x
    LEFT JOIN docs_existentes de
      ON de.embarque_id = x.embarque_id AND de.nombre = x.doc_nombre
    WHERE COALESCE(de.satisfecho, false) = false
    GROUP BY x.embarque_id, x.expediente, x.cliente_nombre, x.modo, x.estado, x.eta
  ),
  hall_docs_pendientes AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'docs_pendientes_avanzado', 'severidad', 'alto',
      'detalle', 'Documentos en estado Pendiente: ' || string_agg(d.nombre, ', '),
      'documentos_faltantes', to_jsonb(array_agg(d.nombre))
    ) AS h
    FROM emb e
    JOIN documentos_embarque d ON d.embarque_id = e.id AND d.deleted_at IS NULL
    WHERE e.estado IN ('En Aduana','Llegada','Arribo','Entregado','Cerrado')
      AND d.estado = 'Pendiente'
      AND d.nombre = ANY(public._docs_requeridos_por_estado(e.modo::text, e.estado::text))
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  hall_fechas AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'fechas', 'severidad', 'alto',
      'detalle', e.detalle,
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM (
      SELECT e.*, CASE
          WHEN e.estado = 'En Tránsito' AND e.etd IS NULL THEN 'Embarque En Tránsito sin ETD'
          WHEN e.estado = 'En Tránsito' AND e.eta IS NULL THEN 'Embarque En Tránsito sin ETA'
          WHEN e.estado = 'Entregado' AND e.fecha_llegada_real IS NULL
            THEN 'Embarque ' || e.estado::text || ' sin fecha de llegada real'
        END AS detalle
      FROM emb e
    ) e
    WHERE detalle IS NOT NULL
  ),
  hall_ventas AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'ventas_sin_facturar', 'severidad', 'critico',
      'detalle', COUNT(cv.id) || ' concepto(s) de venta pendientes de facturar (' || to_char(SUM(cv.total),'FM999,999,990.00') || ' ' || COALESCE(MAX(cv.moneda::text),'MXN') || ')',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM emb e
    JOIN conceptos_venta cv ON cv.embarque_id = e.id AND cv.deleted_at IS NULL
    WHERE e.estado IN ('Entregado','Cerrado')
      AND cv.estado_facturacion = 'pendiente'
      AND (e.etd IS NULL OR e.etd >= v_fecha_corte_facturacion)
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  -- M-10 (auditoría v14): total de la línea que no cuadra con cantidad x precio.
  -- Detecta ediciones manuales del total sin recalcular (o al revés).
  ventas_descuadradas AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           COUNT(*) AS n_lineas,
           SUM(ABS(cv.total - ROUND(cv.cantidad * cv.precio_unitario, 2))) AS dif_total,
           MAX(cv.moneda::text) AS moneda
    FROM emb e
    JOIN conceptos_venta cv ON cv.embarque_id = e.id AND cv.deleted_at IS NULL
    WHERE ABS(cv.total - ROUND(cv.cantidad * cv.precio_unitario, 2)) > 0.02
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  hall_venta_descuadrada AS (
    SELECT jsonb_build_object(
      'embarque_id', vd.embarque_id, 'expediente', vd.expediente,
      'cliente_nombre', vd.cliente_nombre, 'modo', vd.modo::text, 'estado', vd.estado::text, 'eta', vd.eta,
      'regla', 'venta_total_descuadrado', 'severidad', 'alto',
      'detalle', vd.n_lineas || ' concepto(s) de venta con total distinto a cantidad x precio (diferencia '
        || to_char(vd.dif_total,'FM999,999,990.00') || ' ' || COALESCE(vd.moneda,'MXN') || ')',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM ventas_descuadradas vd
  ),
  contenedores_descuadrados AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           COUNT(ec.id) AS n_cont,
           ABS(COALESCE(e.peso_kg, 0) - COALESCE(SUM(ec.peso_kg), 0)) AS dif_peso,
           ABS(COALESCE(e.piezas, 0) - COALESCE(SUM(ec.piezas), 0)) AS dif_piezas
    FROM embarques e
    JOIN embarque_contenedores ec ON ec.embarque_id = e.id AND ec.deleted_at IS NULL
    WHERE e.organization_id = p_organization_id
      AND e.deleted_at IS NULL
      AND e.estado <> 'Cancelado'
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta, e.peso_kg, e.piezas
    HAVING (COALESCE(e.peso_kg, 0) > 0 AND COALESCE(SUM(ec.peso_kg), 0) > 0
            AND ABS(COALESCE(e.peso_kg, 0) - SUM(ec.peso_kg)) > GREATEST(1, COALESCE(e.peso_kg, 0) * 0.01))
        OR (COALESCE(e.piezas, 0) > 0 AND COALESCE(SUM(ec.piezas), 0) > 0
            AND COALESCE(e.piezas, 0) <> SUM(ec.piezas))
  ),
  hall_contenedores_descuadrados AS (
    SELECT jsonb_build_object(
      'embarque_id', cd.embarque_id, 'expediente', cd.expediente,
      'cliente_nombre', cd.cliente_nombre, 'modo', cd.modo::text,
      'estado', cd.estado::text, 'eta', cd.eta,
      'regla', 'contenedores_totales_descuadrados', 'severidad', 'medio',
      'detalle', 'Los totales del embarque no cuadran con la suma de sus ' || cd.n_cont
        || ' contenedor(es): diferencia de ' || to_char(cd.dif_peso, 'FM999,999,990.00')
        || ' kg y ' || cd.dif_piezas || ' pieza(s)',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM contenedores_descuadrados cd
  ),
  emb_sin_tc AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           bool_or(cv.moneda::text = 'USD') AS tiene_usd_venta,
           bool_or(cv.moneda::text = 'EUR') AS tiene_eur_venta
    FROM emb e
    JOIN conceptos_venta cv ON cv.embarque_id = e.id AND cv.deleted_at IS NULL
    WHERE cv.moneda::text IN ('USD','EUR')
      AND public.a_mxn(cv.total, cv.moneda::text, e.tipo_cambio_usd, e.tipo_cambio_eur) IS NULL
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  emb_sin_tc_costo AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           bool_or(cc.moneda::text = 'USD') AS tiene_usd_costo,
           bool_or(cc.moneda::text = 'EUR') AS tiene_eur_costo
    FROM emb e
    JOIN conceptos_costo cc ON cc.embarque_id = e.id AND cc.deleted_at IS NULL
    WHERE cc.moneda::text IN ('USD','EUR')
      AND public.a_mxn(cc.monto, cc.moneda::text, e.tipo_cambio_usd, e.tipo_cambio_eur) IS NULL
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  emb_falta_tc AS (
    SELECT COALESCE(v.embarque_id, c.embarque_id) AS embarque_id,
           COALESCE(v.expediente, c.expediente) AS expediente,
           COALESCE(v.cliente_nombre, c.cliente_nombre) AS cliente_nombre,
           COALESCE(v.modo, c.modo) AS modo,
           COALESCE(v.estado, c.estado) AS estado,
           COALESCE(v.eta, c.eta) AS eta,
           COALESCE(v.tiene_usd_venta, false) OR COALESCE(c.tiene_usd_costo, false) AS falta_usd,
           COALESCE(v.tiene_eur_venta, false) OR COALESCE(c.tiene_eur_costo, false) AS falta_eur
    FROM emb_sin_tc v
    FULL OUTER JOIN emb_sin_tc_costo c ON c.embarque_id = v.embarque_id
  ),
  hall_tipo_cambio_faltante AS (
    SELECT jsonb_build_object(
      'embarque_id', f.embarque_id, 'expediente', f.expediente,
      'cliente_nombre', f.cliente_nombre, 'modo', f.modo::text, 'estado', f.estado::text, 'eta', f.eta,
      'regla', 'tipo_cambio_faltante', 'severidad', 'medio',
      'detalle', 'Embarque tiene conceptos en ' ||
        CASE
          WHEN f.falta_usd AND f.falta_eur THEN 'USD y EUR'
          WHEN f.falta_usd THEN 'USD'
          ELSE 'EUR'
        END || ' sin tipo de cambio capturado; el margen no se calcula hasta corregir.',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM emb_falta_tc f
  ),
  -- M-8 (auditoría v14): la conversión usa la función canónica public.a_mxn
  -- (misma convención MXN por 1 USD / 1 EUR que el resto del sistema). Sin TC
  -- devuelve NULL: la línea no suma y `tc_incompleto` silencia las alertas de
  -- margen (nunca se inventa paridad 1:1).
  ventas_mxn AS (
    SELECT cv.embarque_id,
           SUM(public.a_mxn(cv.total, cv.moneda::text, e.tipo_cambio_usd, e.tipo_cambio_eur)) AS total_mxn,
           COUNT(*) AS n,
           bool_or(public.a_mxn(cv.total, cv.moneda::text, e.tipo_cambio_usd, e.tipo_cambio_eur) IS NULL) AS tc_incompleto
    FROM conceptos_venta cv
    JOIN emb e ON e.id = cv.embarque_id
    WHERE cv.deleted_at IS NULL
    GROUP BY cv.embarque_id
  ),
  costos_mxn AS (
    SELECT cc.embarque_id,
           SUM(public.a_mxn(cc.monto, cc.moneda::text, e.tipo_cambio_usd, e.tipo_cambio_eur)) AS total_mxn,
           COUNT(*) AS n,
           bool_or(public.a_mxn(cc.monto, cc.moneda::text, e.tipo_cambio_usd, e.tipo_cambio_eur) IS NULL) AS tc_incompleto
    FROM conceptos_costo cc
    JOIN emb e ON e.id = cc.embarque_id
    WHERE cc.deleted_at IS NULL
    GROUP BY cc.embarque_id
  ),
  margenes AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo::text AS modo,
           e.estado::text AS estado, e.eta,
           COALESCE(v.total_mxn, 0) AS venta_mxn,
           COALESCE(c.total_mxn, 0) AS costo_mxn,
           COALESCE(v.total_mxn, 0) - COALESCE(c.total_mxn, 0) AS utilidad_mxn,
           CASE WHEN COALESCE(v.total_mxn, 0) = 0 THEN NULL
                ELSE ((COALESCE(v.total_mxn,0) - COALESCE(c.total_mxn,0)) / v.total_mxn) * 100
           END AS margen_pct,
           COALESCE(v.n, 0) AS n_ventas,
           COALESCE(c.n, 0) AS n_costos,
           COALESCE(v.tc_incompleto, false) OR COALESCE(c.tc_incompleto, false) AS tc_incompleto
    FROM emb e
    LEFT JOIN ventas_mxn v ON v.embarque_id = e.id
    LEFT JOIN costos_mxn c ON c.embarque_id = e.id
    WHERE e.estado IN ('Entregado','Cerrado','En Proceso','Llegada','Arribo')
  ),
  hall_margen_neg AS (
    SELECT jsonb_build_object(
      'embarque_id', m.embarque_id, 'expediente', m.expediente,
      'cliente_nombre', m.cliente_nombre, 'modo', m.modo, 'estado', m.estado, 'eta', m.eta,
      'regla', 'margen_negativo', 'severidad', 'critico',
      'detalle', 'Margen negativo: ' || to_char(m.utilidad_mxn,'FM999,999,990.00') || ' MXN',
      'monto_mxn', m.utilidad_mxn,
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM margenes m
    WHERE m.utilidad_mxn < 0
      AND NOT m.tc_incompleto
  ),
  hall_margen_bajo AS (
    SELECT jsonb_build_object(
      'embarque_id', m.embarque_id, 'expediente', m.expediente,
      'cliente_nombre', m.cliente_nombre, 'modo', m.modo, 'estado', m.estado, 'eta', m.eta,
      'regla', 'margen_bajo', 'severidad', 'medio',
      'detalle', 'Margen ' || to_char(m.margen_pct,'FM990.0') || '% por debajo del mínimo (' || v_margen_min_pct || '%)',
      'monto_mxn', m.utilidad_mxn,
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM margenes m
    WHERE m.margen_pct IS NOT NULL
      AND m.margen_pct >= 0
      AND m.margen_pct < v_margen_min_pct
      AND NOT m.tc_incompleto
  ),
  hall_venta_sin_costo AS (
    SELECT jsonb_build_object(
      'embarque_id', m.embarque_id, 'expediente', m.expediente,
      'cliente_nombre', m.cliente_nombre, 'modo', m.modo, 'estado', m.estado, 'eta', m.eta,
      'regla', 'venta_sin_costo', 'severidad', 'alto',
      'detalle', 'Embarque tiene ventas pero ningún costo registrado',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM margenes m
    WHERE m.n_ventas > 0 AND m.n_costos = 0
  ),
  hall_costo_sin_venta AS (
    SELECT jsonb_build_object(
      'embarque_id', m.embarque_id, 'expediente', m.expediente,
      'cliente_nombre', m.cliente_nombre, 'modo', m.modo, 'estado', m.estado, 'eta', m.eta,
      'regla', 'costo_sin_venta', 'severidad', 'alto',
      'detalle', 'Embarque tiene costos pero ninguna venta registrada',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM margenes m
    WHERE m.n_costos > 0 AND m.n_ventas = 0
  ),
  proforma_pend AS (
    SELECT p.embarque_id, p.id AS proforma_id, p.numero, p.created_at,
           CASE WHEN p.total_usd = 0 THEN p.total_mxn
                ELSE p.total_mxn + public.a_mxn(p.total_usd, 'USD', e.tipo_cambio_usd, e.tipo_cambio_eur)
            END AS monto_mxn
    FROM proformas p
    JOIN emb e ON e.id = p.embarque_id
    WHERE p.organization_id = p_organization_id
      AND p.deleted_at IS NULL
      AND p.estado_proforma = 'pendiente'
      AND COALESCE(p.estado_aprobacion, 'aprobada') <> 'borrador'
      AND (p.total_mxn > 0 OR p.total_usd > 0)
      AND p.consolidada_en IS NULL
      AND (EXISTS (
        SELECT 1 FROM conceptos_venta cv
        WHERE cv.proforma_id = p.id AND cv.deleted_at IS NULL
      ) OR EXISTS (
        SELECT 1 FROM proforma_conceptos_consolidados pc
        WHERE pc.proforma_id = p.id AND pc.organization_id = p_organization_id
      ))
      AND p.created_at < (now() - (v_dias_prof_venc || ' days')::interval)
  ),
  hall_proforma_vencida AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'proforma_vencida', 'severidad', 'alto',
      'detalle', 'Proforma ' || pp.numero || ' lleva más de ' || v_dias_prof_venc || ' días sin facturar'
        || CASE WHEN pp.monto_mxn IS NULL THEN '. Falta tipo de cambio para valuar el saldo.' ELSE '' END,
      'monto_mxn', pp.monto_mxn,
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM emb e
    JOIN proforma_pend pp ON pp.embarque_id = e.id
  ),
  proforma_borrador AS (
    SELECT p.embarque_id, p.id AS proforma_id, p.numero, p.created_at,
           EXTRACT(DAY FROM (now() - p.created_at))::int AS dias
    FROM proformas p
    WHERE p.embarque_id IN (SELECT id FROM emb)
      AND p.deleted_at IS NULL
      AND p.estado_proforma = 'pendiente'
      AND COALESCE(p.estado_aprobacion, 'aprobada') = 'borrador'
      AND p.created_at < (now() - (v_dias_borrador_abandonado || ' days')::interval)
      AND (
        COALESCE(p.total_mxn, 0) = 0
        OR NOT EXISTS (
          SELECT 1 FROM conceptos_venta cv
          WHERE cv.proforma_id = p.id AND cv.deleted_at IS NULL
        )
      )
  ),
  hall_borrador_abandonado AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'proforma_borrador_abandonada', 'severidad', 'medio',
      'detalle', 'Proforma borrador ' || pb.numero || ' abandonada hace ' || pb.dias || ' días (sin conceptos / total cero)',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM emb e
    JOIN proforma_borrador pb ON pb.embarque_id = e.id
  ),
  proforma_inconsistente AS (
    SELECT DISTINCT p.embarque_id, p.id AS proforma_id, p.numero,
           (SELECT COUNT(*) FROM conceptos_venta cv2
              WHERE cv2.embarque_id = p.embarque_id
                AND cv2.deleted_at IS NULL
                AND cv2.estado_facturacion = 'pendiente'
                AND cv2.proforma_id IS NULL) AS n_pendientes
    FROM proformas p
    WHERE p.embarque_id IN (SELECT id FROM emb)
      AND p.deleted_at IS NULL
      AND p.estado_proforma = 'pendiente'
      AND COALESCE(p.estado_aprobacion, 'aprobada') = 'borrador'
      AND (
        COALESCE(p.total_mxn, 0) = 0
        OR NOT EXISTS (
          SELECT 1 FROM conceptos_venta cv
          WHERE cv.proforma_id = p.id AND cv.deleted_at IS NULL
        )
      )
      AND EXISTS (
        SELECT 1 FROM conceptos_venta cv3
        WHERE cv3.embarque_id = p.embarque_id
          AND cv3.deleted_at IS NULL
          AND cv3.estado_facturacion = 'pendiente'
          AND cv3.proforma_id IS NULL
      )
  ),
  hall_proforma_inconsistente AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'proforma_inconsistente', 'severidad', 'alto',
      'detalle', 'Embarque con ' || pi.n_pendientes || ' concepto(s) pendiente(s) y proforma borrador vacía ' || pi.numero || ' (asignar conceptos o cancelar borrador)',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM emb e
    JOIN proforma_inconsistente pi ON pi.embarque_id = e.id
  ),
  ult_evento AS (
    SELECT embarque_id, MAX(fecha) AS ult
    FROM eventos_embarque
    WHERE embarque_id IN (SELECT id FROM emb) AND deleted_at IS NULL
    GROUP BY embarque_id
  ),
  hall_huerfano AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'embarque_huerfano', 'severidad', 'medio',
      'detalle', CASE
        WHEN COALESCE(e.operador,'') = ''
          THEN 'Embarque sin operador asignado'
        ELSE 'Embarque sin movimientos en los últimos ' || v_dias_huerfano || ' días'
      END,
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM emb e
    LEFT JOIN ult_evento u ON u.embarque_id = e.id
    WHERE e.estado IN ('Confirmado','En Tránsito','En Aduana','Llegada','Arribo','En Proceso')
      AND (
        COALESCE(e.operador,'') = ''
        OR COALESCE(u.ult, e.fecha_creacion) < (now() - (v_dias_huerfano || ' days')::interval)
      )
  ),
  hall_factura_sin_timbrar AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'factura_sin_timbrar', 'severidad', 'alto',
      'detalle', 'Factura ' || f.numero || ' creada hace ' || EXTRACT(DAY FROM (now() - f.created_at))::int || ' día(s) sin timbrar (estado ' || f.estado::text || ')',
      'documentos_faltantes', '[]'::jsonb,
      'monto_mxn', (f.total * CASE WHEN f.moneda::text = 'MXN' THEN 1 ELSE COALESCE(NULLIF(f.tipo_cambio,0), 1) END)
    ) AS h
    FROM facturas f
    JOIN emb e ON e.id = f.embarque_id
    WHERE f.organization_id = p_organization_id AND f.deleted_at IS NULL
      AND f.uuid_fiscal IS NULL
      AND f.estado IN ('Borrador','Por timbrar')
      AND f.created_at < now() - INTERVAL '48 hours'
  ),
  hall_rep_pendiente AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'rep_pendiente', 'severidad', 'alto',
      'detalle', 'REP pendiente para pago de factura ' || f.numero || ' (registrado hace ' || EXTRACT(DAY FROM (now() - p.created_at))::int || ' día(s))',
      'documentos_faltantes', '[]'::jsonb,
      'monto_mxn', (p.monto_aplicado_factura * CASE WHEN p.moneda::text = 'MXN' THEN 1 ELSE COALESCE(NULLIF(p.tipo_cambio,0), 1) END)
    ) AS h
    FROM pagos_factura p
    JOIN facturas f ON f.id = p.factura_id
    JOIN emb e ON e.id = f.embarque_id
    WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL
      AND p.estado_rep = 'Pendiente' AND p.uuid_rep IS NULL
      AND p.created_at < now() - INTERVAL '72 hours'
  ),
  hall_factura_cancel_sin_sust AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'factura_cancelada_sin_sustitucion', 'severidad', 'critico',
      'detalle', 'Factura ' || f.numero || ' cancelada motivo 01 sin folio sustituto emitido',
      'documentos_faltantes', '[]'::jsonb,
      'monto_mxn', (f.total * CASE WHEN f.moneda::text = 'MXN' THEN 1 ELSE COALESCE(NULLIF(f.tipo_cambio,0), 1) END)
    ) AS h
    FROM facturas f
    JOIN emb e ON e.id = f.embarque_id
    WHERE f.organization_id = p_organization_id AND f.deleted_at IS NULL
      AND f.estado = 'Cancelada'
      AND f.cancelacion_motivo = '01'
      AND f.sustituida_por IS NULL
      AND COALESCE(f.cancelado_en, f.updated_at) < now() - INTERVAL '24 hours'
  ),
  facturas_saldo AS (
    SELECT f.id,
           f.total - COALESCE((
             SELECT SUM(p.monto_aplicado_factura)
             FROM pagos_factura p
             WHERE p.factura_id = f.id AND p.deleted_at IS NULL
           ), 0) AS saldo
    FROM facturas f
    WHERE f.organization_id = p_organization_id
      AND f.deleted_at IS NULL
      AND f.uuid_fiscal IS NOT NULL
      AND f.estado IN ('Emitida','Vencida','Parcialmente pagada')
  ),
  hall_cxc_vencida AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'cxc_vencida', 'severidad', 'critico',
      'detalle', 'Factura ' || f.numero || ' vencida hace ' || (CURRENT_DATE - f.fecha_vencimiento) || ' día(s); saldo ' || to_char(fs.saldo,'FM999,999,990.00') || ' ' || f.moneda::text,
      'documentos_faltantes', '[]'::jsonb,
      'monto_mxn', (fs.saldo * CASE WHEN f.moneda::text = 'MXN' THEN 1 ELSE COALESCE(NULLIF(f.tipo_cambio,0), 1) END)
    ) AS h
    FROM facturas f
    JOIN facturas_saldo fs ON fs.id = f.id
    JOIN emb e ON e.id = f.embarque_id
    WHERE f.fecha_vencimiento IS NOT NULL
      AND f.fecha_vencimiento < (CURRENT_DATE - (v_dias_cxc_vencida || ' days')::interval)
      AND fs.saldo > 0.01
  ),
  hall_cxp_captura AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'cxp_por_capturar_estancada', 'severidad', 'alto',
      'detalle', 'Factura proveedor ' || COALESCE(pf.folio_proveedor,'(s/folio)') || ' de ' || COALESCE(pf.proveedor_nombre,'(s/n)') || ' en captura hace ' || EXTRACT(DAY FROM (now() - pf.created_at))::int || ' día(s)',
      'documentos_faltantes', '[]'::jsonb,
      'monto_mxn', (pf.total * CASE WHEN pf.moneda::text = 'MXN' THEN 1 ELSE COALESCE(NULLIF(pf.tipo_cambio_usd,0), 1) END)
    ) AS h
    FROM proveedor_facturas pf
    JOIN emb e ON e.id = pf.embarque_id
    WHERE pf.organization_id = p_organization_id
      AND pf.deleted_at IS NULL
      AND pf.estado_captura = 'por_capturar'
      AND pf.created_at < now() - (v_dias_cxp_captura || ' days')::interval
  ),
  hall_cxp_vencida AS (
    SELECT jsonb_build_object(
      'embarque_id', e.id, 'expediente', e.expediente,
      'cliente_nombre', e.cliente_nombre, 'modo', e.modo::text, 'estado', e.estado::text, 'eta', e.eta,
      'regla', 'cxp_vencida', 'severidad', 'critico',
      'detalle', 'CXP ' || COALESCE(pf.folio_proveedor,'(s/folio)') || ' de ' || COALESCE(pf.proveedor_nombre,'(s/n)') || ' vencida hace ' || (CURRENT_DATE - pf.fecha_vencimiento) || ' día(s) por ' || to_char(pf.total,'FM999,999,990.00') || ' ' || pf.moneda::text,
      'documentos_faltantes', '[]'::jsonb,
      'monto_mxn', (pf.total * CASE WHEN pf.moneda::text = 'MXN' THEN 1 ELSE COALESCE(NULLIF(pf.tipo_cambio_usd,0), 1) END)
    ) AS h
    FROM proveedor_facturas pf
    JOIN emb e ON e.id = pf.embarque_id
    WHERE pf.organization_id = p_organization_id
      AND pf.deleted_at IS NULL
      AND pf.estado = 'Vigente'
      AND pf.fecha_vencimiento IS NOT NULL
      AND pf.fecha_vencimiento < (CURRENT_DATE - (v_dias_cxp_vencida || ' days')::interval)
  ),
  contenedores_incompletos AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           COUNT(ec.id) AS n_incompletos
    FROM emb e
    JOIN embarque_contenedores ec ON ec.embarque_id = e.id AND ec.deleted_at IS NULL
    WHERE e.modo = 'Marítimo'
      AND COALESCE(e.tipo_servicio::text, e.tipo_carga::text, '') ILIKE 'FCL%'
      AND e.estado::text IN ('En Tránsito','En Aduana','Llegada','Arribo','Entregado')
      AND (ec.peso_kg IS NULL OR ec.peso_kg <= 0 OR ec.volumen_m3 IS NULL OR ec.volumen_m3 <= 0)
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  hall_contenedor_datos AS (
    SELECT jsonb_build_object(
      'embarque_id', ci.embarque_id, 'expediente', ci.expediente,
      'cliente_nombre', ci.cliente_nombre, 'modo', ci.modo::text, 'estado', ci.estado::text, 'eta', ci.eta,
      'regla', 'contenedor_datos_incompletos', 'severidad', 'alto',
      'detalle', ci.n_incompletos || ' contenedor(es) sin peso o volumen capturado',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM contenedores_incompletos ci
  ),
  contenedores_sin_fechas AS (
    SELECT e.id AS embarque_id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta,
           COUNT(ec.id) AS n_sin_fechas
    FROM emb e
    JOIN embarque_contenedores ec ON ec.embarque_id = e.id AND ec.deleted_at IS NULL
    WHERE e.modo = 'Marítimo'
      AND COALESCE(e.tipo_servicio::text, e.tipo_carga::text, '') ILIKE 'FCL%'
      AND e.estado::text = 'Entregado'
      AND (ec.fecha_descarga IS NULL OR ec.fecha_devolucion IS NULL)
    GROUP BY e.id, e.expediente, e.cliente_nombre, e.modo, e.estado, e.eta
  ),
  hall_contenedor_fechas AS (
    SELECT jsonb_build_object(
      'embarque_id', cf.embarque_id, 'expediente', cf.expediente,
      'cliente_nombre', cf.cliente_nombre, 'modo', cf.modo::text, 'estado', cf.estado::text, 'eta', cf.eta,
      'regla', 'contenedor_fechas_incompletas', 'severidad', 'medio',
      'detalle', cf.n_sin_fechas || ' contenedor(es) sin fecha de descarga o devolución',
      'documentos_faltantes', '[]'::jsonb
    ) AS h
    FROM contenedores_sin_fechas cf
  ),
  todos AS (
    SELECT h FROM hall_docs_faltantes
    UNION ALL SELECT h FROM hall_docs_pendientes
    UNION ALL SELECT h FROM hall_fechas
    UNION ALL SELECT h FROM hall_ventas
    UNION ALL SELECT h FROM hall_margen_neg
    UNION ALL SELECT h FROM hall_margen_bajo
    UNION ALL SELECT h FROM hall_venta_sin_costo
    UNION ALL SELECT h FROM hall_costo_sin_venta
    UNION ALL SELECT h FROM hall_proforma_vencida
    UNION ALL SELECT h FROM hall_borrador_abandonado
    UNION ALL SELECT h FROM hall_proforma_inconsistente
    UNION ALL SELECT h FROM hall_huerfano
    UNION ALL SELECT h FROM hall_factura_sin_timbrar
    UNION ALL SELECT h FROM hall_rep_pendiente
    UNION ALL SELECT h FROM hall_factura_cancel_sin_sust
    UNION ALL SELECT h FROM hall_cxc_vencida
    UNION ALL SELECT h FROM hall_cxp_captura
    UNION ALL SELECT h FROM hall_cxp_vencida
    UNION ALL SELECT h FROM hall_contenedor_datos
    UNION ALL SELECT h FROM hall_contenedor_fechas
    UNION ALL SELECT h FROM hall_tipo_cambio_faltante
    UNION ALL SELECT h FROM hall_venta_descuadrada
    UNION ALL SELECT h FROM hall_contenedores_descuadrados
    UNION ALL SELECT h FROM jsonb_array_elements(public._audit_costos_repetidos(p_organization_id)) AS costos(h)
  )
  SELECT public._audit_embarques_agregar(
    (SELECT COALESCE(jsonb_agg(h), '[]'::jsonb) FROM todos),
    jsonb_build_object(
      'margen_minimo_pct', v_margen_min_pct,
      'dias_proforma_vencida', v_dias_prof_venc,
      'dias_huerfano', v_dias_huerfano,
      'dias_borrador_abandonado', v_dias_borrador_abandonado,
      'dias_cxc_vencida', v_dias_cxc_vencida,
      'dias_cxp_captura', v_dias_cxp_captura,
      'dias_cxp_vencida', v_dias_cxp_vencida
    )
  )
  INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.auditoria_pendientes_count() RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  WITH reporte AS MATERIALIZED (
    SELECT public.auditoria_embarques_org() AS datos
  )
  SELECT count(*)
  FROM reporte
  CROSS JOIN LATERAL jsonb_array_elements(reporte.datos->'hallazgos') AS hallazgo(h)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.auditoria_revisiones r
    WHERE r.organization_id = (SELECT public.current_user_org_id())
      AND r.embarque_id = (h->>'embarque_id')::uuid
      AND r.estado_revision = 'revisado'
      AND r.regla = h->>'regla'
      AND r.detalle_hash = public._auditoria_hallazgo_hash(
        concat(h->>'embarque_id', '|', h->>'regla', '|', h->>'detalle')
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.auditoria_capturar_snapshot(p_organization_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_reporte jsonb;
  v_total int := 0;
  v_pend  int := 0;
  v_crit  int := 0;
  v_alto  int := 0;
  v_med   int := 0;
  v_suma  int := 0;
  v_score int := 100;
  v_por_regla jsonb := '{}'::jsonb;
  v_id uuid;
BEGIN
  IF NOT (
    COALESCE(auth.role(), '') = 'service_role'
    OR has_role(auth.uid(), 'super_admin'::app_role)
    OR is_org_admin(auth.uid(), p_organization_id)
    OR has_org_role(auth.uid(), p_organization_id, 'admin'::app_role)
    OR has_org_role(auth.uid(), p_organization_id, 'operador'::app_role)
  ) THEN
    RAISE EXCEPTION 'No autorizado para capturar snapshot de esta organización';
  END IF;
  -- A-10: siempre por la org objetivo (la RPC ya es SECURITY DEFINER).
  v_reporte := public.auditoria_embarques_org(p_organization_id);
  v_total := COALESCE((v_reporte->>'total_hallazgos')::int, 0);
  -- M-6: pendientes = hallazgos sin revisión registrada (misma llave que el
  -- frontend: embarque_id + regla + detalle).
  WITH hallazgos AS (
    SELECT je.value AS j
      FROM jsonb_array_elements(COALESCE(v_reporte->'hallazgos', '[]'::jsonb)) je
  ), pendientes AS (
    SELECT h.j
      FROM hallazgos h
     WHERE NOT EXISTS (
       SELECT 1
         FROM public.auditoria_revisiones r
        WHERE r.organization_id = p_organization_id
          AND r.embarque_id = (h.j->>'embarque_id')::uuid
          AND r.regla = (h.j->>'regla')
          AND r.estado_revision = 'revisado'
          AND r.detalle_hash = public._auditoria_hallazgo_hash(
            concat(h.j->>'embarque_id', '|', h.j->>'regla', '|', h.j->>'detalle')
          )
     )
  )
  SELECT
    COUNT(*)::int,
    COUNT(*) FILTER (WHERE j->>'severidad' = 'critico')::int,
    COUNT(*) FILTER (WHERE j->>'severidad' = 'alto')::int,
    COUNT(*) FILTER (WHERE j->>'severidad' = 'medio')::int,
    COALESCE(jsonb_object_agg(regla, cnt) FILTER (WHERE regla IS NOT NULL), '{}'::jsonb)
    INTO v_pend, v_crit, v_alto, v_med, v_por_regla
    FROM (
      SELECT p.j,
             (p.j->>'regla') AS regla,
             COUNT(*) OVER (PARTITION BY (p.j->>'regla'))::int AS cnt
        FROM pendientes p
    ) x;
  -- Higiene (espejo de `calcularScore` con riesgoMxn = 0).
  v_suma := v_crit * 5 + v_alto * 2 + v_med * 1;
  IF v_pend = 0 THEN
    v_score := 100;
  ELSE
    v_score := GREATEST(0, 100 - LEAST(100, v_suma * 2));
  END IF;
  INSERT INTO auditoria_snapshots (
    organization_id, fecha, total_hallazgos, total_pendientes,
    criticos, altos, medios, score, por_regla
  ) VALUES (
    p_organization_id, CURRENT_DATE, v_total, GREATEST(0, v_pend),
    v_crit, v_alto, v_med, v_score, COALESCE(v_por_regla, '{}'::jsonb)
  )
  ON CONFLICT (organization_id, fecha) DO UPDATE SET
    total_hallazgos  = EXCLUDED.total_hallazgos,
    total_pendientes = EXCLUDED.total_pendientes,
    criticos = EXCLUDED.criticos,
    altos    = EXCLUDED.altos,
    medios   = EXCLUDED.medios,
    score    = EXCLUDED.score,
    por_regla = EXCLUDED.por_regla
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
