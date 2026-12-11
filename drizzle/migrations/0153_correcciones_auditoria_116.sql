-- Auditoría LibreCarga 13.824.116.

-- FIN116-004 y FIN116-006. Mantiene firmas y ACL del esquema aplicado.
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
      WITH ORDINALITY AS filas(value, orden) ORDER BY orden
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
      FROM public.bbva_movimientos m
     WHERE m.cuenta_bancaria_id = p_cuenta_bancaria_id
       AND m.organization_id = v_org AND m.deleted_at IS NULL
       AND NOT (m.id = ANY(v_usados))
       AND round(m.cargo, 2) = round(COALESCE((v_fila->>'cargo')::numeric, 0), 2)
       AND round(m.abono, 2) = round(COALESCE((v_fila->>'abono')::numeric, 0), 2)
       AND (
         (m.pago_proveedor_id IS NULL AND m.hash_dedupe LIKE 'cobro-%'
           AND m.pago_factura_id IS NOT NULL AND abs(m.fecha - (v_fila->>'fecha')::date) <= 3)
         OR
         (m.pago_proveedor_id IS NOT NULL AND m.estado_conciliacion = 'Conciliado'
           AND m.cargo > 0 AND m.abono = 0 AND m.fecha = (v_fila->>'fecha')::date
           AND m.referencia = v_fila->>'referencia' AND m.referencia ~ '[^[:space:]]')
       );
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
         OR v_mov.fecha IS DISTINCT FROM (v_huella->>'fecha')::date
         OR v_mov.cargo IS DISTINCT FROM (v_huella->>'cargo')::numeric
         OR v_mov.abono IS DISTINCT FROM (v_huella->>'abono')::numeric THEN
        RAISE EXCEPTION 'LC_IMPORTACION_REVISION_CAMBIO: el espejo ya no coincide con los datos revisados; vuelve a revisar el archivo'
          USING ERRCODE = '23514';
      END IF;
    END IF;
    v_usados := array_append(v_usados, v_cand);
    IF v_mov.pago_proveedor_id IS NOT NULL THEN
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
           fecha = (v_fila->>'fecha')::date,
           concepto = COALESCE(NULLIF(v_fila->>'concepto', ''), concepto),
           referencia = COALESCE(NULLIF(v_fila->>'referencia', ''), referencia),
           saldo = COALESCE((v_fila->>'saldo')::numeric, saldo)
     WHERE id = v_cand AND organization_id = v_org
       AND cuenta_bancaria_id = p_cuenta_bancaria_id AND deleted_at IS NULL
       AND hash_dedupe LIKE 'cobro-%' AND pago_factura_id IS NOT NULL;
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

CREATE OR REPLACE FUNCTION public._bbva_guard_movimiento_manual() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_corte date;
BEGIN
  -- El INSERT del extracto puede ocurrir después de la RPC de revisión.
  -- El bloqueo se conserva hasta confirmar el lote de inserción.
  IF TG_OP = 'INSERT' AND public.movimiento_origen_por_hash(NEW.hash_dedupe) = 'estado_cuenta'
     AND COALESCE(NEW.hash_dedupe, '') NOT LIKE 'manual-%' THEN
    PERFORM 1 FROM public.cuentas_bancarias cb
      WHERE cb.id = NEW.cuenta_bancaria_id AND cb.activa IS TRUE AND cb.deleted_at IS NULL
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_IMPORTACION_CUENTA_INACTIVA: selecciona una cuenta bancaria activa'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF COALESCE(NEW.hash_dedupe, '') NOT LIKE 'manual-%' THEN
    RETURN NEW;
  END IF;
  IF NEW.fecha IS NULL THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_MANUAL_FECHA_REQUERIDA: captura la fecha del movimiento bancario'
      USING ERRCODE = '22023';
  END IF;
  IF NEW.fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_MANUAL_FECHA_FUTURA: la fecha del movimiento (%) no puede ser futura', NEW.fecha
      USING ERRCODE = '22023';
  END IF;
  IF NEW.cuenta_bancaria_id IS NOT NULL THEN
    SELECT cb.fecha_saldo_inicial INTO v_corte
    FROM public.cuentas_bancarias cb
    WHERE cb.id = NEW.cuenta_bancaria_id;
    IF v_corte IS NOT NULL AND NEW.fecha < v_corte THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_MANUAL_FECHA_ANTES_CORTE: la fecha del movimiento (%) es anterior al corte de saldo inicial de la cuenta (%)', NEW.fecha, v_corte
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint

