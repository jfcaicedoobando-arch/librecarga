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
