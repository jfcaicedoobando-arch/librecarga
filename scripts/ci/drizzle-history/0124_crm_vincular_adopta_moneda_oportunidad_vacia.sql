DO $mig$
DECLARE
  v_def text := pg_get_functiondef('public.crm_vincular_cotizacion(uuid,jsonb,uuid,uuid)'::regprocedure);
  v_old text := 'IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text THEN';
  v_new text := $n$IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text
       AND EXISTS (SELECT 1 FROM public.crm_oportunidades oa
                   WHERE oa.id = v_op_id AND COALESCE(oa.monto_estimado, 0) = 0
                     AND oa.valor_real IS NULL AND oa.monto_meta IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.cotizaciones ca
                       WHERE ca.oportunidad_id = v_op_id AND ca.deleted_at IS NULL
                         AND ca.id <> p_cotizacion_id) THEN
      -- Oportunidad sin valor: adopta la moneda de la primera cotización.
      UPDATE public.crm_oportunidades SET moneda = v_cot_moneda::text WHERE id = v_op_id;
      v_op_moneda := v_cot_moneda::text;
    END IF;
    IF v_op_moneda IS DISTINCT FROM v_cot_moneda::text THEN$n$;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 THEN
    RAISE EXCEPTION 'definición viva inesperada';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END $mig$;