-- F116-001. Esta rutina interna se ejecuta con la autoridad del llamador
-- (baja autorizada o trigger de cancelación del REP), nunca desde la API.
CREATE OR REPLACE FUNCTION public._revisar_lote_cobro(p_lote_id uuid, p_org uuid, p_pago_id uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public'
AS $$
DECLARE
  v_vigentes int;
  v_mov record;
  v_accion text;
  v_bajas int := 0;
  v_libres int := 0;
  v_id uuid;
BEGIN
  PERFORM 1 FROM public.pagos_factura_lote
   WHERE id = p_lote_id AND organization_id = p_org FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_INVALIDO: el cobro no pertenece a un lote válido' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_vigentes FROM public.pagos_factura
   WHERE lote_id = p_lote_id AND organization_id = p_org AND deleted_at IS NULL
     AND NOT public.pago_rep_anulado(estado_rep);
  IF v_vigentes = 0 THEN
    UPDATE public.pagos_factura_lote SET deleted_at = now(), deleted_by = auth.uid()
     WHERE id = p_lote_id AND organization_id = p_org AND deleted_at IS NULL;
  END IF;

  FOR v_mov IN
    SELECT id, concepto, origen FROM public.bbva_movimientos
     WHERE pago_factura_lote_id = p_lote_id AND organization_id = p_org
       AND deleted_at IS NULL ORDER BY id FOR UPDATE
  LOOP
    v_id := v_mov.id;
    IF v_vigentes > 0 THEN
      -- El importe real del depósito no se prorratea ni se sustituye.
      UPDATE public.bbva_movimientos
         SET motivo_ignorar = p_motivo || ' (revisar lote: ' || v_vigentes || ' cobro(s) vigente(s))'
       WHERE id = v_id;
      v_accion := 'revisar_movimiento_lote_cobro';
    ELSIF v_mov.origen = 'sistema' THEN
      UPDATE public.bbva_movimientos SET deleted_at = now(), deleted_by = auth.uid(), motivo_ignorar = p_motivo
       WHERE id = v_id;
      v_accion := 'reversar_movimiento_lote_cobro';
      v_bajas := v_bajas + 1;
    ELSE
      UPDATE public.bbva_movimientos
         SET pago_factura_lote_id = NULL, estado_conciliacion = 'Pendiente',
             conciliado_por = NULL, conciliado_at = NULL, motivo_ignorar = p_motivo
       WHERE id = v_id;
      v_accion := 'desvincular_movimiento_lote_cobro';
      v_libres := v_libres + 1;
    END IF;
    PERFORM public.registrar_bitacora(
      'tesoreria', v_accion, v_id, COALESCE(v_mov.concepto, ''),
      jsonb_build_object('pago_factura_id', p_pago_id, 'lote_id', p_lote_id,
                         'cobros_vigentes', v_vigentes, 'motivo', p_motivo),
      p_org, auth.uid());
  END LOOP;
  RETURN jsonb_build_object(
    'reversado', v_bajas + v_libres > 0, 'movimiento_id', v_id, 'accion', v_accion,
    'motivo', CASE WHEN v_id IS NULL THEN 'sin_movimiento'
                   WHEN v_vigentes > 0 THEN 'lote_con_cobros_vigentes' END,
    'movimientos_baja', v_bajas, 'movimientos_desvinculados', v_libres,
    'cobros_vigentes', v_vigentes);
END;
$$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public._revisar_lote_cobro(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;


--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.eliminar_pago_cliente(_pago_id uuid, _motivo text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pago record;
  v_baja int := 0;
  v_desvinculados int := 0;
  v_lote jsonb;
  v_revision boolean := false;
BEGIN
  SELECT id, factura_id, organization_id, deleted_at, uuid_rep, rep_cancelado_en, monto, moneda, lote_id
    INTO v_pago
  FROM public.pagos_factura
  WHERE id = _pago_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PAGO_NO_ENCONTRADO: el pago % no existe', _pago_id USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.has_role(v_uid, 'super_admin'::app_role)
     AND v_pago.organization_id IS DISTINCT FROM public.current_user_org_id() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: el pago pertenece a otra organizacion'
      USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(v_uid,
    ARRAY['super_admin','admin','admin_org','contador','tesorero','ejecutivo_cobranza']::public.app_role[],
    v_pago.organization_id) THEN
    RAISE EXCEPTION 'LC_PAGO_SIN_PERMISO: tu rol no puede eliminar pagos'
      USING ERRCODE = '42501';
  END IF;
  -- Mismo orden de bloqueo que el reintento de registrar_pago_cliente_lote.
  IF v_pago.lote_id IS NOT NULL THEN
    PERFORM 1 FROM public.pagos_factura_lote
     WHERE id = v_pago.lote_id AND organization_id = v_pago.organization_id FOR UPDATE;
  END IF;
  SELECT * INTO v_pago FROM public.pagos_factura p
   WHERE p.id = _pago_id AND p.organization_id = v_pago.organization_id
     AND p.lote_id IS NOT DISTINCT FROM v_pago.lote_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PAGO_CAMBIO: el cobro cambió, revisa el historial' USING ERRCODE = '22023';
  END IF;
  IF v_pago.deleted_at IS NOT NULL THEN
    -- Idempotente: no se vuelve a tocar el banco ni la bitacora.
    RETURN jsonb_build_object(
      'pago_id', _pago_id, 'ya_eliminado', true,
      'movimientos_baja', 0, 'movimientos_desvinculados', 0
    );
  END IF;
  IF v_pago.uuid_rep IS NOT NULL AND v_pago.rep_cancelado_en IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_CON_REP_VIVO: cancela el complemento de pago (REP) antes de eliminar el pago'
      USING ERRCODE = '42501';
  END IF;
  UPDATE public.pagos_factura
     SET deleted_at = now(), deleted_by = v_uid
   WHERE id = _pago_id AND deleted_at IS NULL;
  -- 1) Movimiento generado por el sistema: se da de baja con el pago.
  WITH baja AS (
    UPDATE public.bbva_movimientos
       SET deleted_at = now(), deleted_by = v_uid
     WHERE pago_factura_id = _pago_id
       AND deleted_at IS NULL
       AND hash_dedupe = 'cobro-' || _pago_id::text
    RETURNING 1
  )
  SELECT count(*) INTO v_baja FROM baja;
  -- 2) Movimiento importado del estado de cuenta: se conserva y se desvincula.
  WITH libre AS (
    UPDATE public.bbva_movimientos
       SET pago_factura_id = NULL,
           estado_conciliacion = 'Pendiente'::estado_conciliacion,
           conciliado_por = NULL,
           conciliado_at = NULL
     WHERE pago_factura_id = _pago_id
       AND deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*) INTO v_desvinculados FROM libre;
  IF v_pago.lote_id IS NOT NULL THEN
    v_lote := public._revisar_lote_cobro(v_pago.lote_id, v_pago.organization_id, _pago_id, 'Cobro eliminado');
    v_baja := v_baja + (v_lote->>'movimientos_baja')::int;
    v_desvinculados := v_desvinculados + (v_lote->>'movimientos_desvinculados')::int;
    v_revision := COALESCE(v_lote->>'motivo' = 'lote_con_cobros_vigentes', false);
  END IF;
  INSERT INTO public.bitacora_actividad
    (usuario_id, usuario_email, accion, modulo, entidad_id, detalles, organization_id)
  VALUES (
    COALESCE(v_uid, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE((SELECT u.email FROM auth.users u WHERE u.id = v_uid), 'sistema'),
    'eliminar_pago', 'facturacion', v_pago.factura_id,
    jsonb_build_object(
      'pago_id', _pago_id,
      'monto', v_pago.monto,
      'moneda', v_pago.moneda,
      'motivo', _motivo,
      'movimientos_baja', v_baja,
      'movimientos_desvinculados', v_desvinculados,
      'lote_id', v_pago.lote_id,
      'lote_pendiente_revision', v_revision,
      'atomico', true
    ),
    v_pago.organization_id
  );
  RETURN jsonb_build_object(
    'pago_id', _pago_id,
    'factura_id', v_pago.factura_id,
    'ya_eliminado', false,
    'lote_pendiente_revision', v_revision,
    'movimientos_baja', v_baja,
    'movimientos_desvinculados', v_desvinculados
  );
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
  v_es_espejo := COALESCE(v_mov.origen, 'estado_cuenta') = 'sistema';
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
       SET pago_factura_id = NULL,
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

CREATE OR REPLACE FUNCTION public.asegurar_movimiento_cobro_factura(p_pago_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_pago pagos_factura%ROWTYPE;
  v_moneda_cuenta text;
  v_activa boolean;
  v_concepto text;
  v_abono numeric;
  v_mov_id uuid;
BEGIN
  SELECT * INTO v_pago FROM public.pagos_factura
   WHERE id = p_pago_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PAGO_NO_ENCONTRADO: el cobro no existe o fue eliminado'
      USING ERRCODE = '22023';
  END IF;
  -- F116-002. Excepción acotada al tesorero de la organización activa.
  IF NOT COALESCE(v_pago.organization_id = public.org_scope()
     AND public.rls_tenant_scope_ok(v_pago.organization_id)
     AND public.has_org_role(auth.uid(), v_pago.organization_id, 'tesorero'::public.app_role), false) THEN
    PERFORM public._assert_writer(v_pago.organization_id);
  END IF;
  IF v_pago.cuenta_bancaria_id IS NULL THEN
    RETURN jsonb_build_object('creado', false, 'motivo', 'sin_cuenta_bancaria');
  END IF;
  IF public.pago_rep_anulado(v_pago.estado_rep) THEN
    RETURN jsonb_build_object('creado', false, 'motivo', 'pago_anulado');
  END IF;
  SELECT id INTO v_mov_id FROM public.bbva_movimientos
   WHERE deleted_at IS NULL
     AND (pago_factura_id = p_pago_id OR hash_dedupe = 'cobro-' || p_pago_id::text)
   LIMIT 1;
  IF v_mov_id IS NOT NULL THEN
    RETURN jsonb_build_object('creado', false, 'motivo', 'ya_existe', 'movimiento_id', v_mov_id);
  END IF;
  -- La repetición ya conciliada sale arriba. Un abono nuevo debe bloquear una cuenta vigente.
  SELECT cb.moneda::text, cb.activa INTO v_moneda_cuenta, v_activa
    FROM public.cuentas_bancarias cb
   WHERE cb.id = v_pago.cuenta_bancaria_id
     AND cb.organization_id = v_pago.organization_id
     AND cb.deleted_at IS NULL
   FOR UPDATE;
  IF v_moneda_cuenta IS NULL THEN
    RAISE EXCEPTION 'LC_CUENTA_NO_ENCONTRADA: la cuenta bancaria del cobro no existe en esta organización'
      USING ERRCODE = '22023';
  END IF;
  IF v_activa IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'LC_COBRO_CUENTA_INACTIVA: la cuenta del cobro está inactiva. Selecciona una cuenta vigente.'
      USING ERRCODE = '23514';
  END IF;
  IF v_moneda_cuenta <> v_pago.moneda::text AND COALESCE(v_pago.tipo_cambio, 0) <= 0 THEN
    RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: captura el tipo de cambio del cobro para abonarlo en una cuenta en %', v_moneda_cuenta
      USING ERRCODE = '22023';
  END IF;
  -- MNY-NEW-06: el tipo de cambio capturado son PESOS POR DIVISA, así que un
  -- cruce entre dos divisas extranjeras distintas (USD<->EUR) no tiene
  -- conversión canónica. Antes caía en `ELSE v_pago.monto` e insertaba un abono
  -- nominal 1:1. Ahora falla cerrado.
  IF v_pago.moneda::text <> 'MXN'
     AND v_moneda_cuenta <> 'MXN'
     AND v_moneda_cuenta <> v_pago.moneda::text THEN
    RAISE EXCEPTION 'LC_PAGO_CRUCE_NO_SOPORTADO: no se puede abonar un cobro en % a una cuenta en %; usa una cuenta en MXN o en la misma divisa', v_pago.moneda::text, v_moneda_cuenta
      USING ERRCODE = '22023';
  END IF;
  v_abono := CASE
    WHEN v_moneda_cuenta = v_pago.moneda::text THEN v_pago.monto
    WHEN v_pago.moneda::text <> 'MXN' AND v_moneda_cuenta = 'MXN' THEN v_pago.monto * v_pago.tipo_cambio
    ELSE v_pago.monto / v_pago.tipo_cambio
  END;
  SELECT 'Cobro factura ' || COALESCE(f.numero, 's/folio') || ' — ' || COALESCE(f.cliente_nombre, 'cliente')
    INTO v_concepto
    FROM public.facturas f WHERE f.id = v_pago.factura_id;
  INSERT INTO public.bbva_movimientos (
    organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
    cargo, abono, hash_dedupe, estado_conciliacion, pago_factura_id,
    conciliado_por, conciliado_at, importado_por
  ) VALUES (
    v_pago.organization_id, v_pago.cuenta_bancaria_id, v_pago.fecha_pago,
    COALESCE(v_concepto, 'Cobro de factura'), COALESCE(v_pago.referencia, ''),
    0, v_abono, 'cobro-' || p_pago_id::text, 'Conciliado', p_pago_id,
    auth.uid(), now(), auth.uid()
  )
  ON CONFLICT (cuenta_bancaria_id, hash_dedupe) WHERE deleted_at IS NULL
  DO NOTHING
  RETURNING id INTO v_mov_id;
  IF v_mov_id IS NULL THEN
    SELECT id INTO v_mov_id FROM public.bbva_movimientos
     WHERE cuenta_bancaria_id = v_pago.cuenta_bancaria_id
       AND hash_dedupe = 'cobro-' || p_pago_id::text
       AND deleted_at IS NULL
     LIMIT 1;
    RETURN jsonb_build_object('creado', false, 'motivo', 'ya_existe', 'movimiento_id', v_mov_id);
  END IF;
  PERFORM public.registrar_bitacora(
    'tesoreria', 'crear_movimiento_bancario_cobro', v_mov_id,
    COALESCE(v_concepto, ''),
    jsonb_build_object('pago_factura_id', p_pago_id, 'abono', v_abono,
                       'cuenta_bancaria_id', v_pago.cuenta_bancaria_id),
    v_pago.organization_id, auth.uid()
  );
  RETURN jsonb_build_object('creado', true, 'movimiento_id', v_mov_id, 'abono', v_abono);
END;
$$;


--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.registrar_pago_factura_atomico(p_factura_id uuid, p_fecha_pago date, p_monto numeric, p_moneda text, p_tipo_cambio numeric, p_monto_aplicado_factura numeric, p_forma_pago text, p_referencia text DEFAULT ''::text, p_notas text DEFAULT ''::text, p_diferencia_cambiaria_mxn numeric DEFAULT 0, p_cuenta_bancaria_id uuid DEFAULT NULL::uuid, p_client_request_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_pago_id uuid;
  v_res jsonb;
  v_mov text := 'no_aplica';
  v_mov_id uuid;
  v_reintento boolean := false;
  v_referencia text;
BEGIN
  -- D2: idempotencia por client_request_id. Un reintento de red devuelve el
  -- cobro existente y REPARA su movimiento bancario; nunca 23505.
  IF p_client_request_id IS NOT NULL THEN
    SELECT id INTO v_pago_id FROM public.pagos_factura
     WHERE client_request_id = p_client_request_id;
    IF v_pago_id IS NOT NULL THEN
      v_reintento := true;
      PERFORM public._assert_pago_factura_mismo_payload(
        v_pago_id, p_factura_id, p_fecha_pago, p_monto, p_moneda, p_tipo_cambio,
        p_monto_aplicado_factura, p_forma_pago, p_cuenta_bancaria_id);
    END IF;
  END IF;
  IF v_pago_id IS NULL THEN
    SELECT organization_id INTO v_org FROM public.facturas
     WHERE id = p_factura_id AND deleted_at IS NULL;
    IF v_org IS NULL THEN
      RAISE EXCEPTION 'LC_FACTURA_NO_ENCONTRADA: la factura no existe o fue eliminada'
        USING ERRCODE = 'P0002';
    END IF;
    BEGIN
      INSERT INTO public.pagos_factura (
        organization_id, factura_id, fecha_pago, monto, moneda, tipo_cambio,
        monto_aplicado_factura, forma_pago, referencia, notas,
        diferencia_cambiaria_mxn, cuenta_bancaria_id, client_request_id, created_by
      ) VALUES (
        v_org, p_factura_id, p_fecha_pago, p_monto, p_moneda::moneda,
        COALESCE(p_tipo_cambio, 1), p_monto_aplicado_factura, p_forma_pago,
        COALESCE(p_referencia, ''), COALESCE(p_notas, ''),
        COALESCE(p_diferencia_cambiaria_mxn, 0), p_cuenta_bancaria_id,
        p_client_request_id, auth.uid()
      ) RETURNING id INTO v_pago_id;
    EXCEPTION WHEN unique_violation THEN
      SELECT id INTO v_pago_id FROM public.pagos_factura
       WHERE client_request_id = p_client_request_id;
      IF v_pago_id IS NULL THEN RAISE; END IF;
      v_reintento := true;
      PERFORM public._assert_pago_factura_mismo_payload(
        v_pago_id, p_factura_id, p_fecha_pago, p_monto, p_moneda, p_tipo_cambio,
        p_monto_aplicado_factura, p_forma_pago, p_cuenta_bancaria_id);
    END;
  END IF;
  -- RF-001: la llave sigue siendo única tras la baja lógica. Una recuperación
  -- no vuelve a aplicar el depósito ni intenta reparar un abono anulado.
  IF v_reintento THEN
    SELECT referencia INTO v_referencia FROM public.pagos_factura
     WHERE id = v_pago_id AND deleted_at IS NULL AND NOT public.pago_rep_anulado(estado_rep)
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_COBRO_REVERTIDO: El cobro original ya no está vigente. Revisa el historial de pagos.'
        USING ERRCODE = '22023';
    END IF;
    -- F116-008. La referencia identifica el depósito. Las notas descriptivas
    -- no se actualizan al reintentar ni forman parte de la identidad económica.
    IF btrim(COALESCE(v_referencia, '')) IS DISTINCT FROM btrim(COALESCE(p_referencia, '')) THEN
      RAISE EXCEPTION 'LC_PAGO_REINTENTO_DISTINTO: la referencia no coincide con el cobro registrado. Revisa el historial antes de capturar otro depósito.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- El abono bancario vive en la MISMA transacción que el cobro: si no se
  -- puede registrar, el cobro tampoco se persiste (antes quedaba huérfano).
  SELECT cuenta_bancaria_id INTO p_cuenta_bancaria_id
    FROM public.pagos_factura WHERE id = v_pago_id;
  IF p_cuenta_bancaria_id IS NOT NULL THEN
    BEGIN
      v_res := public.asegurar_movimiento_cobro_factura(v_pago_id);
    EXCEPTION WHEN SQLSTATE '22023' OR check_violation THEN
      -- F116-004. Si se está reparando el espejo, el cobro original persiste.
      IF v_reintento THEN
        RAISE EXCEPTION 'LC_COBRO_REPARACION_PENDIENTE: el cobro existe, pero su movimiento bancario requiere revisión. Consulta el historial antes de reintentar.'
          USING ERRCODE = 'P0001';
      END IF;
      RAISE;
    END;
    v_mov_id := NULLIF(v_res->>'movimiento_id', '')::uuid;
    IF (v_res->>'creado')::boolean IS TRUE OR v_res->>'motivo' = 'ya_existe' THEN
      v_mov := 'creado';
    ELSIF v_res->>'motivo' = 'pago_anulado' THEN
      v_mov := 'no_aplica';
    ELSE
      RAISE EXCEPTION 'LC_COBRO_MOVIMIENTO_FALLIDO: no se pudo registrar el abono bancario del cobro (%)',
        COALESCE(v_res->>'motivo', 'motivo desconocido') USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'pago_id', v_pago_id, 'movimiento_bancario', v_mov,
    'movimiento_id', v_mov_id, 'reintento', v_reintento);
END;
$$;

--> statement-breakpoint

-- OP116-001. Las funciones de cierre y reapertura ya escriben con el rol del propietario.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.cierre_embarque_log FROM authenticated, anon, PUBLIC;

--> statement-breakpoint

DROP POLICY IF EXISTS "Insertar log de cierre" ON public.cierre_embarque_log;

-- OP116-010 a 013. Conservar ACL y firmas vigentes de los cuatro procedimientos de anticipos.


--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.registrar_anticipo_proveedor(p_proveedor_id uuid, p_monto numeric, p_moneda public.moneda, p_fecha_anticipo date DEFAULT CURRENT_DATE, p_tipo_cambio_usd numeric DEFAULT NULL::numeric, p_metodo_pago text DEFAULT NULL::text, p_referencia text DEFAULT NULL::text, p_cuenta_bancaria_id uuid DEFAULT NULL::uuid, p_notas text DEFAULT NULL::text, p_embarque_id uuid DEFAULT NULL::uuid, p_request_id uuid DEFAULT NULL::uuid) RETURNS public.anticipos_proveedor
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.anticipos_proveedor;
  v_uid uuid := auth.uid();
  v_org uuid;
  v_email text;
  v_autorizado boolean;
  v_metodo text := COALESCE(NULLIF(TRIM(p_metodo_pago), ''), 'Transferencia');
  v_cuenta_id uuid;
  v_cuenta public.cuentas_bancarias;
  v_proveedor_nombre text;
  v_emb_org uuid;
  v_cached jsonb;
  v_hoy_mx date := public.fecha_negocio_mx();
  v_cierre date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  -- MNY P1.1: Efectivo NUNCA genera salida bancaria. Si el cliente manda una
  -- cuenta vieja (selector no limpiado), se ignora de forma autoritativa.
  v_cuenta_id := CASE WHEN v_metodo = 'Efectivo' THEN NULL ELSE p_cuenta_bancaria_id END;
  v_autorizado := public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], public.org_scope()
  );
  IF v_autorizado IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_ROL: Sólo administradores, contabilidad o tesorería pueden registrar anticipos.'
      USING ERRCODE = '42501';
  END IF;
  -- O2.5: reclamo atómico de la llave (patrón bl05/bl08). Doble submit del
  -- diálogo ya no crea dos anticipos ni dos cargos bancarios conciliados.
  v_cached := public.idempotency_claim(p_request_id, 'registrar_anticipo_proveedor');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_ANTICIPO_EN_PROCESO: Este anticipo ya se está registrando; espera unos segundos y verifica el listado antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_row FROM public.anticipos_proveedor
    WHERE id = (v_cached->>'anticipo_id')::uuid
      AND organization_id = public.org_scope() FOR UPDATE;
    IF NOT FOUND OR v_row.deleted_at IS NOT NULL OR v_row.estado IN ('cancelado', 'devuelto') THEN
      RAISE EXCEPTION 'LC_ANTICIPO_REVERTIDO: El registro ya no está vigente. Revisa el historial antes de continuar.'
        USING ERRCODE = '23514';
    END IF;
    IF v_row.proveedor_id IS DISTINCT FROM p_proveedor_id OR v_row.monto IS DISTINCT FROM p_monto
       OR v_row.moneda IS DISTINCT FROM p_moneda OR v_row.cuenta_bancaria_id IS DISTINCT FROM v_cuenta_id
       OR v_row.fecha_anticipo IS DISTINCT FROM p_fecha_anticipo OR v_row.metodo_pago IS DISTINCT FROM v_metodo
       OR v_row.referencia IS DISTINCT FROM p_referencia THEN
      RAISE EXCEPTION 'LC_ANTICIPO_INTENTO_DISTINTO: Los datos no coinciden con el registro original.'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_row;
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MONTO_INVALIDO: El monto debe ser mayor a cero.';
  END IF;
  SELECT organization_id, nombre INTO v_org, v_proveedor_nombre
  FROM public.proveedores WHERE id = p_proveedor_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_PROVEEDOR_NO_EXISTE: El proveedor no existe.';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope() OR NOT public.rls_tenant_scope_ok(v_org) THEN
    RAISE EXCEPTION 'LC_ANTICIPO_PROVEEDOR_OTRA_ORG: El proveedor pertenece a otra organización.';
  END IF;
  -- MNY P1.2: fecha de negocio México, nunca futura, y periodo contable abierto.
  IF p_fecha_anticipo IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FECHA_REQUERIDA: Indica la fecha del anticipo.'
      USING ERRCODE = '22023';
  END IF;
  IF p_fecha_anticipo > v_hoy_mx THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FECHA_FUTURA: la fecha del anticipo (%) no puede ser futura', p_fecha_anticipo
      USING ERRCODE = '22023';
  END IF;
  IF current_setting('app.bypass_cierre_periodo', true) IS DISTINCT FROM '1' THEN
    v_cierre := public.cierre_periodo_fecha(v_org);
    IF v_cierre IS NOT NULL AND p_fecha_anticipo <= v_cierre THEN
      RAISE EXCEPTION 'LC_PERIODO_CERRADO: el periodo contable está cerrado hasta el %; la fecha % no es válida',
        v_cierre, p_fecha_anticipo USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF p_embarque_id IS NOT NULL THEN
    SELECT organization_id INTO v_emb_org FROM public.embarques WHERE id = p_embarque_id;
    IF v_emb_org IS NULL OR v_emb_org <> v_org THEN
      RAISE EXCEPTION 'LC_ANTICIPO_EMBARQUE_INVALIDO: El embarque no existe o pertenece a otra organización.';
    END IF;
  END IF;
  -- Sin cuenta bancaria el anticipo no genera movimiento conciliable.
  IF v_cuenta_id IS NULL AND v_metodo <> 'Efectivo' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_REQUERIDA: Selecciona la cuenta bancaria de donde sale el anticipo (sólo Efectivo puede omitirla).';
  END IF;
  IF v_cuenta_id IS NOT NULL THEN
    SELECT * INTO v_cuenta FROM public.cuentas_bancarias
    WHERE id = v_cuenta_id AND deleted_at IS NULL FOR UPDATE;
    IF v_cuenta.id IS NULL THEN
      RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_INVALIDA: La cuenta bancaria no existe o está dada de baja.';
    END IF;
    IF v_cuenta.organization_id <> v_org THEN
      RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_OTRA_ORG: La cuenta bancaria pertenece a otra organización.';
    END IF;
    IF v_cuenta.activa IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_INACTIVA: La cuenta bancaria está inactiva. Selecciona otra.';
    END IF;
    IF v_cuenta.moneda <> p_moneda THEN
      RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_DIVISA: La cuenta está en % y el anticipo en %.', v_cuenta.moneda, p_moneda;
    END IF;
  END IF;
  INSERT INTO public.anticipos_proveedor
    (organization_id, proveedor_id, fecha_anticipo, monto, moneda, tipo_cambio_usd,
     metodo_pago, referencia, cuenta_bancaria_id, notas,
     estado, saldo_disponible, created_by, embarque_id)
  VALUES
    (v_org, p_proveedor_id, p_fecha_anticipo, p_monto, p_moneda, p_tipo_cambio_usd,
     v_metodo, p_referencia, v_cuenta_id, p_notas,
     'disponible', p_monto, v_uid, p_embarque_id)
  RETURNING * INTO v_row;
  -- Cargo bancario conciliado (el saldo de la cuenta baja de inmediato).
  IF v_cuenta_id IS NOT NULL THEN
    INSERT INTO public.bbva_movimientos
      (organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
       cargo, abono, hash_dedupe, estado_conciliacion,
       anticipo_proveedor_id, conciliado_por, conciliado_at, importado_por)
    VALUES
      (v_org, v_cuenta_id, p_fecha_anticipo,
       'Anticipo — ' || COALESCE(v_proveedor_nombre, 'proveedor'),
       COALESCE(p_referencia, ''),
       p_monto, 0, 'anticipo-' || v_row.id::text, 'Conciliado',
       v_row.id, v_uid, now(), v_uid);
  END IF;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_org, v_uid, COALESCE(v_email,''), 'registrar_anticipo_proveedor', 'cxp',
            v_row.id, 'Anticipo ' || v_row.id::text,
            jsonb_build_object('proveedor_id', p_proveedor_id, 'monto', p_monto, 'moneda', p_moneda,
                               'cuenta_bancaria_id', v_cuenta_id, 'metodo_pago', v_metodo,
                               'embarque_id', p_embarque_id));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en registrar_anticipo_proveedor: % %', SQLSTATE, SQLERRM;
  END;
  PERFORM public.idempotency_store(p_request_id,
    jsonb_build_object('anticipo_id', v_row.id, 'monto', p_monto));
  RETURN v_row;
