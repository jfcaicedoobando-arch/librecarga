CREATE OR REPLACE FUNCTION public.embarque_admin_pendientes_resumen(p_embarque_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_cxc_pendiente numeric := 0;
  v_cxp_pendiente numeric := 0;
  v_docs_faltantes int := 0;
  v_venta_no_facturada numeric := 0;
  v_pendientes int := 0;
BEGIN
  SELECT e.organization_id INTO v_org
  FROM public.embarques e
  WHERE e.id = p_embarque_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'pendientes', 0,
      'cxc_pendiente', 0,
      'cxp_pendiente', 0,
      'docs_faltantes', 0,
      'venta_no_facturada', 0
    );
  END IF;
  IF COALESCE(NULLIF(NULLIF(current_setting('role', true), 'none'), ''), session_user::text)
        NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND (auth.uid() IS NULL
          OR NOT public.rls_tenant_scope_ok(v_org)
          OR v_org IS DISTINCT FROM public.org_scope()) THEN
    RAISE EXCEPTION 'LC_NO_AUTORIZADO: embarque fuera del alcance de tu organización' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(SUM(f.total),0) - COALESCE((
    SELECT SUM(pf.monto)
    FROM pagos_factura pf
    JOIN facturas fi ON fi.id = pf.factura_id
    WHERE fi.embarque_id = p_embarque_id AND fi.deleted_at IS NULL
      AND fi.estado NOT IN ('Cancelada','Pagada')
  ),0)
  INTO v_cxc_pendiente
  FROM facturas f
  WHERE f.embarque_id = p_embarque_id AND f.deleted_at IS NULL
    AND f.estado NOT IN ('Cancelada','Pagada');
  SELECT COALESCE(SUM(pf.total),0) - COALESCE((
    SELECT SUM(pp.monto)
    FROM pagos_proveedor pp
    JOIN proveedor_facturas pfx ON pfx.id = pp.proveedor_factura_id
    WHERE pfx.embarque_id = p_embarque_id AND pfx.deleted_at IS NULL AND pfx.estado <> 'Cancelada'
  ),0)
  INTO v_cxp_pendiente
  FROM proveedor_facturas pf
  WHERE pf.embarque_id = p_embarque_id AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada';
  SELECT COUNT(*) INTO v_docs_faltantes
  FROM documentos_embarque
  WHERE embarque_id = p_embarque_id
    AND deleted_at IS NULL
    AND (archivo IS NULL OR archivo = '')
    AND estado <> 'No aplica';
  SELECT GREATEST(
    COALESCE((SELECT SUM(total) FROM conceptos_venta WHERE embarque_id = p_embarque_id AND deleted_at IS NULL),0)
    - COALESCE((SELECT SUM(total) FROM facturas WHERE embarque_id = p_embarque_id AND deleted_at IS NULL AND estado <> 'Cancelada'),0),
  0)
  INTO v_venta_no_facturada;
  v_pendientes :=
    (CASE WHEN v_cxc_pendiente > 0.01 THEN 1 ELSE 0 END) +
    (CASE WHEN v_cxp_pendiente > 0.01 THEN 1 ELSE 0 END) +
    (CASE WHEN v_docs_faltantes > 0 THEN 1 ELSE 0 END) +
    (CASE WHEN v_venta_no_facturada > 0.01 THEN 1 ELSE 0 END);
  RETURN jsonb_build_object(
    'pendientes', v_pendientes,
    'cxc_pendiente', GREATEST(v_cxc_pendiente, 0),
    'cxp_pendiente', v_cxp_pendiente,
    'docs_faltantes', v_docs_faltantes,
    'venta_no_facturada', v_venta_no_facturada
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.resolver_sin_comision(p_embarque_id uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_res boolean;
BEGIN
  SELECT e.organization_id, COALESCE(e.sin_comision, c.sin_comision, false)
    INTO v_org, v_res
  FROM public.embarques e
  LEFT JOIN public.clientes c ON c.id = e.cliente_id
  WHERE e.id = p_embarque_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF COALESCE(NULLIF(NULLIF(current_setting('role', true), 'none'), ''), session_user::text)
        NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND (auth.uid() IS NULL
          OR NOT public.rls_tenant_scope_ok(v_org)
          OR v_org IS DISTINCT FROM public.org_scope()) THEN
    RETURN NULL;
  END IF;
  RETURN v_res;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.email_queue_dispatch() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.assert_transicion_embarque(public.estado_embarque, public.estado_embarque, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cliente_requiere_autorizacion(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.convertir_proformas_a_factura_check_embarque_vivo(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.embarque_operativo_completo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_revalidacion_sin_cambios(uuid) FROM PUBLIC, anon, authenticated;
