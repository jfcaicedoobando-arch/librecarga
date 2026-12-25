-- El borrado físico de facturas está prohibido. Mantener la RPC existente,
-- con baja lógica atómica de borrador/conceptos y liberación de proformas.
CREATE OR REPLACE FUNCTION public.eliminar_factura_borrador(p_factura_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_factura                public.facturas;
  v_caller_org             uuid;
  v_candidatas             uuid[] := ARRAY[]::uuid[];
  v_revertidas             uuid[] := ARRAY[]::uuid[];
  v_conservadas            uuid[] := ARRAY[]::uuid[];
  v_pid                    uuid;
  v_tiene_hermano_vivo     boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida' USING ERRCODE = '42501';
  END IF;
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'factura_id es obligatorio';
  END IF;
  SELECT * INTO v_factura FROM public.facturas WHERE id = p_factura_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Factura no encontrada';
  END IF;
  IF v_factura.estado <> 'Borrador'::estado_factura THEN
    RAISE EXCEPTION 'Sólo se pueden eliminar facturas en estado Borrador (estado actual: %)', v_factura.estado;
  END IF;
  IF v_factura.facturapi_id IS NOT NULL OR v_factura.uuid_fiscal IS NOT NULL THEN
    RAISE EXCEPTION 'La factura ya fue timbrada y no puede eliminarse';
  END IF;
  v_caller_org := public.current_user_org_id();
  IF NOT (public.has_role(auth.uid(), 'admin_org'::app_role)
          OR public.has_role(auth.uid(), 'contador'::app_role)
          OR public.has_role(auth.uid(), 'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'No tienes permiso para eliminar borradores de factura';
  END IF;
  IF NOT public.has_role(auth.uid(), 'super_admin'::app_role)
     AND v_factura.organization_id IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'No puedes eliminar borradores de otra organización';
  END IF;
  PERFORM public._assert_writer(v_factura.organization_id);
  IF v_factura.deleted_at IS NOT NULL THEN
    RETURN;
  END IF;
  IF v_factura.facturapi_pendiente_id IS NOT NULL
     OR v_factura.snapshot_emision IS NOT NULL THEN
    RAISE EXCEPTION 'La factura tiene una emisión pendiente o registrada y no puede eliminarse';
  END IF;
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_candidatas
  FROM public.proformas
  WHERE factura_id = p_factura_id OR factura_secundaria_id = p_factura_id;
  IF v_factura.proforma_id IS NOT NULL THEN
    v_candidatas := array(SELECT DISTINCT unnest(v_candidatas || ARRAY[v_factura.proforma_id]));
  END IF;
  v_candidatas := array(
    SELECT DISTINCT x
    FROM unnest(
      v_candidatas || COALESCE(
        (
          SELECT array_agg(DISTINCT cf.proforma_id_origen)
          FROM public.conceptos_factura cf
          WHERE cf.factura_id = p_factura_id
            AND cf.proforma_id_origen IS NOT NULL
            AND cf.deleted_at IS NULL
        ),
        ARRAY[]::uuid[]
      )
    ) AS t(x)
    WHERE x IS NOT NULL
  );
  PERFORM id FROM public.proformas
   WHERE id = ANY(v_candidatas)
   ORDER BY id FOR UPDATE;
  IF array_length(v_candidatas, 1) IS NOT NULL THEN
    FOREACH v_pid IN ARRAY v_candidatas LOOP
      SELECT EXISTS (
        SELECT 1
        FROM public.facturas f
        WHERE f.id <> p_factura_id
          AND f.deleted_at IS NULL
          AND f.estado NOT IN ('Cancelada'::estado_factura, 'Sustituida'::estado_factura)
          AND (
            f.proforma_id = v_pid
            OR EXISTS (
              SELECT 1 FROM public.proformas p
              WHERE p.id = v_pid AND f.id IN (p.factura_id, p.factura_secundaria_id)
            )
            OR EXISTS (
              SELECT 1
              FROM public.conceptos_factura cf
              WHERE cf.factura_id = f.id
                AND cf.proforma_id_origen = v_pid
                AND cf.deleted_at IS NULL
            )
          )
      ) INTO v_tiene_hermano_vivo;
      IF v_tiene_hermano_vivo THEN
        v_conservadas := v_conservadas || v_pid;
      ELSE
        v_revertidas := v_revertidas || v_pid;
      END IF;
    END LOOP;
  END IF;
  IF array_length(v_revertidas, 1) IS NOT NULL THEN
    UPDATE public.proformas
       SET factura_id            = NULL,
           factura_secundaria_id = NULL,
           estado_proforma       = 'pendiente',
           fecha_facturacion     = NULL,
           updated_at            = now()
     WHERE id = ANY(v_revertidas);
  END IF;
  UPDATE public.proformas
     SET factura_id = CASE WHEN factura_id = p_factura_id THEN NULL ELSE factura_id END,
         factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN NULL ELSE factura_secundaria_id END,
         updated_at = now()
   WHERE id = ANY(v_conservadas)
     AND (factura_id = p_factura_id OR factura_secundaria_id = p_factura_id);
  UPDATE public.conceptos_factura
     SET deleted_at = now(), deleted_by = auth.uid()
   WHERE factura_id = p_factura_id AND deleted_at IS NULL;
  UPDATE public.facturas
     SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
   WHERE id = p_factura_id;
  IF v_factura.sustituye_a IS NOT NULL THEN
    UPDATE public.factura_embarques SET activa = false
     WHERE factura_id = p_factura_id AND organization_id = v_factura.organization_id AND activa;
    UPDATE public.facturas
       SET sustituida_por = NULL
     WHERE id = v_factura.sustituye_a
       AND sustituida_por = p_factura_id;
  END IF;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  )
  VALUES (
    v_factura.organization_id, auth.uid(),
    (SELECT email FROM auth.users WHERE id = auth.uid()),
    'factura.borrador_eliminado', 'facturacion', p_factura_id, v_factura.numero,
    jsonb_build_object(
      'proformas_revertidas', v_revertidas,
      'proformas_conservadas_por_sibling', v_conservadas,
      'origen', v_factura.origen,
      'baja_logica', true,
      'total_antes_de_baja', v_factura.total
    )
  );
END $$;