END;
$$;


--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.aplicar_anticipo_a_factura(p_anticipo_id uuid, p_factura_id uuid, p_monto numeric, p_fecha_aplicacion date DEFAULT NULL::date, p_request_id uuid DEFAULT NULL::uuid) RETURNS public.anticipos_aplicaciones
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_ant public.anticipos_proveedor;
  v_fact public.proveedor_facturas;
  v_pago public.pagos_proveedor;
  v_ap public.anticipos_aplicaciones;
  v_uid uuid := auth.uid();
  v_email text;
  v_monto_convertido numeric(18,4);
  v_monto_historico numeric(18,4);
  v_tc_aplicacion numeric;
  v_autorizado boolean;
  v_cached jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MONTO_INVALIDO: El monto a aplicar debe ser mayor a cero.';
  END IF;
  SELECT * INTO v_ant FROM public.anticipos_proveedor WHERE id = p_anticipo_id FOR UPDATE;
  IF v_ant.id IS NULL OR v_ant.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_NO_EXISTE: El anticipo no existe.';
  END IF;
  IF NOT public.rls_tenant_scope_ok(v_ant.organization_id)
     OR v_ant.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ANTICIPO_OTRA_ORG: El anticipo pertenece a otra organización.'
      USING ERRCODE = '42501';
  END IF;
  v_autorizado := public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], v_ant.organization_id
  );
  IF NOT v_autorizado THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_ROL: Sólo administradores, contabilidad o tesorería pueden aplicar anticipos.'
      USING ERRCODE = '42501';
  END IF;
  v_cached := public.idempotency_claim(p_request_id, 'aplicar_anticipo_a_factura');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_ANTICIPO_EN_PROCESO: Esta aplicación de anticipo ya está en proceso; espera unos segundos y verifica antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_ap FROM public.anticipos_aplicaciones
     WHERE id = (v_cached->>'aplicacion_id')::uuid
       AND organization_id = v_ant.organization_id;
    IF NOT FOUND OR v_ap.deleted_at IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM public.pagos_proveedor pp
      WHERE pp.id = v_ap.pago_proveedor_id AND pp.deleted_at IS NULL
        AND pp.organization_id = v_ant.organization_id AND pp.es_anticipo_aplicado
        AND pp.proveedor_factura_id = v_ap.proveedor_factura_id
    ) THEN
      RAISE EXCEPTION 'LC_ANTICIPO_REVERTIDO: La aplicación se revirtió. Revisa el saldo actualizado.'
        USING ERRCODE = '23514';
    END IF;
    IF v_ap.anticipo_id IS DISTINCT FROM p_anticipo_id OR v_ap.proveedor_factura_id IS DISTINCT FROM p_factura_id
       OR v_ap.monto_aplicado IS DISTINCT FROM p_monto
       OR (p_fecha_aplicacion IS NOT NULL AND v_ap.fecha_aplicacion IS DISTINCT FROM p_fecha_aplicacion) THEN
      RAISE EXCEPTION 'LC_ANTICIPO_INTENTO_DISTINTO: Los datos no coinciden con la aplicación original.'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_ap;
  END IF;
  IF v_ant.estado = 'cancelado' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_CANCELADO: El anticipo está cancelado.';
  END IF;
  IF v_ant.estado = 'devuelto' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_DEVUELTO: El anticipo fue devuelto y no admite nuevas aplicaciones.' USING ERRCODE = '23514';
  END IF;
  IF v_ant.estado NOT IN ('disponible', 'aplicado_parcial') OR COALESCE(v_ant.saldo_disponible, 0) < p_monto THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_SALDO: Saldo disponible (%) insuficiente para aplicar %.',
      v_ant.saldo_disponible, p_monto;
  END IF;
  p_fecha_aplicacion := COALESCE(p_fecha_aplicacion, public.fecha_negocio_mx());
  SELECT * INTO v_fact FROM public.proveedor_facturas WHERE id = p_factura_id AND deleted_at IS NULL FOR UPDATE;
  IF v_fact.id IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FACTURA_INVALIDA: La factura no existe.';
  END IF;
  IF v_fact.estado_aprobacion <> 'aprobada' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FACTURA_INVALIDA: La factura debe estar aprobada antes de aplicar un anticipo.';
  END IF;
  IF v_fact.estado = 'Cancelada'::public.estado_proveedor_factura THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FACTURA_NO_VIVA: La factura está Cancelada y no admite anticipos.'
      USING ERRCODE = '23514';
  END IF;
  IF v_fact.organization_id <> v_ant.organization_id THEN
    RAISE EXCEPTION 'LC_ANTICIPO_ORG_MISMATCH: Anticipo y factura pertenecen a organizaciones distintas.';
  END IF;
  IF v_fact.proveedor_id IS DISTINCT FROM v_ant.proveedor_id THEN
    RAISE EXCEPTION 'LC_ANTICIPO_PROVEEDOR_MISMATCH: Anticipo y factura pertenecen a proveedores distintos.';
  END IF;
  -- Audit135: civil dates must be chronological; downstream payment guards
  -- continue to enforce business date and closed accounting periods.
  IF p_fecha_aplicacion IS NULL
     OR p_fecha_aplicacion < v_ant.fecha_anticipo
     OR p_fecha_aplicacion < v_fact.fecha_emision THEN
    RAISE EXCEPTION 'LC_ANTICIPO_APLICACION_FECHA: La aplicación no puede preceder a la entrega del anticipo ni a la emisión de la factura.'
      USING ERRCODE = '22023';
  END IF;
  IF v_ant.moneda = v_fact.moneda THEN
    v_monto_convertido := p_monto;
    v_monto_historico := p_monto;
  ELSE
    v_monto_convertido := public.convertir_monto_dof(
      p_monto, v_ant.moneda::text, v_fact.moneda::text, p_fecha_aplicacion);
    BEGIN
      v_monto_historico := public.convertir_monto_pago_a_factura(
        p_monto, v_ant.moneda, v_ant.tipo_cambio_usd, v_fact.moneda, v_fact.tipo_cambio_usd);
    EXCEPTION WHEN OTHERS THEN
      v_monto_historico := NULL;
    END;
  END IF;
  v_tc_aplicacion := CASE
    WHEN v_ant.moneda = v_fact.moneda THEN v_ant.tipo_cambio_usd
    WHEN v_ant.moneda = 'MXN'::public.moneda THEN
      COALESCE(public.tc_dof_moneda(p_fecha_aplicacion, v_fact.moneda::text), v_ant.tipo_cambio_usd)
    ELSE COALESCE(public.tc_dof_moneda(p_fecha_aplicacion, v_ant.moneda::text), v_ant.tipo_cambio_usd)
  END;
  INSERT INTO public.pagos_proveedor
    (organization_id, proveedor_factura_id, fecha_pago, monto, moneda,
     tipo_cambio_usd, metodo_pago, referencia, cuenta_bancaria_id, notas,
     created_by, es_anticipo_aplicado)
  VALUES
    (v_ant.organization_id, p_factura_id, p_fecha_aplicacion, p_monto, v_ant.moneda,
     v_tc_aplicacion,
     COALESCE(NULLIF(TRIM(v_ant.metodo_pago), ''), 'Transferencia'),
     COALESCE(v_ant.referencia,'') || ' (anticipo ' || v_ant.id::text || ')',
     v_ant.cuenta_bancaria_id, 'Aplicación de anticipo ' || v_ant.id::text,
     v_uid, true)
  RETURNING * INTO v_pago;
  -- MNY-P2.4: se relee el pago para tomar el valor que dejaron los triggers.
  SELECT * INTO v_pago FROM public.pagos_proveedor WHERE id = v_pago.id;
  INSERT INTO public.anticipos_aplicaciones
    (organization_id, anticipo_id, proveedor_factura_id, pago_proveedor_id,
     monto_aplicado, moneda_aplicada, fecha_aplicacion, created_by)
  VALUES
    (v_ant.organization_id, p_anticipo_id, p_factura_id, v_pago.id,
     p_monto, v_ant.moneda, p_fecha_aplicacion, v_uid)
  RETURNING * INTO v_ap;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_ant.organization_id, v_uid, COALESCE(v_email,''), 'aplicar_anticipo_a_factura', 'cxp',
            v_ap.id, 'Aplicación ' || v_ap.id::text,
            jsonb_build_object('anticipo_id', p_anticipo_id, 'factura_id', p_factura_id,
                               'monto', p_monto, 'moneda', v_ant.moneda,
                               'monto_convertido', COALESCE(v_pago.monto_en_moneda_factura, v_monto_convertido),
                               'tc_aplicacion_dof', v_tc_aplicacion,
                               'monto_tc_historico', v_monto_historico,
                               'diferencial_cambiario',
                                 CASE WHEN v_monto_historico IS NULL THEN NULL
                                      ELSE round(COALESCE(v_pago.monto_en_moneda_factura, v_monto_convertido) - v_monto_historico, 4) END,
                               'pago_id', v_pago.id));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en aplicar_anticipo_a_factura: % %', SQLSTATE, SQLERRM;
  END;
  PERFORM public.idempotency_store(p_request_id,
    jsonb_build_object('aplicacion_id', v_ap.id, 'pago_id', v_pago.id, 'organization_id', v_ant.organization_id));
  RETURN v_ap;
