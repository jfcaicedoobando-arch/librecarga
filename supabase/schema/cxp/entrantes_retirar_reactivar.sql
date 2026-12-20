-- Fuente canónica de public.retirar_factura_entrante(uuid) / public.reactivar_factura_entrante(uuid) (Ola 6 · O6-SCHEMA).
-- 1:1 con supabase/migrations/20260819090100_ola6_rg53_rg54_buzon_cxp_sin_limbo.sql.
-- Ola 6 · RG5-4: la validación de estado viaja dentro del UPDATE (ROW_COUNT).
-- Al modificar: edita ESTE archivo y genera la migración con el mismo cuerpo.

CREATE OR REPLACE FUNCTION public.retirar_factura_entrante(p_documento_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_es_admin boolean;
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_filas int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_FORBIDDEN: sin permiso para retirar documentos del buzón' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  v_es_admin := public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  );
  IF NOT v_es_admin
     AND NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['operador','contador','auxiliar_contable']::public.app_role[],
       v_doc.organization_id
     ) THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_FORBIDDEN: sin permiso para retirar documentos del buzón' USING ERRCODE = '42501';
  END IF;
  IF NOT v_es_admin AND v_doc.subido_por IS DISTINCT FROM auth.uid()
     AND v_doc.estado = 'por_capturar' THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_FORBIDDEN: sólo quien subió el archivo o un administrador puede retirarlo' USING ERRCODE = '42501';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET deleted_at = now()
   WHERE id = p_documento_id
     AND deleted_at IS NULL
     AND estado IN ('por_capturar', 'rechazada')
     AND proveedor_factura_id IS NULL;
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas = 0 THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_CAPTURADA: el documento ya fue capturado como factura de proveedor';
  END IF;
END;
$$;