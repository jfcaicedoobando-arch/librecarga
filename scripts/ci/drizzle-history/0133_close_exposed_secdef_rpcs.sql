CREATE OR REPLACE FUNCTION public.saldo_cuenta_bancaria(p_cuenta_id uuid) RETURNS numeric
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_saldo numeric;
BEGIN
  SELECT cb.organization_id INTO v_org
  FROM public.cuentas_bancarias cb
  WHERE cb.id = p_cuenta_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NOT NULL
     AND COALESCE(NULLIF(NULLIF(current_setting('role', true), 'none'), ''), session_user::text)
           NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND (NOT public.rls_tenant_scope_ok(v_org) OR v_org IS DISTINCT FROM public.org_scope()) THEN
    RETURN NULL;
  END IF;
  -- Canon de estado_cuenta_bancario: saldo_inicial corresponde a
  -- fecha_saldo_inicial; los movimientos previos a ese corte NO se suman
  -- (ya están dentro del saldo inicial) y los borrados nunca cuentan.
  SELECT COALESCE(cb.saldo_inicial, 0)
       + COALESCE(SUM(COALESCE(m.abono, 0) - COALESCE(m.cargo, 0)), 0)
    INTO v_saldo
  FROM public.cuentas_bancarias cb
  LEFT JOIN public.bbva_movimientos m
    ON m.cuenta_bancaria_id = cb.id
   AND m.deleted_at IS NULL
   AND m.fecha >= cb.fecha_saldo_inicial
  WHERE cb.id = p_cuenta_id
  GROUP BY cb.id, cb.saldo_inicial;
  RETURN v_saldo;  -- NULL si la cuenta no existe: el caller valida.
END;
$$;

REVOKE EXECUTE ON FUNCTION public.detectar_alertas_app_logs() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expirar_cotizaciones_job() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.liberar_conceptos_de_proforma(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recalcular_cobro_embarques(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recalcular_estado_liquidacion_factura(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recompute_embarque_tiene_proforma(uuid) FROM PUBLIC, anon, authenticated;