END;
$$;


--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cancelar_anticipo_proveedor(p_id uuid, p_motivo text) RETURNS public.anticipos_proveedor
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.anticipos_proveedor;
  v_uid uuid := auth.uid();
  v_email text;
  v_aplicaciones integer;
  v_autorizado boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  v_autorizado := public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], public.org_scope()
  );
  IF v_autorizado IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_ROL: Sólo administradores, contabilidad o tesorería pueden cancelar anticipos.'
      USING ERRCODE = '42501';
  END IF;
  IF COALESCE(trim(p_motivo),'') = '' OR length(trim(p_motivo)) < 3 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MOTIVO_REQUERIDO: Debes indicar un motivo de cancelación.';
  END IF;
  -- N18: candado de fila antes de validar estado (doble clic / doble pestaña).
  SELECT * INTO v_row FROM public.anticipos_proveedor
   WHERE id = p_id AND deleted_at IS NULL
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_NO_EXISTE: El anticipo no existe.';
  END IF;
  IF v_row.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_row.organization_id) THEN
    RAISE EXCEPTION 'LC_ANTICIPO_OTRA_ORG: El anticipo pertenece a otra organización.'
      USING ERRCODE = '42501';
  END IF;
  IF v_row.estado = 'cancelado' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_CANCELADO: El anticipo ya está cancelado.';
  END IF;
  IF v_row.estado = 'devuelto' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_DEVUELTO: La devolución conserva el cargo y el abono originales.' USING ERRCODE = '23514';
  END IF;
  SELECT COUNT(*) INTO v_aplicaciones
    FROM public.anticipos_aplicaciones
    WHERE anticipo_id = p_id AND deleted_at IS NULL;
  IF v_aplicaciones > 0 OR v_row.estado <> 'disponible' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_CON_APLICACIONES: No se puede cancelar un anticipo con aplicaciones vivas. Reversa las aplicaciones primero.';
  END IF;
  UPDATE public.anticipos_proveedor
    SET estado = 'cancelado',
        saldo_disponible = 0,
        motivo_cancelacion = p_motivo,
        deleted_at = now(),
        deleted_by = v_uid,
        updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_row;
  UPDATE public.bbva_movimientos
    SET deleted_at = now(), deleted_by = v_uid
    WHERE anticipo_proveedor_id = p_id AND deleted_at IS NULL;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_row.organization_id, v_uid, COALESCE(v_email,''), 'cancelar_anticipo_proveedor', 'cxp',
            v_row.id, 'Anticipo ' || v_row.id::text,
            jsonb_build_object('motivo', p_motivo, 'monto', v_row.monto, 'moneda', v_row.moneda));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en cancelar_anticipo_proveedor: % %', SQLSTATE, SQLERRM;
  END;
  RETURN v_row;
