-- RC-003 y RC-004. Las tres firmas antiguas se conservan para clientes anteriores.
-- La paginación empieza en cero. Cada página y sus totales comparten la misma instantánea.
CREATE FUNCTION public.broker_mis_comisiones_pagina(p_pagina integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH visibles AS MATERIALIZED (
    SELECT c.id, c.created_at AS fecha, c.comision_mxn, c.estado::text AS estado,
           coalesce(l.estado = 'Pagado', false) AS pagada
      FROM public.comisiones_broker c
      JOIN public.crm_brokers b ON b.id = c.broker_id AND b.organization_id = c.organization_id AND b.user_id = auth.uid()
      JOIN public.facturas f ON f.id = c.factura_id AND f.organization_id = c.organization_id
      LEFT JOIN public.liquidaciones_broker l ON l.id = c.liquidacion_id AND l.organization_id = c.organization_id
  ), pagina AS (
    SELECT * FROM visibles ORDER BY fecha DESC, id
     LIMIT 50 OFFSET greatest(p_pagina, 0)::bigint * 50
  ), detalle AS (
    SELECT p.*, o.nombre AS organizacion, coalesce(cl.nombre, '') AS empresa,
           concat(f.serie, f.numero) AS factura, c.utilidad_prorrateada_mxn AS utilidad_mxn,
           c.porcentaje_aplicado AS porcentaje, c.desglose
      FROM pagina p
      JOIN public.comisiones_broker c ON c.id = p.id
      JOIN public.organizations o ON o.id = c.organization_id
      JOIN public.facturas f ON f.id = c.factura_id
      LEFT JOIN public.clientes cl ON cl.id = f.cliente_id AND cl.organization_id = c.organization_id
  )
  SELECT jsonb_build_object(
    'filas', coalesce((SELECT jsonb_agg(d ORDER BY d.fecha DESC, d.id) FROM detalle d), '[]'::jsonb),
    'total', count(*),
    'totales', jsonb_build_object(
      'pendiente', coalesce(sum(comision_mxn) FILTER (WHERE estado = 'Devengada'), 0),
      'liquidado', coalesce(sum(comision_mxn) FILTER (WHERE estado = 'Liquidada' AND NOT pagada), 0),
      'pagado', coalesce(sum(comision_mxn) FILTER (WHERE estado = 'Liquidada' AND pagada), 0)
    )
  ) FROM visibles;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.broker_mis_comisiones_pagina(integer) FROM PUBLIC, anon, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.broker_mis_comisiones_pagina(integer) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.broker_mis_empresas_pagina(p_pagina integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH visibles AS MATERIALIZED (
    SELECT e.id, e.nombre, e.estado_crm AS estado, e.organization_id, o.nombre AS organizacion
      FROM public.crm_brokers b
      JOIN public.crm_empresas e ON e.broker_id = b.id AND e.organization_id = b.organization_id AND e.deleted_at IS NULL
      JOIN public.organizations o ON o.id = e.organization_id
     WHERE b.user_id = auth.uid() AND b.activo
  ), pagina AS (
    SELECT * FROM visibles ORDER BY nombre, id
     LIMIT 50 OFFSET greatest(p_pagina, 0)::bigint * 50
  ), detalle AS (
    SELECT p.id, p.nombre, p.estado, p.organizacion,
           coalesce((
             SELECT jsonb_agg(jsonb_build_object('nombre', op.nombre, 'etapa', coalesce(ep.nombre, 'Sin etapa'),
                      'tipo', ep.tipo::text) ORDER BY op.nombre, op.id)
               FROM public.crm_oportunidad_empresa oe
               JOIN public.crm_oportunidades op ON op.id = oe.oportunidad_id
                 AND op.organization_id = p.organization_id AND op.deleted_at IS NULL
               LEFT JOIN public.crm_etapas_pipeline ep ON ep.id = op.etapa_id AND ep.organization_id = p.organization_id
              WHERE oe.empresa_id = p.id
           ), '[]'::jsonb) AS oportunidades
      FROM pagina p
  )
  SELECT jsonb_build_object(
    'filas', coalesce((SELECT jsonb_agg(d ORDER BY d.nombre, d.id) FROM detalle d), '[]'::jsonb),
    'total', (SELECT count(*) FROM visibles)
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.broker_mis_empresas_pagina(integer) FROM PUBLIC, anon, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.broker_mis_empresas_pagina(integer) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.broker_mis_solicitudes_pagina(p_pagina integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH visibles AS MATERIALIZED (
    SELECT s.id, e.nombre AS empresa, o.nombre AS organizacion, s.estado, s.motivo, s.created_at, s.resuelto_at
      FROM public.crm_broker_solicitudes s
      JOIN public.crm_brokers b ON b.id = s.broker_id AND b.organization_id = s.organization_id AND b.user_id = auth.uid()
      JOIN public.crm_empresas e ON e.id = s.empresa_id AND e.organization_id = s.organization_id
      JOIN public.organizations o ON o.id = s.organization_id
  ), pagina AS (
    SELECT * FROM visibles ORDER BY created_at DESC, id
     LIMIT 50 OFFSET greatest(p_pagina, 0)::bigint * 50
  )
  SELECT jsonb_build_object(
    'filas', coalesce((SELECT jsonb_agg(p ORDER BY p.created_at DESC, p.id) FROM pagina p), '[]'::jsonb),
    'total', (SELECT count(*) FROM visibles)
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.broker_mis_solicitudes_pagina(integer) FROM PUBLIC, anon, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.broker_mis_solicitudes_pagina(integer) TO authenticated;
