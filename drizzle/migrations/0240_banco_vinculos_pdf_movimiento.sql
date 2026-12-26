-- Proyección de sólo lectura para mostrar vínculos vigentes al PDF en Tesorería y CxP.
CREATE FUNCTION public.banco_vinculos_pdf_movimiento(p_movimientos uuid[])
RETURNS TABLE(movimiento uuid, estado text, cuenta uuid, mes text, linea uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid:=public.org_scope(); actor uuid:=auth.uid();
BEGIN
  IF actor IS NULL OR org IS NULL OR public.rls_tenant_scope_ok(org) IS NOT TRUE
    OR public.conciliacion_habilitada(org) IS NOT TRUE OR NOT EXISTS (
      SELECT FROM public.organization_members om
      WHERE om.organization_id=org AND om.user_id=actor
        AND om.role::text IN ('admin','admin_org','contador','tesorero')
    ) THEN RAISE EXCEPTION 'LC_BANCO_PERMISO' USING ERRCODE='42501'; END IF;
  IF coalesce(cardinality(p_movimientos),0) NOT BETWEEN 1 AND 200
    OR array_ndims(p_movimientos) IS DISTINCT FROM 1
    OR EXISTS(SELECT FROM unnest(p_movimientos) x(id) WHERE x.id IS NULL)
  THEN RAISE EXCEPTION 'LC_BANCO_RANGO' USING ERRCODE='22023'; END IF;

  RETURN QUERY
  WITH vigentes AS (
    SELECT m.id AS mov_id, c.id AS cuenta_id, abs(m.abono-m.cargo) AS total,
      a.importe, e.id AS linea_id, to_char(e.fecha,'YYYY-MM') AS mes_linea
    FROM public.bbva_movimientos m
    JOIN public.cuentas_bancarias c ON c.id=m.cuenta_bancaria_id AND c.organization_id=org
    JOIN public.banco_aplicaciones a ON a.movimiento_id=m.id AND a.reverso IS NULL
    JOIN public.banco_evidencias e ON e.id=a.evidencia_id AND e.organization_id=org
      AND e.cuenta_id=c.id AND e.moneda=c.moneda::text
    JOIN public.banco_estados d ON d.digest=e.origen AND d.organization_id=org
      AND d.cuenta_id=c.id AND d.moneda=e.moneda AND d.motivo_retiro IS NULL
      AND e.fecha BETWEEN d.desde AND d.hasta
    JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
    WHERE m.id=ANY(p_movimientos) AND m.organization_id=org AND m.deleted_at IS NULL
      AND c.activa AND c.deleted_at IS NULL AND m.fecha>=c.fecha_saldo_inicial
      AND e.fecha>=c.fecha_saldo_inicial AND sign(e.importe)=sign(m.abono-m.cargo)
      AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id)
  )
  SELECT x.mov_id, CASE WHEN sum(x.importe)=x.total THEN 'vinculado' ELSE 'parcial' END,
    x.cuenta_id,
    CASE WHEN count(DISTINCT x.mes_linea)=1 THEN min(x.mes_linea) END,
    CASE WHEN count(DISTINCT x.linea_id)=1 THEN min(x.linea_id::text)::uuid END
  FROM vigentes x GROUP BY x.mov_id,x.cuenta_id,x.total
  HAVING sum(x.importe)>0 AND sum(x.importe)<=x.total;
END $$;
REVOKE ALL ON FUNCTION public.banco_vinculos_pdf_movimiento(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_vinculos_pdf_movimiento(uuid[]) TO authenticated;