END;
$$;


--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.vincular_anticipo_embarque(p_id uuid, p_embarque_id uuid DEFAULT NULL::uuid) RETURNS public.anticipos_proveedor
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.anticipos_proveedor;
  v_uid uuid := auth.uid();
  v_email text;
  v_autorizado boolean;
  v_emb_org uuid;
  v_anterior uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  v_autorizado := public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], public.org_scope()
  );
  IF v_autorizado IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_ROL: Sólo administradores, contabilidad o tesorería pueden vincular anticipos.'
      USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.anticipos_proveedor
  WHERE id = p_id AND deleted_at IS NULL;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_NO_EXISTE: El anticipo no existe.';
  END IF;
  IF v_row.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_row.organization_id) THEN
    RAISE EXCEPTION 'LC_ANTICIPO_OTRA_ORG: El anticipo pertenece a otra organización.';
  END IF;
  IF v_row.estado = 'cancelado' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_CANCELADO: No se puede vincular un anticipo cancelado.';
  END IF;
  IF p_embarque_id IS NOT NULL THEN
    SELECT organization_id INTO v_emb_org FROM public.embarques WHERE id = p_embarque_id;
    IF v_emb_org IS NULL OR v_emb_org <> v_row.organization_id THEN
      RAISE EXCEPTION 'LC_ANTICIPO_EMBARQUE_INVALIDO: El embarque no existe o pertenece a otra organización.';
    END IF;
  END IF;
  v_anterior := v_row.embarque_id;
  UPDATE public.anticipos_proveedor
     SET embarque_id = p_embarque_id, updated_at = now()
   WHERE id = p_id
  RETURNING * INTO v_row;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_row.organization_id, v_uid, COALESCE(v_email,''),
            CASE WHEN p_embarque_id IS NULL THEN 'desvincular_anticipo_embarque'
                 ELSE 'vincular_anticipo_embarque' END,
            'cxp', v_row.id, 'Anticipo ' || v_row.id::text,
            jsonb_build_object('embarque_id_anterior', v_anterior, 'embarque_id', p_embarque_id));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en vincular_anticipo_embarque: % %', SQLSTATE, SQLERRM;
  END;
  RETURN v_row;
