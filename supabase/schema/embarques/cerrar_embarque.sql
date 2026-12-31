-- 0295 comparte el motor privado de cierre y limita el cierre forzado a la web.
CREATE OR REPLACE FUNCTION public._cerrar_embarque_confirmado(p_embarque_id uuid,p_forzar boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN mcp_privado.cerrar(p_embarque_id,p_forzar,auth.uid(),NULL);
END $$;
REVOKE ALL ON FUNCTION public._cerrar_embarque_confirmado(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public._cerrar_embarque_confirmado(uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.cerrar_embarque(p_embarque_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public._cerrar_embarque_confirmado(p_embarque_id, false)
$$;

REVOKE ALL ON FUNCTION public.cerrar_embarque(p_embarque_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cerrar_embarque(p_embarque_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cerrar_embarque(p_embarque_id uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.forzar_cierre_embarque(p_embarque_id uuid, p_confirmacion text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF p_confirmacion IS DISTINCT FROM 'FORZAR CIERRE' THEN
    RAISE EXCEPTION 'Confirma el cierre forzado de forma explícita' USING ERRCODE = '22023';
  END IF;
  RETURN public._cerrar_embarque_confirmado(p_embarque_id, true);
END;
$$;
REVOKE ALL ON FUNCTION public.forzar_cierre_embarque(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.forzar_cierre_embarque(uuid, text) TO authenticated;
