-- Preserve the existing restore authority and timestamp-based cascade. The
-- parent must be active before its financial children can be reactivated.
CREATE OR REPLACE FUNCTION public.restaurar_embarque_cascade(p_embarque_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_locked_org uuid;
  v_deleted_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  SELECT organization_id INTO v_org
    FROM public.embarques
   WHERE id = p_embarque_id AND deleted_at IS NOT NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado en papelera';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'Permisos insuficientes' USING ERRCODE = '42501';
  END IF;
  PERFORM public._h14_mutex_baja_embarque(v_org, true);
  SELECT organization_id, deleted_at INTO v_locked_org, v_deleted_at
    FROM public.embarques WHERE id = p_embarque_id FOR UPDATE;
  IF NOT FOUND OR v_deleted_at IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado en papelera';
  END IF;
  IF v_locked_org IS DISTINCT FROM v_org THEN
    RAISE EXCEPTION 'LC_EMBARQUE_EN_USO: el embarque cambió de organización; consulta el estado y vuelve a intentarlo'
      USING ERRCODE = '55P03';
  END IF;
  IF auth.uid() IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF v_locked_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_locked_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
       v_locked_org
     ) THEN
    RAISE EXCEPTION 'Permisos insuficientes' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.papelera_restore', 'on', true);
  UPDATE public.embarques SET deleted_at = NULL, deleted_by = NULL WHERE id = p_embarque_id;
  UPDATE public.conceptos_venta       SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.conceptos_costo       SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.documentos_embarque   SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.notas_embarque        SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.eventos_embarque      SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.embarque_contenedores SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.facturas              SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.seguros_embarque      SET deleted_at = NULL                    WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.almacenaje_servicios  SET deleted_at = NULL, deleted_by = NULL, updated_at = now() WHERE embarque_id = p_embarque_id AND organization_id = v_locked_org AND deleted_at = v_deleted_at;
  PERFORM set_config('app.papelera_restore', 'off', true);
END;
$$;