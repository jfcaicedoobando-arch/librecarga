DO $$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.registrar_pago_proveedor_atomico(uuid,date,numeric,text,text,text,uuid,text,numeric,numeric,uuid)'::regprocedure);
  IF position('IF COALESCE(p_tipo_cambio_usd, 0) <= 0 THEN' in v_def) = 0 THEN
    RAISE EXCEPTION 'patrón no encontrado en registrar_pago_proveedor_atomico';
  END IF;
  EXECUTE replace(
    v_def,
    'IF COALESCE(p_tipo_cambio_usd, 0) <= 0 THEN',
    'IF COALESCE(p_tipo_cambio_usd, 0) <= 0 OR p_tipo_cambio_usd::text IN (''NaN'',''Infinity'',''-Infinity'') THEN'
  );
END $$;
