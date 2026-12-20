CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_ingreso(p_servicio_id uuid, p_fecha date, p_request_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  s public.almacenaje_servicios;
BEGIN
  IF p_fecha IS NULL OR p_request_id IS NULL OR p_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_ALMACEN_FECHA_INVALIDA' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = p_servicio_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR s.embarque_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._almacenaje_assert_operacion(s.organization_id);
  IF s.ingreso_request_id = p_request_id OR s.fecha_ingreso_real = p_fecha THEN
    RETURN jsonb_build_object('id', s.id, 'replay', true);
  END IF;
  IF s.fecha_ingreso_real IS NOT NULL OR s.cargos_confirmados_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_INGRESO_INMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.almacenaje_servicios
     SET fecha_ingreso_real = p_fecha, ingreso_request_id = p_request_id, updated_at = now()
   WHERE id = s.id;
  INSERT INTO public.eventos_embarque (organization_id, embarque_id, tipo, descripcion, fecha)
    VALUES (
      s.organization_id,
      s.embarque_id,
      'Otro',
      'Ingreso confirmado en almacén proveedor',
      (p_fecha + time '12:00') AT TIME ZONE 'America/Mexico_City'
    );
  PERFORM public.registrar_bitacora(
    'embarques', 'almacenaje_ingreso_confirmado', s.embarque_id, '',
    jsonb_build_object('servicio_id', s.id, 'fecha_ingreso', p_fecha), s.organization_id, auth.uid()
  );
  RETURN jsonb_build_object('id', s.id, 'fecha_ingreso_real', p_fecha, 'replay', false);
END $$;

REVOKE ALL ON FUNCTION public.almacenaje_confirmar_ingreso(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.almacenaje_confirmar_ingreso(uuid, date, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.almacenaje_solicitar_salida(p_servicio_id uuid, p_fecha date, p_comentario text, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s public.almacenaje_servicios;
  e public.embarques;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL
     OR NOT public.has_role(auth.uid(), 'cliente'::public.app_role)
     OR p_fecha IS NULL
     OR p_request_id IS NULL
     OR p_fecha < public.fecha_negocio_mx()
     OR length(COALESCE(p_comentario, '')) > 500 THEN
    RAISE EXCEPTION 'LC_ALMACEN_SOLICITUD_INVALIDA' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = p_servicio_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR s.embarque_id IS NULL OR s.fecha_ingreso_real IS NULL OR s.fecha_salida_real IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_NO_DISPONIBLE' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO e FROM public.embarques
    WHERE id = s.embarque_id AND deleted_at IS NULL AND cliente_id IN (SELECT public.current_user_client_ids());
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;

  SELECT id INTO v_id FROM public.almacenaje_salidas
    WHERE request_id = p_request_id AND solicitado_por = auth.uid() AND servicio_id = s.id;
  IF v_id IS NOT NULL THEN RETURN jsonb_build_object('id', v_id, 'replay', true); END IF;

  INSERT INTO public.almacenaje_salidas (
    organization_id, servicio_id, cliente_id, fecha_solicitada, comentario, solicitado_por, request_id
  ) VALUES (
    s.organization_id, s.id, e.cliente_id, p_fecha, NULLIF(btrim(COALESCE(p_comentario, '')), ''), auth.uid(), p_request_id
  ) RETURNING id INTO v_id;

  INSERT INTO public.notificaciones_internas (
    organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id
  )
  SELECT DISTINCT
    s.organization_id,
    x.usuario_id,
    'almacenaje_salida_solicitada',
    'Salida de almacenaje solicitada',
    e.cliente_nombre || ' solicita salida para ' || COALESCE(e.expediente, 'su servicio'),
    '/embarques/' || e.id || '?tab=almacenaje',
    'almacenaje_servicio',
    s.id
  FROM (
    SELECT h.coordinador_id AS usuario_id
      FROM public.cotizacion_handovers h
     WHERE h.cotizacion_id = s.cotizacion_id AND h.coordinador_id IS NOT NULL
    UNION
    SELECT om.user_id FROM public.organization_members om
     WHERE om.organization_id = s.organization_id AND om.role IN ('gerente_operaciones', 'coordinador_logistico')
  ) x;

  RETURN jsonb_build_object('id', v_id, 'estado', 'solicitada', 'replay', false);
END $$;

REVOKE ALL ON FUNCTION public.almacenaje_solicitar_salida(uuid, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.almacenaje_solicitar_salida(uuid, date, text, uuid) TO authenticated;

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
