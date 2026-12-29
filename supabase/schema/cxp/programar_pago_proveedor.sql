-- Espejo de drizzle/migrations/0264_pago_proveedor_fecha_libre.sql.
-- La fecha del pago puede ser anterior a la emisión de la factura.

CREATE OR REPLACE FUNCTION public.programar_pago_proveedor(p_factura_id uuid, p_fecha date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_factura  public.proveedor_facturas;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LC_NO_AUTENTICADO: inicia sesión para programar el pago' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_factura
    FROM public.proveedor_facturas
   WHERE id = p_factura_id AND deleted_at IS NULL
   FOR UPDATE;

  IF v_factura.id IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: la factura de proveedor no existe o fue eliminada' USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_factura.organization_id)
     OR v_factura.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización' USING ERRCODE = '42501';
  END IF;

  -- Roles EXACTOS y dentro de la organización de la factura (sin jerarquías).
  IF NOT public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','tesorero','contador','super_admin']::public.app_role[], v_factura.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_SOD_VIOLATION: tu rol no puede programar pagos en esta organización' USING ERRCODE = '42501';
  END IF;

  IF v_factura.estado = 'Cancelada'::estado_proveedor_factura THEN
    RAISE EXCEPTION 'LC_CXP_CANCELADA: no se puede programar el pago de una factura cancelada' USING ERRCODE = 'P0001';
  END IF;


  UPDATE public.proveedor_facturas
     SET fecha_programada_pago = p_fecha, updated_at = now()
   WHERE id = p_factura_id;

  RETURN p_factura_id;
END;
$$;

REVOKE ALL ON FUNCTION public.programar_pago_proveedor(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.programar_pago_proveedor(uuid, date) TO authenticated, service_role;
