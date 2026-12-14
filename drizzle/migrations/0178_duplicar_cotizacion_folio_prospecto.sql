DO $m$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.duplicar_cotizacion(uuid)'::regprocedure);
  IF position('v_folio := public.siguiente_folio_cotizacion();' in d) = 0 THEN
    RAISE EXCEPTION 'definición inesperada';
  END IF;
  d := replace(d, 'v_folio := public.siguiente_folio_cotizacion();',
    'v_folio := CASE WHEN (SELECT es_prospecto FROM public.cotizaciones WHERE id = p_id) IS TRUE THEN public.siguiente_folio_cotizacion_prospecto() ELSE public.siguiente_folio_cotizacion() END;');
  EXECUTE d;
END $m$;