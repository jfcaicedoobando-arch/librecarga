DROP FUNCTION public.reasignar_coordinador_handover(uuid, uuid);
--> statement-breakpoint
CREATE FUNCTION public.reasignar_coordinador_handover(p_cotizacion_id uuid, p_coordinador_id uuid, p_request_id uuid, p_coordinador_previo uuid DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE v_org uuid; v_scope uuid := public.org_scope(); v_folio text; v_actual uuid; v_cached jsonb; v_payload jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_scope IS NULL OR NOT public._puede_asignar_coordinador(v_scope) THEN
    RAISE EXCEPTION 'LC_SIN_PERMISO: sólo gerente de operaciones o administración de la empresa activa' USING ERRCODE = '42501';
  END IF;
  SELECT h.organization_id, c.folio, h.coordinador_id INTO v_org, v_folio, v_actual FROM public.cotizacion_handovers h
    JOIN public.cotizaciones c ON c.id = h.cotizacion_id AND c.organization_id = h.organization_id
    WHERE h.cotizacion_id = p_cotizacion_id AND h.organization_id = v_scope FOR UPDATE OF h, c;
  IF v_org IS NULL THEN RAISE EXCEPTION 'LC_HANDOVER_NO_EXISTE: la cotización no tiene handover' USING ERRCODE = 'P0001'; END IF;
  IF NOT public._puede_asignar_coordinador(v_org) THEN
    RAISE EXCEPTION 'LC_SIN_PERMISO: sólo gerente de operaciones o administración' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organization_members
      WHERE organization_id = v_org AND user_id = p_coordinador_id AND role IN ('coordinador_logistico','gerente_operaciones')) THEN
    RAISE EXCEPTION 'LC_COORDINADOR_INVALIDO: el usuario no pertenece a Operaciones' USING ERRCODE = 'P0001';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'LC_SOLICITUD_REQUERIDA: falta la referencia de la operación' USING ERRCODE = '22023';
  END IF;
  v_payload := jsonb_build_object('organizacion', v_org, 'cotizacion', p_cotizacion_id,
    'anterior', p_coordinador_previo, 'nuevo', p_coordinador_id);
  v_cached := public.idempotency_claim(p_request_id, 'reasignar_coordinador_handover');
  IF v_cached IS NOT NULL THEN
    IF v_cached IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'LC_SOLICITUD_DISTINTA: la referencia ya corresponde a otra reasignación' USING ERRCODE = '22023';
    END IF;
    RETURN;
  END IF;
  IF v_actual IS DISTINCT FROM p_coordinador_previo THEN
    RAISE EXCEPTION 'LC_HANDOVER_CAMBIO: otro usuario actualizó el coordinador. Revisa la asignación actual.' USING ERRCODE = '40001';
  END IF;
  PERFORM public.idempotency_store(p_request_id, v_payload);
  IF v_actual IS NOT DISTINCT FROM p_coordinador_id THEN RETURN; END IF;
  UPDATE public.cotizacion_handovers SET coordinador_id = p_coordinador_id WHERE cotizacion_id = p_cotizacion_id AND organization_id = v_org;
  INSERT INTO notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  VALUES (v_org, p_coordinador_id, 'handover', 'Handover ' || COALESCE(v_folio, '') || ' asignado a ti',
    'Operaciones te reasignó esta operación.', '/cotizaciones/' || p_cotizacion_id, 'cotizacion', p_cotizacion_id);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reasignar_coordinador_handover(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reasignar_coordinador_handover(uuid, uuid, uuid, uuid) TO authenticated, service_role;