END;
$$;

--> statement-breakpoint

-- OP116-005. Lotes breves y el mismo cálculo y perímetro que el detalle.
CREATE OR REPLACE FUNCTION public.portal_saldos_facturas_pagadas(p_factura_ids uuid[])
RETURNS TABLE(factura_id uuid, saldo numeric, pagado numeric, notas_credito numeric)
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path TO 'public'
AS $$
BEGIN
  IF cardinality(p_factura_ids) > 200 THEN
    RAISE EXCEPTION 'LC_PORTAL_LOTE_EXCEDIDO: Consulta hasta 200 facturas por lote.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT f.id, s.saldo, s.pagado, s.notas_credito
    FROM public.facturas f
    CROSS JOIN LATERAL public.portal_factura_resumen_saldo(f.id) s
    WHERE f.id = ANY (p_factura_ids)
      AND f.cliente_id IN (SELECT public.current_user_client_ids())
      AND f.estado = 'Pagada' AND f.deleted_at IS NULL;
END;
$$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.portal_saldos_facturas_pagadas(uuid[]) FROM PUBLIC, anon;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.portal_saldos_facturas_pagadas(uuid[]) TO authenticated;

--> statement-breakpoint

-- TR116-001. Las operaciones de superadministración contrastan la empresa visible.
CREATE FUNCTION public.busqueda_global_en_org(p_org uuid, termino text, limite integer)
RETURNS TABLE(id uuid, label text, sublabel text, tipo text, url text)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF p_org IS NULL OR p_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_CAMBIO: vuelve a seleccionar la organización.' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY SELECT * FROM public.busqueda_global(termino, limite);
END $$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.busqueda_global_en_org(uuid,text,integer) FROM PUBLIC, anon, service_role;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.busqueda_global_en_org(uuid,text,integer) TO authenticated;

--> statement-breakpoint

CREATE FUNCTION public.catalogo_desactivados_en_org(p_org uuid, p_catalogo text)
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF p_org IS NULL OR p_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_CAMBIO: vuelve a seleccionar la organización.' USING ERRCODE = 'P0001';
  END IF;
  RETURN ARRAY(SELECT d.item_id FROM public.catalogo_org_desactivado d
    WHERE d.organization_id = p_org AND d.catalogo = p_catalogo);
END $$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.catalogo_desactivados_en_org(uuid,text) FROM PUBLIC, anon, service_role;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.catalogo_desactivados_en_org(uuid,text) TO authenticated;

--> statement-breakpoint

CREATE FUNCTION public.catalogo_activar_en_org(p_org uuid, p_catalogo text, p_item uuid, p_activo boolean)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF p_org IS NULL OR p_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_CAMBIO: vuelve a seleccionar la organización.' USING ERRCODE = 'P0001';
  END IF;
  IF p_activo IS NULL THEN RAISE EXCEPTION 'LC_ACTIVO_REQUERIDO' USING ERRCODE = '22023'; END IF;
  IF p_activo THEN
    DELETE FROM public.catalogo_org_desactivado WHERE organization_id = p_org AND catalogo = p_catalogo AND item_id = p_item;
  ELSE
    INSERT INTO public.catalogo_org_desactivado(organization_id,catalogo,item_id)
      VALUES(p_org,p_catalogo,p_item) ON CONFLICT DO NOTHING;
  END IF;
  IF p_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_CAMBIO: vuelve a seleccionar la organización.' USING ERRCODE = 'P0001';
  END IF;
END $$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.catalogo_activar_en_org(uuid,text,uuid,boolean) FROM PUBLIC, anon, service_role;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.catalogo_activar_en_org(uuid,text,uuid,boolean) TO authenticated;

--> statement-breakpoint

