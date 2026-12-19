CREATE OR REPLACE FUNCTION public._almacenaje_sync_cotizacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_proveedor_id uuid := NULL;
  v_unidad text := NULL;
  v_periodicidad text := NULL;
  v_minimo numeric := NULL;
  v_id uuid;
BEGIN
  IF NEW.almacenaje_tarifa_id IS NOT NULL THEN
    SELECT t.proveedor_id, t.almacenaje_unidad_cobro, t.almacenaje_periodicidad, COALESCE(t.minimo, 0)
      INTO v_proveedor_id, v_unidad, v_periodicidad, v_minimo
      FROM public.costeo_tarifas t
     WHERE t.id = NEW.almacenaje_tarifa_id
       AND t.organization_id = NEW.organization_id
       AND t.modo = 'Almacenaje';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_ALMACEN_TARIFA_INVALIDA' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF NEW.modo = 'Almacenaje' OR NEW.almacenaje_tarifa_id IS NOT NULL OR NEW.pricing_solicitud_id IS NOT NULL THEN
    SELECT id INTO v_id
      FROM public.almacenaje_servicios
     WHERE organization_id = NEW.organization_id
       AND (cotizacion_id = NEW.id OR (NEW.pricing_solicitud_id IS NOT NULL AND solicitud_pricing_id = NEW.pricing_solicitud_id))
       AND deleted_at IS NULL
     ORDER BY created_at
     LIMIT 1
     FOR UPDATE;
    IF v_id IS NULL AND (NEW.modo = 'Almacenaje' OR NEW.almacenaje_tarifa_id IS NOT NULL) THEN
      INSERT INTO public.almacenaje_servicios (
        organization_id, solicitud_pricing_id, cotizacion_id, proveedor_id, tarifa_id,
        fecha_ingreso_estimada, fecha_salida_estimada, cantidad_unidades, unidad_cobro,
        periodicidad, minimo, notas, created_by
      ) VALUES (
        NEW.organization_id, NEW.pricing_solicitud_id, NEW.id, v_proveedor_id, NEW.almacenaje_tarifa_id,
        NEW.almacenaje_fecha_ingreso, NEW.almacenaje_fecha_salida, COALESCE(NEW.almacenaje_cantidad, 1),
        COALESCE(v_unidad, 'Servicio'), COALESCE(v_periodicidad, 'Diaria'),
        COALESCE(v_minimo, 0), NEW.almacenaje_notas, auth.uid()
      );
    ELSIF v_id IS NOT NULL THEN
      UPDATE public.almacenaje_servicios
         SET cotizacion_id = NEW.id,
             proveedor_id = COALESCE(v_proveedor_id, proveedor_id),
             tarifa_id = COALESCE(NEW.almacenaje_tarifa_id, tarifa_id),
             fecha_ingreso_estimada = COALESCE(NEW.almacenaje_fecha_ingreso, fecha_ingreso_estimada),
             fecha_salida_estimada = COALESCE(NEW.almacenaje_fecha_salida, fecha_salida_estimada),
             cantidad_unidades = COALESCE(NEW.almacenaje_cantidad, cantidad_unidades),
             unidad_cobro = COALESCE(v_unidad, unidad_cobro),
             periodicidad = COALESCE(v_periodicidad, periodicidad),
             minimo = COALESCE(v_minimo, minimo),
             notas = COALESCE(NEW.almacenaje_notas, notas),
             updated_at = now()
       WHERE id = v_id
         AND organization_id = NEW.organization_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public._almacenaje_sync_cotizacion() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._almacenaje_sync_cotizacion() TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.almacenaje_resolver_salida(p_salida_id uuid, p_decision text, p_fecha_real date, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.almacenaje_salidas;
  s public.almacenaje_servicios;
BEGIN
  IF p_decision NOT IN ('confirmada', 'rechazada') THEN
    RAISE EXCEPTION 'LC_ALMACEN_DECISION_INVALIDA' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.almacenaje_salidas WHERE id = p_salida_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_SOLICITUD_NO_ENCONTRADA' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._almacenaje_assert_operacion(r.organization_id);
  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = r.servicio_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;

  IF r.estado <> 'solicitada' THEN
    RETURN jsonb_build_object('id', r.id, 'estado', r.estado, 'replay', true);
  END IF;
  IF p_decision = 'rechazada' AND (length(btrim(COALESCE(p_motivo, ''))) < 5 OR length(p_motivo) > 500) THEN
    RAISE EXCEPTION 'LC_ALMACEN_MOTIVO_REQUERIDO' USING ERRCODE = 'P0001';
  END IF;
  IF p_decision = 'confirmada' AND (
    p_fecha_real IS NULL
    OR s.fecha_ingreso_real IS NULL
    OR p_fecha_real < s.fecha_ingreso_real
    OR p_fecha_real > public.fecha_negocio_mx()
    OR s.cargos_confirmados_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'LC_ALMACEN_FECHA_INVALIDA' USING ERRCODE = '22023';
  END IF;

  UPDATE public.almacenaje_salidas
     SET estado = p_decision,
         resuelto_por = auth.uid(),
         resuelto_at = now(),
         motivo_rechazo = CASE WHEN p_decision = 'rechazada' THEN btrim(p_motivo) ELSE NULL END,
         updated_at = now()
   WHERE id = r.id;
  IF p_decision = 'confirmada' THEN
    UPDATE public.almacenaje_servicios SET fecha_salida_real = p_fecha_real, updated_at = now() WHERE id = s.id;
  END IF;

  INSERT INTO public.notificaciones_cliente (organization_id, cliente_id, embarque_id, tipo, titulo, mensaje, url)
  VALUES (
    s.organization_id,
    r.cliente_id,
    s.embarque_id,
    'almacenaje_salida_' || p_decision,
    'Salida de almacenaje ' || CASE WHEN p_decision = 'confirmada' THEN 'confirmada' ELSE 'rechazada' END,
    CASE
      WHEN p_decision = 'confirmada' THEN 'Tu salida quedó confirmada para el ' || to_char(p_fecha_real, 'DD/MM/YYYY')
      ELSE 'Motivo: ' || btrim(p_motivo)
    END,
    '/portal/almacenaje/' || s.id
  );
  PERFORM public.registrar_bitacora(
    'embarques', 'almacenaje_salida_' || p_decision, s.embarque_id, '',
    jsonb_build_object('servicio_id', s.id, 'salida_id', r.id, 'fecha_salida', p_fecha_real, 'motivo', p_motivo),
    s.organization_id, auth.uid()
  );
  RETURN jsonb_build_object('id', r.id, 'estado', p_decision, 'replay', false);
END $$;

REVOKE ALL ON FUNCTION public.almacenaje_resolver_salida(uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.almacenaje_resolver_salida(uuid, text, date, text) TO authenticated, service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.eliminar_demoras_auto(p_embarque_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_uemail text;
  v_now timestamptz := now();
  v_embarque public.embarques;
  v_org uuid;
  v_bloqueados_venta jsonb;
  v_bloqueados_costo jsonb;
  v_costo integer := 0;
  v_venta integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_embarque_id IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_embarque_id::text));

  SELECT * INTO v_embarque
    FROM public.embarques e
   WHERE e.id = p_embarque_id
     AND e.deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embarque no encontrado' USING ERRCODE = 'P0002';
  END IF;

  v_org := v_embarque.organization_id;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY[
         'admin',
         'admin_org',
         'super_admin',
         'gerente_operaciones',
         'coordinador_logistico',
         'operador',
         'contador',
         'tesorero'
       ]::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cv.id,
    'descripcion', cv.descripcion,
    'estado_facturacion', cv.estado_facturacion,
    'proforma_id', cv.proforma_id
  )), '[]'::jsonb)
  INTO v_bloqueados_venta
  FROM public.conceptos_venta cv
  WHERE cv.embarque_id = p_embarque_id
    AND cv.organization_id = v_org
    AND cv.origen = 'demoras_auto'
    AND cv.deleted_at IS NULL
    AND COALESCE(cv.estado_facturacion, 'pendiente') IN ('en_proforma', 'facturado');

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cc.id,
    'concepto', cc.concepto,
    'estado_liquidacion', cc.estado_liquidacion
  )), '[]'::jsonb)
  INTO v_bloqueados_costo
  FROM public.conceptos_costo cc
  WHERE cc.embarque_id = p_embarque_id
    AND cc.organization_id = v_org
    AND cc.origen = 'demoras_auto'
    AND cc.deleted_at IS NULL
    AND EXISTS (
      SELECT 1
        FROM public.proveedor_facturas_conceptos pfc
        JOIN public.proveedor_facturas pf ON pf.id = pfc.proveedor_factura_id
       WHERE pfc.concepto_costo_id = cc.id
         AND pf.deleted_at IS NULL
         AND pf.estado <> 'Cancelada'
    );

  IF jsonb_array_length(v_bloqueados_venta) > 0 OR jsonb_array_length(v_bloqueados_costo) > 0 THEN
    RAISE EXCEPTION 'LC_DEMORAS_BLOQUEADAS: hay conceptos de demoras ya en proforma/factura/CxP'
      USING ERRCODE = 'P0001',
        HINT = jsonb_build_object(
          'embarque_id', p_embarque_id,
          'expediente', v_embarque.expediente,
          'conceptos_venta_bloqueados', v_bloqueados_venta,
          'conceptos_costo_bloqueados', v_bloqueados_costo
        )::text;
  END IF;

  UPDATE public.conceptos_costo
     SET deleted_at = v_now,
         deleted_by = v_uid
   WHERE embarque_id = p_embarque_id
     AND organization_id = v_org
     AND origen = 'demoras_auto'
     AND deleted_at IS NULL;
  GET DIAGNOSTICS v_costo = ROW_COUNT;

  UPDATE public.conceptos_venta
     SET deleted_at = v_now,
         deleted_by = v_uid
   WHERE embarque_id = p_embarque_id
     AND organization_id = v_org
     AND origen = 'demoras_auto'
     AND deleted_at IS NULL;
  GET DIAGNOSTICS v_venta = ROW_COUNT;

  BEGIN
    SELECT email INTO v_uemail FROM auth.users WHERE id = v_uid;
  EXCEPTION WHEN OTHERS THEN v_uemail := NULL;
  END;

  INSERT INTO public.bitacora_actividad
    (usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles, organization_id)
  VALUES
    (v_uid, COALESCE(v_uemail, ''), 'eliminar_demoras_auto', 'embarques', p_embarque_id, v_embarque.expediente,
     jsonb_build_object('eliminados_costo', v_costo, 'eliminados_venta', v_venta),
     v_org);

  RETURN jsonb_build_object(
    'eliminados_costo', v_costo,
    'eliminados_venta', v_venta
  );
