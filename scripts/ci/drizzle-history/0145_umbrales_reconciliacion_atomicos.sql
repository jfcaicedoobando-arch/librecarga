-- FIN-H03: guardar la pareja y su bitácora en la misma transacción.
CREATE FUNCTION public.guardar_umbrales_reconciliacion(p_org uuid, p_alerta numeric, p_critica numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_usuario uuid := auth.uid();
BEGIN
  IF v_usuario IS NULL OR p_org IS NULL OR p_org IS DISTINCT FROM public.org_scope()
     OR NOT (public.has_role(v_usuario, 'super_admin') OR
             (public.has_role(v_usuario, 'admin') AND public.is_org_admin(v_usuario, p_org))) THEN
    RAISE EXCEPTION 'Se requiere administración de la organización activa' USING ERRCODE = '42501';
  END IF;
  IF p_alerta IS NULL OR p_critica IS NULL OR p_alerta < 0 OR p_critica <= p_alerta
     OR p_critica IN ('NaN'::numeric, 'Infinity'::numeric)
     OR p_alerta IN ('NaN'::numeric, 'Infinity'::numeric) THEN
    RAISE EXCEPTION 'El umbral crítico debe superar el umbral de alerta y ambos deben ser finitos' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.configuracion (organization_id, categoria, clave, valor)
    VALUES (p_org, 'operaciones', 'reconciliacion_varianza_alerta_pct', to_jsonb(p_alerta)),
           (p_org, 'operaciones', 'reconciliacion_varianza_critica_pct', to_jsonb(p_critica))
    ON CONFLICT (organization_id, categoria, clave) DO UPDATE SET valor = EXCLUDED.valor;
  INSERT INTO public.bitacora_actividad (organization_id,usuario_id,usuario_email,modulo,accion,detalles)
    VALUES (p_org,v_usuario,coalesce(auth.jwt()->>'email',''),'configuracion','editar_configuracion',
      jsonb_build_object('claves',ARRAY['operaciones.reconciliacion_varianza_alerta_pct','operaciones.reconciliacion_varianza_critica_pct'],
                         'alerta_pct',p_alerta,'critica_pct',p_critica));
END;
$$;
REVOKE ALL ON FUNCTION public.guardar_umbrales_reconciliacion(uuid,numeric,numeric) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.guardar_umbrales_reconciliacion(uuid,numeric,numeric) TO authenticated;
