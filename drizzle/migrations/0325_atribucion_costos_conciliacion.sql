CREATE FUNCTION public.atribucion_costos_conciliacion(p_embarque_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
   'origen',o.id,'tcUsd',o.tipo_cambio_usd,'tcEur',o.tipo_cambio_eur,
   'costosOrigen',jsonb_agg(m.costo_origen ORDER BY m.costo_origen),
   'costosSustituidos',coalesce(jsonb_agg(m.costo_destino ORDER BY m.costo_destino)
     FILTER (WHERE m.costo_destino IS NOT NULL),'[]'::jsonb))
 FROM public.embarque_consolidaciones c
 JOIN public.embarques d ON d.id=c.destino AND d.organization_id=c.organization_id AND d.deleted_at IS NULL
 JOIN public.embarques o ON o.id=c.origen AND o.organization_id=c.organization_id AND o.deleted_at IS NULL
 JOIN mcp_privado.consolidacion_costos m
   ON m.organization_id=c.organization_id AND m.origen=c.origen AND m.destino=c.destino
 WHERE c.complementaria AND c.destino=p_embarque_id
   AND c.organization_id=public.org_scope() AND public.rls_tenant_scope_ok(c.organization_id)
   AND public.has_any_role(auth.uid(),ARRAY['viewer']::public.app_role[])
   AND EXISTS (
     SELECT FROM public.organization_members miembro
     WHERE miembro.user_id=auth.uid() AND miembro.organization_id=c.organization_id
       AND miembro.role::text NOT IN ('cliente','agente_carga','broker'))
 GROUP BY o.id
$$;
REVOKE ALL ON FUNCTION public.atribucion_costos_conciliacion(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.atribucion_costos_conciliacion(uuid) TO authenticated;
