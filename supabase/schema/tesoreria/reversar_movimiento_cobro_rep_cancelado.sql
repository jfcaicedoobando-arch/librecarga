-- Fuente canónica de public.reversar_movimiento_cobro_rep_cancelado.
--
-- Se dispara desde trg_reversar_movimiento_rep_cancelado (pagos_factura).
-- Ola v17:
--  * también atiende los cobros en LOTE (el espejo del lote se liga por
--    pago_factura_lote_id, no por pago_factura_id: antes no reversaba nada y
--    el abono quedaba conciliado sin cobro fiscal vigente);
--  * el "movimiento del sistema" se distingue por la columna `origen`, no por
--    el prefijo del hash_dedupe.

CREATE OR REPLACE FUNCTION public.reversar_movimiento_cobro_rep_cancelado(p_pago_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_mov bbva_movimientos%ROWTYPE;
  v_motivo text := 'REP cancelado: el cobro se anuló';
  v_accion text;
  v_lote uuid;
  v_org uuid;
  v_es_espejo boolean;
BEGIN
  SELECT * INTO v_mov
    FROM bbva_movimientos
   WHERE pago_factura_id = p_pago_id
     AND deleted_at IS NULL
   ORDER BY importado_en NULLS LAST, id
   LIMIT 1;
  IF NOT FOUND THEN
    -- Cobro en lote: el movimiento espejo cuelga del lote.
    SELECT lote_id, organization_id INTO v_lote, v_org FROM public.pagos_factura WHERE id = p_pago_id;
    IF v_lote IS NULL THEN
      RETURN jsonb_build_object('reversado', false, 'motivo', 'sin_movimiento');
    END IF;
    RETURN public._revisar_lote_cobro(v_lote, v_org, p_pago_id, v_motivo);
  END IF;
  -- Espejo generado por el sistema => soft-delete.
  -- Las absorciones antiguas conservaban origen=sistema; la bitácora prueba que la fila fue leída del banco.
  v_es_espejo := v_mov.origen = 'sistema' AND NOT EXISTS (
    SELECT 1 FROM public.bitacora_actividad b WHERE b.organization_id = v_mov.organization_id
      AND b.entidad_id = v_mov.id AND b.accion = 'absorber_espejo_cobro_importacion'
      AND b.detalles->>'hash_dedupe' = v_mov.hash_dedupe
      AND b.detalles->>'cuenta_bancaria_id' = v_mov.cuenta_bancaria_id::text
  );
  IF v_es_espejo THEN
    UPDATE bbva_movimientos
       SET deleted_at = now(),
           deleted_by = auth.uid(),
           motivo_ignorar = v_motivo
     WHERE id = v_mov.id;
    v_accion := 'reversar_movimiento_cobro_rep_cancelado';
  ELSE
    -- Línea real del estado de cuenta: el dinero existe, sólo se desvincula.
    UPDATE bbva_movimientos
       SET origen = 'estado_cuenta', pago_factura_id = NULL,
           estado_conciliacion = 'Pendiente',
           conciliado_por = NULL, conciliado_at = NULL,
           motivo_ignorar = v_motivo
     WHERE id = v_mov.id;
    v_accion := 'desvincular_movimiento_cobro_rep_cancelado';
  END IF;
  PERFORM public.registrar_bitacora(
    'tesoreria',
    v_accion,
    v_mov.id,
    COALESCE(v_mov.concepto, ''),
    jsonb_build_object(
      'pago_factura_id', p_pago_id,
      'cuenta_bancaria_id', v_mov.cuenta_bancaria_id,
      'abono', v_mov.abono,
      'motivo', v_motivo,
      'origen', COALESCE(v_mov.origen, 'estado_cuenta')
    ),
    v_mov.organization_id,
    auth.uid()
  );
  RETURN jsonb_build_object('reversado', true, 'movimiento_id', v_mov.id, 'accion', v_accion);
END;
$$;

REVOKE ALL ON FUNCTION public.reversar_movimiento_cobro_rep_cancelado(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reversar_movimiento_cobro_rep_cancelado(uuid) TO service_role;

-- Origen explícito del movimiento (sistema vs. línea real del estado de cuenta).
CREATE OR REPLACE FUNCTION public.movimiento_origen_por_hash(p_hash text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN COALESCE(p_hash, '') ~ '^(cobro|cobro-lote|pago|pago-programado|pago-lote|lote|devolucion|traspaso)-'
      THEN 'sistema'
    ELSE 'estado_cuenta'
  END
$function$;

REVOKE ALL ON FUNCTION public.movimiento_origen_por_hash(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.movimiento_origen_por_hash(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._bbva_set_origen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.origen := public.movimiento_origen_por_hash(NEW.hash_dedupe);
  RETURN NEW;
END;
$function$;