END;
$$;

REVOKE ALL ON FUNCTION public.eliminar_demoras_auto(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eliminar_demoras_auto(uuid) TO authenticated, service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.eliminar_embarque_completo(p_embarque_id uuid)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_uemail text;
  v_now timestamptz := now();
  v_id uuid;
  v_expediente text;
  v_label text;
  v_org uuid;
  v_org_mutex uuid;
  v_cotizacion_id uuid;
  v_estado text;
  v_cerrado_at timestamptz;
  v_remaining integer;
  v_motivos jsonb;
BEGIN
  -- Authorize before looking at lock state. Preserve existing legacy-role and
  -- global Super Admin authority, rejecting a nullable guard explicitly.
  v_org_mutex := public._h14_assert_actor_baja_embarque(p_embarque_id);
  PERFORM public._h14_mutex_baja_embarque(v_org_mutex, true);
  SELECT id, expediente, organization_id, cotizacion_id, estado::text, cerrado_at
    INTO v_id, v_expediente, v_org, v_cotizacion_id, v_estado, v_cerrado_at
    FROM public.embarques WHERE id = p_embarque_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Embarque no encontrado'; END IF;
  IF v_org IS DISTINCT FROM v_org_mutex THEN
    RAISE EXCEPTION 'LC_EMBARQUE_EN_USO: el embarque cambió de organización; consulta el estado y vuelve a intentarlo'
      USING ERRCODE = '55P03';
  END IF;
  -- A waiter must recheck roles and use a new RC snapshot after acquiring locks.
  PERFORM public._h14_assert_actor_baja_embarque(p_embarque_id);
  v_motivos := public._h14_dependencias_baja_embarque(p_embarque_id, v_org,
    v_org = public.current_user_org_id());
  IF v_motivos IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin acceso al embarque' USING ERRCODE = '42501';
  END IF;
  v_label := v_motivos->>'expediente';
  IF (v_motivos->>'bloqueado')::boolean IS TRUE THEN
    RAISE EXCEPTION 'LC_EMBARQUE_BLOQUEADO: el embarque % tiene dependencias fiscales o está cerrado', v_label
      USING HINT = v_motivos::text, ERRCODE = '23514';
  END IF;

  UPDATE public.conceptos_venta        SET deleted_at = v_now, deleted_by = v_uid WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.conceptos_costo        SET deleted_at = v_now, deleted_by = v_uid WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.documentos_embarque    SET deleted_at = v_now, deleted_by = v_uid WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.notas_embarque         SET deleted_at = v_now, deleted_by = v_uid WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.eventos_embarque       SET deleted_at = v_now, deleted_by = v_uid WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.embarque_contenedores  SET deleted_at = v_now, deleted_by = v_uid WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.seguros_embarque       SET deleted_at = v_now                    WHERE embarque_id = p_embarque_id AND deleted_at IS NULL;
  UPDATE public.almacenaje_servicios   SET deleted_at = v_now, deleted_by = v_uid, updated_at = v_now WHERE embarque_id = p_embarque_id AND organization_id = v_org AND deleted_at IS NULL;

  UPDATE public.embarques
     SET deleted_at = v_now, deleted_by = v_uid
   WHERE id = p_embarque_id AND deleted_at IS NULL;

  IF v_cotizacion_id IS NOT NULL THEN
    SELECT count(*) INTO v_remaining
    FROM public.embarques
    WHERE cotizacion_id = v_cotizacion_id AND deleted_at IS NULL;

    IF v_remaining = 0 THEN
      UPDATE public.cotizaciones
         SET estado = 'Aceptada',
             embarque_id = NULL,
             updated_at = now()
       WHERE id = v_cotizacion_id
         AND (estado <> 'Aceptada' OR embarque_id IS NOT NULL);

      UPDATE public.embarques
         SET cotizacion_id = NULL
       WHERE id = p_embarque_id
         AND cotizacion_id IS NOT NULL;
    END IF;
  END IF;

  BEGIN
    SELECT email INTO v_uemail FROM auth.users WHERE id = v_uid;
  EXCEPTION WHEN OTHERS THEN v_uemail := NULL;
  END;

  IF v_uid IS NOT NULL THEN
    INSERT INTO public.bitacora_actividad
      (usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles, organization_id)
    VALUES
      (v_uid, v_uemail, 'eliminar_embarque', 'embarques', p_embarque_id, v_label,
       jsonb_build_object(
         'cotizacion_revertida', (v_cotizacion_id IS NOT NULL AND v_remaining = 0),
         'estado_previo', v_estado
       ),
       v_org);
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.eliminar_embarque_completo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eliminar_embarque_completo(uuid) TO authenticated, service_role, postgres;
