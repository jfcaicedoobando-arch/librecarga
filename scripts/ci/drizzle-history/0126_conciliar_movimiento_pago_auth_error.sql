-- #22.3: separar error de autorización (42501) del conflicto de concurrencia (LC_CONCILIACION_CONCURRENTE)
-- en public.conciliar_movimiento_pago (partiendo de 0123_correcciones_auditoria_integral.sql).
CREATE OR REPLACE FUNCTION public.conciliar_movimiento_pago(p_mov uuid, p_tipo text, p_pago uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_org uuid := public.org_scope();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  IF p_tipo IS NULL OR p_tipo NOT IN ('cxp', 'cxc') OR p_pago IS NULL THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_TRANSICION_INVALIDA: faltan los datos de la conciliación';
  END IF;

  IF v_org IS NULL
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       v_actor,
       ARRAY['admin','admin_org','super_admin','tesorero','contador','auxiliar_contable']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'Permiso denegado para conciliar movimientos bancarios' USING ERRCODE = '42501';
  END IF;

  UPDATE public.bbva_movimientos
  SET pago_factura_id = CASE WHEN p_tipo = 'cxc' THEN p_pago END,
      pago_proveedor_id = CASE WHEN p_tipo = 'cxp' THEN p_pago END,
      estado_conciliacion = 'Conciliado',
      conciliado_por = v_actor,
      conciliado_at = now()
  WHERE id = p_mov AND deleted_at IS NULL AND estado_conciliacion = 'Pendiente'
    AND public.rls_tenant_scope_ok(organization_id)
    AND organization_id = v_org
    AND public.has_any_role_in_org_exact(
      v_actor,
      ARRAY['admin','admin_org','super_admin','tesorero','contador','auxiliar_contable']::public.app_role[],
      organization_id
    )
  RETURNING organization_id INTO v_org;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_CONCILIACION_CONCURRENTE';
  END IF;

  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, modulo, accion, entidad_id, detalles
  ) VALUES (
    v_org, v_actor,
    COALESCE((SELECT email FROM auth.users WHERE id = v_actor), ''),
    'tesoreria', 'Concilió movimiento bancario', p_mov,
    jsonb_build_object('tipo', p_tipo, 'pago_id', p_pago)
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.conciliar_movimiento_pago(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.conciliar_movimiento_pago(uuid,text,uuid) TO authenticated;
