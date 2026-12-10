-- FIN-H05. La factura puede cambiar de divisa entre la apertura de la
-- captura y el envío, incluso en efectivo, donde no hay cuenta para cotejar.
CREATE FUNCTION public.ejecutar_pago_programado_revisado(
  p_factura_id uuid, p_cuenta_bancaria_id uuid, p_fecha date, p_monto numeric,
  p_metodo_pago text, p_referencia text, p_request_id uuid, p_tipo_cambio numeric,
  p_moneda_esperada text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_org uuid := public.org_scope();
  v_moneda public.moneda;
  v_resultado jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       auth.uid(), ARRAY['admin','admin_org','super_admin','tesorero']::public.app_role[], v_org
     ) THEN
    RAISE EXCEPTION 'LC_SOD_VIOLATION: falta permiso para ejecutar pagos programados.' USING ERRCODE = '42501';
  END IF;

  SELECT moneda INTO v_moneda FROM public.proveedor_facturas
    WHERE id = p_factura_id AND organization_id = v_org AND deleted_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: la factura no está disponible en la organización activa.';
  END IF;
  IF p_moneda_esperada IS NULL OR p_moneda_esperada IS DISTINCT FROM v_moneda::text THEN
    RAISE EXCEPTION 'LC_PAGO_MONEDA_CAMBIO: la moneda de la factura cambió. Vuelve a revisar la factura y el tipo de cambio.'
      USING ERRCODE = '22023';
  END IF;

  -- El mismo bloqueo cubre la validación y el pago. La RPC original conserva
  -- sus permisos, reglas bancarias y la clave de los reintentos anteriores.
  v_resultado := public.ejecutar_pago_programado(
    p_factura_id, p_cuenta_bancaria_id, p_fecha, p_monto, p_metodo_pago,
    p_referencia, p_request_id, p_tipo_cambio
  );
  IF NOT EXISTS (SELECT 1 FROM public.pagos_proveedor
    WHERE id = (v_resultado->>'pago_id')::uuid AND organization_id = v_org
      AND proveedor_factura_id = p_factura_id AND moneda = v_moneda) THEN
    RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: la moneda del pago original es distinta.' USING ERRCODE = '22023';
  END IF;
  RETURN v_resultado;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ejecutar_pago_programado_revisado(uuid,uuid,date,numeric,text,text,uuid,numeric,text)
  FROM PUBLIC, anon, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ejecutar_pago_programado_revisado(uuid,uuid,date,numeric,text,text,uuid,numeric,text)
  TO authenticated;
