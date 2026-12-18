CREATE OR REPLACE FUNCTION public.portal_almacenajes(p_servicio_id uuid DEFAULT NULL)
RETURNS TABLE(
  id uuid,
  embarque_id uuid,
  expediente text,
  descripcion_mercancia text,
  almacen text,
  fecha_ingreso_estimada date,
  fecha_salida_estimada date,
  fecha_ingreso_real date,
  fecha_salida_real date,
  dias_estadia integer,
  estado text,
  ventas jsonb,
  salida jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'cliente'::public.app_role) THEN
    RAISE EXCEPTION 'LC_ALMACEN_SIN_PERMISO' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    e.id,
    e.expediente,
    e.descripcion_mercancia,
    p.nombre,
    s.fecha_ingreso_estimada,
    s.fecha_salida_estimada,
    s.fecha_ingreso_real,
    s.fecha_salida_real,
    CASE WHEN s.fecha_ingreso_real IS NULL THEN NULL
      ELSE GREATEST(1, COALESCE(s.fecha_salida_real, public.fecha_negocio_mx()) - s.fecha_ingreso_real + 1) END,
    CASE
      WHEN s.fecha_salida_real IS NOT NULL THEN 'Salida confirmada'
      WHEN EXISTS(SELECT 1 FROM public.almacenaje_salidas a WHERE a.servicio_id = s.id AND a.estado = 'solicitada') THEN 'Salida solicitada'
      WHEN s.fecha_ingreso_real IS NOT NULL THEN 'En almacén'
      ELSE 'Programado'
    END,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'descripcion', cv.descripcion,
        'cantidad', cv.cantidad,
        'precio_unitario', cv.precio_unitario,
        'total', cv.total,
        'moneda', cv.moneda
      ) ORDER BY cv.created_at)
      FROM public.conceptos_venta cv
      WHERE cv.embarque_id = e.id AND cv.deleted_at IS NULL
    ), '[]'::jsonb),
    (
      SELECT jsonb_build_object(
        'id', a.id,
        'estado', a.estado,
        'fecha_solicitada', a.fecha_solicitada,
        'comentario', a.comentario,
        'motivo_rechazo', a.motivo_rechazo
      )
      FROM public.almacenaje_salidas a
      WHERE a.servicio_id = s.id
      ORDER BY a.created_at DESC
      LIMIT 1
    )
  FROM public.almacenaje_servicios s
  JOIN public.embarques e ON e.id = s.embarque_id AND e.deleted_at IS NULL
  LEFT JOIN public.proveedores p ON p.id = s.proveedor_id
  WHERE s.deleted_at IS NULL
    AND e.cliente_id IN (SELECT public.current_user_client_ids())
    AND (p_servicio_id IS NULL OR s.id = p_servicio_id)
  ORDER BY s.created_at DESC;
END $$;

REVOKE ALL ON FUNCTION public.portal_almacenajes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_almacenajes(uuid) TO authenticated;