-- RC116-001/002/005. Mismo conjunto de partidas al sumar, liquidar y comprobar el pago.
CREATE OR REPLACE FUNCTION public.crm_generar_liquidacion_broker(p_broker_id uuid, p_periodo text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_org uuid := public.org_scope(); v_total numeric(14,2); v_id uuid; v_ids uuid[];
BEGIN
  IF NOT public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador','tesorero']::public.app_role[], v_org) THEN
    RAISE EXCEPTION 'LC_BROKER_LIQUIDAR_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.crm_brokers WHERE id = p_broker_id AND organization_id = v_org) THEN
    RAISE EXCEPTION 'LC_BROKER_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('comisiones_broker:' || p_broker_id::text, 0));
  -- Sumar después del bloqueo, sin volver a seleccionar partidas en otro snapshot.
  SELECT coalesce(sum(p.comision_mxn), 0), array_agg(p.id) INTO v_total, v_ids
  FROM (
    SELECT id, comision_mxn FROM public.comisiones_broker
    WHERE broker_id = p_broker_id AND organization_id = v_org AND estado = 'Devengada' AND liquidacion_id IS NULL
      AND to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM') = p_periodo
    ORDER BY id FOR UPDATE
  ) p;
  IF v_total <= 0 THEN RAISE EXCEPTION 'LC_BROKER_SIN_DEVENGADO'; END IF;
  INSERT INTO public.liquidaciones_broker (organization_id, broker_id, periodo, total_mxn, creada_por)
  VALUES (v_org, p_broker_id, p_periodo, v_total, auth.uid()) RETURNING id INTO v_id;
  UPDATE public.comisiones_broker SET estado = 'Liquidada', liquidacion_id = v_id, updated_at = now()
   WHERE id = ANY(v_ids) AND organization_id = v_org AND broker_id = p_broker_id;
  RETURN v_id;
END $$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_brokers_recalcular_comisiones() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_org uuid := public.org_scope(); r record; x jsonb; n integer := 0;
BEGIN
  IF NOT public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador']::public.app_role[], v_org) THEN
    RAISE EXCEPTION 'LC_BROKER_LIQUIDAR_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  FOR r IN SELECT c.id, c.embarque_id, d.monto_cobrado_mxn FROM public.comisiones_broker c
             JOIN public.comisiones_devengadas d ON d.id = c.comision_devengada_id
            WHERE c.organization_id = v_org AND c.estado = 'Devengada' AND c.liquidacion_id IS NULL
            ORDER BY c.id FOR UPDATE OF c LOOP
    x := public._broker_monto_renglon(r.embarque_id, r.monto_cobrado_mxn);
    UPDATE public.comisiones_broker SET comision_mxn = coalesce((x->>'monto')::numeric, 0),
           desglose = x->'desglose', porcentaje_aplicado = 0, updated_at = now() WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_pagar_liquidacion_broker(p_id uuid, p_fecha date, p_referencia text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_org uuid := public.org_scope(); v_liq public.liquidaciones_broker%ROWTYPE; v_valida boolean;
BEGIN
  IF NOT public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador','tesorero']::public.app_role[], v_org) THEN
    RAISE EXCEPTION 'LC_BROKER_LIQUIDAR_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL OR length(btrim(coalesce(p_referencia, ''))) = 0 THEN RAISE EXCEPTION 'LC_BROKER_PAGO_DATOS'; END IF;
  SELECT * INTO v_liq FROM public.liquidaciones_broker
    WHERE id = p_id AND organization_id = v_org AND estado = 'Pendiente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_NO_PENDIENTE'; END IF;
  SELECT count(*) > 0 AND sum(p.comision_mxn) = v_liq.total_mxn AND v_liq.total_mxn > 0
         AND bool_and(p.estado = 'Liquidada' AND p.organization_id = v_org AND p.broker_id = v_liq.broker_id)
    INTO v_valida FROM (
      SELECT comision_mxn, estado, organization_id, broker_id FROM public.comisiones_broker
      WHERE liquidacion_id = p_id ORDER BY id FOR UPDATE
    ) p;
  IF v_valida IS NOT TRUE THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_REVISAR'; END IF;
  UPDATE public.liquidaciones_broker SET estado = 'Pagado', fecha_pago = p_fecha, referencia = btrim(p_referencia), updated_at = now()
   WHERE id = p_id AND organization_id = v_org AND estado = 'Pendiente';
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_NO_PENDIENTE'; END IF;
END $$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_brokers_comisiones_resumen() RETURNS TABLE(broker_id uuid, broker text, devengado_mxn numeric, liquidado_pendiente_mxn numeric, pagado_mxn numeric)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT b.id, b.nombre,
    coalesce(sum(c.comision_mxn) FILTER (WHERE c.estado = 'Devengada'), 0),
    coalesce(sum(c.comision_mxn) FILTER (WHERE c.estado = 'Liquidada' AND l.estado = 'Pendiente'), 0),
    coalesce(sum(c.comision_mxn) FILTER (WHERE c.estado IN ('Liquidada','Por recuperar') AND l.estado = 'Pagado'), 0)
    FROM public.crm_brokers b
    LEFT JOIN public.comisiones_broker c ON c.broker_id = b.id AND c.organization_id = b.organization_id
    LEFT JOIN public.liquidaciones_broker l ON l.id = c.liquidacion_id AND l.organization_id = b.organization_id AND l.broker_id = b.id
   WHERE b.organization_id = public.org_scope()
     AND public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador','tesorero','gerente_comercial']::public.app_role[], b.organization_id)
   GROUP BY b.id, b.nombre ORDER BY b.nombre, b.id
$$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.broker_mis_comisiones_pagina(p_pagina integer) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH visibles AS MATERIALIZED (
    SELECT c.id, c.created_at AS fecha, c.comision_mxn, c.estado::text AS estado,
           coalesce(l.estado = 'Pagado', false) AS pagada
      FROM public.comisiones_broker c
      JOIN public.crm_brokers b ON b.id = c.broker_id AND b.organization_id = c.organization_id AND b.user_id = auth.uid()
      JOIN public.facturas f ON f.id = c.factura_id AND f.organization_id = c.organization_id
      LEFT JOIN public.liquidaciones_broker l ON l.id = c.liquidacion_id AND l.organization_id = c.organization_id
  ), pagina AS (
    SELECT * FROM visibles ORDER BY fecha DESC, id
     LIMIT 50 OFFSET greatest(p_pagina, 0)::bigint * 50
  ), detalle AS (
    SELECT p.*, o.nombre AS organizacion, coalesce(cl.nombre, '') AS empresa,
           concat(f.serie, f.numero) AS factura, c.utilidad_prorrateada_mxn AS utilidad_mxn,
           c.porcentaje_aplicado AS porcentaje, c.desglose
      FROM pagina p
      JOIN public.comisiones_broker c ON c.id = p.id
      JOIN public.organizations o ON o.id = c.organization_id
      JOIN public.facturas f ON f.id = c.factura_id
      LEFT JOIN public.clientes cl ON cl.id = f.cliente_id AND cl.organization_id = c.organization_id
  )
  SELECT jsonb_build_object(
    'filas', coalesce((SELECT jsonb_agg(d ORDER BY d.fecha DESC, d.id) FROM detalle d), '[]'::jsonb),
    'total', count(*),
    'totales', jsonb_build_object(
      'pendiente', coalesce(sum(comision_mxn) FILTER (WHERE estado = 'Devengada'), 0),
      'liquidado', coalesce(sum(comision_mxn) FILTER (WHERE estado = 'Liquidada' AND NOT pagada), 0),
      'pagado', coalesce(sum(comision_mxn) FILTER (WHERE estado IN ('Liquidada','Por recuperar') AND pagada), 0)
    ) || CASE WHEN bool_or(estado = 'Por recuperar' AND pagada)
         THEN jsonb_build_object('recuperar', sum(comision_mxn) FILTER (WHERE estado = 'Por recuperar' AND pagada))
         ELSE '{}'::jsonb END
  ) FROM visibles;
$$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_brokers_liquidaciones_revision(p_org uuid)
RETURNS TABLE(id uuid, broker_id uuid, broker text, periodo text, total_mxn numeric, estado text, revision boolean, recuperar_mxn numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT l.id, l.broker_id, b.nombre::text, l.periodo::text, l.total_mxn, l.estado::text,
         (count(c.id) = 0 OR l.total_mxn <= 0 OR sum(c.comision_mxn) IS DISTINCT FROM l.total_mxn OR bool_or(c.estado <> 'Liquidada')),
         coalesce(sum(c.comision_mxn) FILTER (WHERE c.estado = 'Por recuperar' AND l.estado = 'Pagado'), 0)
    FROM public.liquidaciones_broker l
    JOIN public.crm_brokers b ON b.id = l.broker_id AND b.organization_id = l.organization_id
    LEFT JOIN public.comisiones_broker c ON c.liquidacion_id = l.id AND c.organization_id = l.organization_id AND c.broker_id = l.broker_id
   WHERE l.organization_id = p_org AND p_org = public.org_scope()
     AND public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador','tesorero','gerente_comercial']::public.app_role[], p_org)
   GROUP BY l.id, b.nombre
  HAVING l.estado = 'Pendiente' OR (l.estado = 'Pagado' AND bool_or(c.estado = 'Por recuperar'))
   ORDER BY l.created_at, l.id
$$;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.crm_brokers_liquidaciones_revision(uuid) FROM PUBLIC, anon, authenticated;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.crm_brokers_liquidaciones_revision(uuid) TO authenticated;

--> statement-breakpoint

-- RC116-003/004/008. Programación recuperable, liberación previa y actualización de fecha condicional.
CREATE OR REPLACE FUNCTION public.cotizacion_estado_handover_programado(p_cotizacion_id uuid)
RETURNS TABLE(inicio date, pendiente boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO ''
AS $$
  -- La fecha de autorización conserva el diferimiento aun sin fecha capturada.
  SELECT t.vigente_desde,
    c.handover_liberado_at IS NULL AND (
      c.fecha_estimada_operacion IS NOT NULL OR t.vigente_desde > public.fecha_negocio_mx()
      OR (c.autorizada_at IS NOT NULL AND (c.autorizada_at AT TIME ZONE 'America/Mexico_City')::date < t.vigente_desde
          AND NOT EXISTS (SELECT 1 FROM public.cotizacion_handovers h WHERE h.cotizacion_id = c.id AND h.organization_id = c.organization_id))
    )
    FROM public.cotizaciones c
    JOIN public.costeo_tarifas t ON t.id = c.tarifa_id AND t.organization_id = c.organization_id
   WHERE c.id = p_cotizacion_id AND c.deleted_at IS NULL AND c.estado = 'Aceptada'
$$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cotizacion_programar_handover_revisado(
  p_cotizacion_id uuid, p_fecha date, p_fecha_esperada date DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE c public.cotizaciones;
BEGIN
  SELECT * INTO c FROM public.cotizaciones WHERE id = p_cotizacion_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._assert_writer_cotizacion(c.organization_id);
  IF c.fecha_estimada_operacion IS DISTINCT FROM p_fecha_esperada THEN
    RAISE EXCEPTION 'LC_FECHA_HANDOVER_CAMBIO: otra persona actualizó la fecha. Revisa la fecha guardada antes de continuar.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.cotizacion_programar_handover(p_cotizacion_id, p_fecha);
END $$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cotizacion_programar_handover(p_cotizacion_id uuid, p_fecha date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE c public.cotizaciones; v_inicio date;
BEGIN
  SELECT * INTO c FROM public.cotizaciones WHERE id = p_cotizacion_id AND deleted_at IS NULL FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'LC_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._assert_writer_cotizacion(c.organization_id);
  IF c.estado <> 'Aceptada' OR c.handover_liberado_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: sólo cotizaciones aceptadas pendientes de handover' USING ERRCODE = 'P0001';
  END IF;
  SELECT vigente_desde INTO v_inicio FROM public.costeo_tarifas WHERE id = c.tarifa_id;
  IF NOT EXISTS (SELECT 1 FROM public.cotizacion_estado_handover_programado(c.id) p WHERE p.pendiente) THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: la tarifa ya está vigente' USING ERRCODE = 'P0001';
  END IF;
  IF p_fecha IS NULL OR (v_inicio IS NOT NULL AND p_fecha < v_inicio) THEN
    RAISE EXCEPTION 'LC_FECHA_INVALIDA: la fecha estimada no puede ser anterior al inicio de la tarifa' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('lc.handover_programado', '1', true);
  UPDATE public.cotizaciones SET fecha_estimada_operacion = p_fecha,
    notificado_handover_at = CASE WHEN p_fecha IS DISTINCT FROM c.fecha_estimada_operacion THEN NULL ELSE notificado_handover_at END
   WHERE id = c.id;
  PERFORM set_config('lc.handover_programado', '', true);
END $$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._cotizacion_crear_handover() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
  v_coord uuid;
  v_fk text;
  v_msg text;
  v_tipo text;
  v_fijo uuid;
BEGIN
  IF TG_RELID <> 'public.cotizaciones'::regclass OR TG_LEVEL <> 'ROW'
      OR TG_WHEN <> 'AFTER' OR TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'LC_SIN_PERMISO: contexto de handover inválido' USING ERRCODE = '42501';
  END IF;
  IF NEW.autorizada_at IS NULL THEN RETURN NEW; END IF;
  IF OLD.autorizada_at IS NOT NULL
     AND NOT (NEW.estado = 'Aceptada' AND OLD.estado IS DISTINCT FROM NEW.estado AND NEW.tarifa_id IS NOT NULL AND NEW.fecha_estimada_operacion IS NULL)
     AND NOT (OLD.handover_liberado_at IS NULL AND NEW.handover_liberado_at IS NOT NULL) THEN RETURN NEW; END IF;
  -- Tarifa que aún no inicia: el handover espera la liberación manual.
  IF NEW.handover_liberado_at IS NULL AND public._cotizacion_tarifa_futura(NEW.tarifa_id) THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM cotizacion_handovers WHERE cotizacion_id = NEW.id) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('handover:' || NEW.organization_id::text));
  SELECT c.tipo_cliente, c.coordinador_logistico_id INTO v_tipo, v_fijo
    FROM clientes c WHERE c.id = NEW.cliente_id AND c.organization_id = NEW.organization_id;
  IF v_tipo = 'especial' THEN
    -- Clientes especiales: los atiende quien creó la cotización.
    v_coord := NEW.created_by;
  ELSIF v_fijo IS NOT NULL AND EXISTS (SELECT 1 FROM organization_members m
      WHERE m.organization_id = NEW.organization_id AND m.user_id = v_fijo AND m.role = 'coordinador_logistico') THEN
    v_coord := v_fijo;
  ELSE
    SELECT m.user_id INTO v_coord
    FROM organization_members m
    LEFT JOIN LATERAL (
      SELECT max(h.created_at) AS ultima FROM cotizacion_handovers h
      WHERE h.organization_id = m.organization_id AND h.coordinador_id = m.user_id
    ) u ON true
    WHERE m.organization_id = NEW.organization_id AND m.role = 'coordinador_logistico'
    ORDER BY u.ultima NULLS FIRST, m.created_at, m.user_id
    LIMIT 1;
    IF v_coord IS NOT NULL AND NEW.cliente_id IS NOT NULL THEN
      UPDATE clientes SET coordinador_logistico_id = v_coord
       WHERE id = NEW.cliente_id AND organization_id = NEW.organization_id;
    END IF;
  END IF;
  INSERT INTO cotizacion_handovers (organization_id, cotizacion_id, coordinador_id)
  VALUES (NEW.organization_id, NEW.id, v_coord);
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM crm_oportunidades o JOIN crm_leads l ON l.id = o.lead_id
    WHERE o.id = NEW.oportunidad_id AND l.fuente::text = 'Finkargo') THEN 'Sí' ELSE 'No' END INTO v_fk;
  v_msg := format('Cliente: %s | Cliente FK: %s | %s %s | %s → %s | %s | Contenedor: %s x%s | Peso: %s kg | Vol: %s m3 | Seguro: %s',
    COALESCE(NEW.cliente_nombre, NEW.prospecto_empresa, '—'), v_fk, COALESCE(NEW.modo::text, ''), COALESCE(NEW.incoterm::text, ''),
    COALESCE(NEW.origen, '—'), COALESCE(NEW.destino, '—'), COALESCE(NEW.descripcion_mercancia, '—'),
    COALESCE(NEW.tipo_contenedor, '—'), COALESCE(NEW.num_contenedores::text, '—'),
    COALESCE(NEW.peso_kg::text, '—'), COALESCE(NEW.volumen_m3::text, '—'),
    CASE WHEN NEW.seguro THEN 'Sí' ELSE 'No' END);
  INSERT INTO notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  SELECT DISTINCT NEW.organization_id, x.uid, 'handover',
    'Handover ' || COALESCE(NEW.folio, '') || CASE WHEN x.uid = v_coord THEN ' asignado a ti' ELSE '' END,
    v_msg, '/cotizaciones/' || NEW.id, 'cotizacion', NEW.id
  FROM (
    SELECT v_coord AS uid WHERE v_coord IS NOT NULL
    UNION SELECT user_id FROM organization_members WHERE organization_id = NEW.organization_id AND role = 'gerente_operaciones'
  ) x;
  RETURN NEW;
END $$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._embarque_tarifa_aun_no_vigente_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE c public.cotizaciones;
BEGIN
  IF NEW.cotizacion_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.cotizacion_id IS NOT DISTINCT FROM OLD.cotizacion_id THEN
    IF NEW.estado::text IN ('Borrador', 'Cotización', 'Cancelado') OR OLD.estado::text NOT IN ('Borrador', 'Cotización', 'Cancelado') THEN RETURN NEW; END IF;
  END IF;
  SELECT * INTO c FROM public.cotizaciones WHERE id = NEW.cotizacion_id FOR SHARE;
  IF c.handover_liberado_at IS NOT NULL THEN RETURN NEW; END IF;
  IF public._cotizacion_tarifa_futura(c.tarifa_id) THEN
    RAISE EXCEPTION 'LC_TARIFA_AUN_NO_VIGENTE: la tarifa de la cotización aún no inicia' USING ERRCODE = 'P0001';
  END IF;
  IF c.estado = 'Aceptada' AND (c.fecha_estimada_operacion IS NOT NULL OR
       EXISTS (SELECT 1 FROM public.cotizacion_estado_handover_programado(c.id) p WHERE p.pendiente)) THEN
    RAISE EXCEPTION 'LC_HANDOVER_PENDIENTE: libera el handover antes de crear o confirmar el embarque' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

--> statement-breakpoint

DROP TRIGGER IF EXISTS trg_cotizacion_crear_handover ON public.cotizaciones;

--> statement-breakpoint

CREATE TRIGGER trg_cotizacion_crear_handover AFTER UPDATE ON public.cotizaciones FOR EACH ROW WHEN (
  (OLD.autorizada_at IS NULL AND NEW.autorizada_at IS NOT NULL)
  OR (OLD.handover_liberado_at IS NULL AND NEW.handover_liberado_at IS NOT NULL)
  OR (NEW.estado = 'Aceptada' AND OLD.estado IS DISTINCT FROM NEW.estado AND NEW.tarifa_id IS NOT NULL AND NEW.fecha_estimada_operacion IS NULL)
) EXECUTE FUNCTION public._cotizacion_crear_handover();

--> statement-breakpoint

DROP TRIGGER IF EXISTS trg_embarque_tarifa_aun_no_vigente ON public.embarques;

--> statement-breakpoint

CREATE TRIGGER trg_embarque_tarifa_aun_no_vigente BEFORE INSERT OR UPDATE OF estado, cotizacion_id ON public.embarques FOR EACH ROW EXECUTE FUNCTION public._embarque_tarifa_aun_no_vigente_guard();

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.cotizacion_estado_handover_programado(uuid) FROM PUBLIC, anon, authenticated;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.cotizacion_estado_handover_programado(uuid) TO authenticated;

--> statement-breakpoint

REVOKE ALL ON FUNCTION public.cotizacion_programar_handover_revisado(uuid,date,date) FROM PUBLIC, anon, authenticated;

--> statement-breakpoint

GRANT EXECUTE ON FUNCTION public.cotizacion_programar_handover_revisado(uuid,date,date) TO authenticated;

--> statement-breakpoint

-- OP116-002: al copiar una tarifa propia vigente, incluir su escala de peso.
-- La escritura conserva el límite de borrador/rechazada de costeo_tramos_write_org.
CREATE POLICY costeo_tramos_select_agente_propio
ON public.costeo_tarifa_tramos FOR SELECT TO authenticated
USING (
  (SELECT public.has_role((SELECT auth.uid()), 'agente_carga'::public.app_role))
  AND organization_id = (SELECT public.current_agente_org())
  AND EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    WHERE t.id = costeo_tarifa_tramos.tarifa_id
      AND t.organization_id = costeo_tarifa_tramos.organization_id
      AND t.agente_id = (SELECT public.current_agente_id())
  )
);
