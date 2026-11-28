-- Las reglas de escritura son las mismas de las políticas de bbva_movimientos:
-- Tenant CRUD, Tesoreria update y Scope tenant activo super admin.
-- Los índices y disparadores existentes verifican pago, divisa, importe y sentido.
CREATE OR REPLACE FUNCTION public.conciliar_movimiento_pago(p_mov uuid, p_tipo text, p_pago uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_org uuid;
BEGIN
  IF v_actor IS NULL OR p_tipo IS NULL OR p_tipo NOT IN ('cxp', 'cxc') OR p_pago IS NULL THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_TRANSICION_INVALIDA: faltan los datos de la conciliación';
  END IF;
  UPDATE public.bbva_movimientos
  SET pago_factura_id = CASE WHEN p_tipo = 'cxc' THEN p_pago END,
      pago_proveedor_id = CASE WHEN p_tipo = 'cxp' THEN p_pago END,
      estado_conciliacion = 'Conciliado',
      conciliado_por = v_actor,
      conciliado_at = now()
  WHERE id = p_mov AND deleted_at IS NULL AND estado_conciliacion = 'Pendiente'
    AND public.rls_tenant_scope_ok(organization_id)
    AND (
      public.has_role(v_actor, 'super_admin')
      OR (organization_id = public.current_user_org_id() AND (
        public.has_role(v_actor, 'admin') OR public.has_role(v_actor, 'tesorero')
        OR public.has_role(v_actor, 'contador') OR public.has_role(v_actor, 'auxiliar_contable')
      ))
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

-- Reintento de la partida informativa del CFDI sobre la factura ya guardada.
CREATE OR REPLACE FUNCTION public.completar_conceptos_captura_proveedor(
  p_factura uuid, p_org uuid, p_conceptos jsonb
)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $fn$
DECLARE
  v_actual jsonb;
  v_esperado jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.rls_tenant_scope_ok(p_org) OR NOT EXISTS (
    SELECT 1 FROM public.proveedor_facturas
    WHERE id = p_factura AND organization_id = p_org AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'LC_FACTURA_PROVEEDOR_NO_ENCONTRADA' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('conceptos_captura:' || p_factura::text, 0));

  WITH conceptos AS (
    SELECT jsonb_build_array(descripcion, cantidad, clave_unidad, monto, iva, ieps) AS valor
    FROM jsonb_populate_recordset(NULL::public.proveedor_facturas_conceptos, p_conceptos)
  )
  SELECT jsonb_agg(valor ORDER BY valor) INTO v_esperado FROM conceptos;

  WITH conceptos AS (
    SELECT jsonb_build_array(descripcion, cantidad, clave_unidad, monto, iva, ieps) AS valor
    FROM public.proveedor_facturas_conceptos
    WHERE proveedor_factura_id = p_factura AND organization_id = p_org AND concepto_costo_id IS NULL
  )
  SELECT jsonb_agg(valor ORDER BY valor) INTO v_actual FROM conceptos;

  IF v_actual IS NOT DISTINCT FROM v_esperado THEN
    RETURN;
  END IF;
  IF v_actual IS NOT NULL THEN
    RAISE EXCEPTION 'La factura ya tiene otros conceptos. Revisa el detalle de la factura.';
  END IF;

  INSERT INTO public.proveedor_facturas_conceptos (
    proveedor_factura_id, organization_id, descripcion, cantidad, clave_unidad, monto, iva, ieps
  )
  SELECT p_factura, p_org, descripcion, cantidad, clave_unidad, monto, iva, ieps
  FROM jsonb_populate_recordset(NULL::public.proveedor_facturas_conceptos, p_conceptos);
END;
$fn$;
REVOKE ALL ON FUNCTION public.completar_conceptos_captura_proveedor(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.completar_conceptos_captura_proveedor(uuid,uuid,jsonb) TO authenticated;

-- El portal agrega todo el conjunto visible bajo RLS; las listas tienen sus propios límites.
CREATE OR REPLACE FUNCTION public.portal_embarques_distribucion(p_clientes uuid[])
RETURNS TABLE (estado text, total bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $fn$
  SELECT e.estado::text, count(*)
  FROM public.embarques e
  WHERE e.cliente_id = ANY(p_clientes) AND e.deleted_at IS NULL
    AND e.estado NOT IN ('Entregado', 'Cerrado', 'Cancelado', 'EIR', 'Por liquidar')
  GROUP BY e.estado;
$fn$;
REVOKE ALL ON FUNCTION public.portal_embarques_distribucion(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.portal_embarques_distribucion(uuid[]) TO authenticated;
