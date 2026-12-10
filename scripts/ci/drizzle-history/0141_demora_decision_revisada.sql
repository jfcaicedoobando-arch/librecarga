DROP FUNCTION public.autorizar_demora(uuid, text, text, text);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.autorizar_demora(p_concepto_id uuid, p_tipo text, p_decision text, p_monto_revisado numeric, p_moneda_revisada text, p_revision timestamptz, p_motivo text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid; v_estado text; v_emb uuid; v_monto numeric; v_moneda text; v_revision timestamptz;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF p_tipo IS NULL OR p_tipo NOT IN ('costo','venta')
     OR p_decision IS NULL OR p_decision NOT IN ('autorizar','rechazar') THEN
    RAISE EXCEPTION 'LC_DEMORA_PARAMETROS: tipo o decisión inválidos' USING ERRCODE = '22023';
  END IF;
  IF p_tipo = 'costo' THEN
    SELECT organization_id, autorizacion_estado, embarque_id, monto, moneda, coalesce(updated_at, created_at)
      INTO v_org, v_estado, v_emb, v_monto, v_moneda, v_revision
      FROM public.conceptos_costo WHERE id = p_concepto_id AND deleted_at IS NULL FOR UPDATE;
  ELSE
    SELECT organization_id, autorizacion_estado, embarque_id, total, moneda, coalesce(updated_at, created_at)
      INTO v_org, v_estado, v_emb, v_monto, v_moneda, v_revision
      FROM public.conceptos_venta WHERE id = p_concepto_id AND deleted_at IS NULL FOR UPDATE;
  END IF;
  IF v_org IS NULL OR v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.is_org_admin(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'LC_DEMORA_SIN_PERMISO: sólo un administrador puede autorizar demoras' USING ERRCODE = '42501';
  END IF;
  IF v_estado <> 'pendiente' THEN
    RAISE EXCEPTION 'LC_DEMORA_NO_PENDIENTE: la demora ya no está pendiente de autorización' USING ERRCODE = 'P0001';
  END IF;
  IF p_monto_revisado IS DISTINCT FROM v_monto OR p_moneda_revisada IS DISTINCT FROM v_moneda
     OR p_revision IS DISTINCT FROM v_revision THEN
    RAISE EXCEPTION 'LC_DEMORA_CAMBIO: la demora cambió. Revisa el cargo actualizado antes de decidir.' USING ERRCODE = '40001';
  END IF;
  IF p_decision = 'rechazar' AND (v_motivo IS NULL OR length(v_motivo) NOT BETWEEN 5 AND 500) THEN
    RAISE EXCEPTION 'LC_DEMORA_MOTIVO: escribe un motivo de rechazo de 5 a 500 caracteres' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('lc.demora_autorizacion', '1', true);
  IF p_tipo = 'costo' THEN
    UPDATE public.conceptos_costo SET
      autorizacion_estado = CASE WHEN p_decision = 'autorizar' THEN 'autorizada' ELSE 'rechazada' END,
      autorizada_por = auth.uid(), autorizada_at = now(),
      motivo_rechazo = CASE WHEN p_decision = 'rechazar' THEN v_motivo END,
      deleted_at = CASE WHEN p_decision = 'rechazar' THEN now() ELSE deleted_at END
    WHERE id = p_concepto_id;
  ELSE
    UPDATE public.conceptos_venta SET
      autorizacion_estado = CASE WHEN p_decision = 'autorizar' THEN 'autorizada' ELSE 'rechazada' END,
      autorizada_por = auth.uid(), autorizada_at = now(),
      motivo_rechazo = CASE WHEN p_decision = 'rechazar' THEN v_motivo END,
      deleted_at = CASE WHEN p_decision = 'rechazar' THEN now() ELSE deleted_at END
    WHERE id = p_concepto_id;
  END IF;
  PERFORM set_config('lc.demora_autorizacion', '', true);
  RETURN jsonb_build_object('id', p_concepto_id, 'embarque_id', v_emb, 'decision', p_decision);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.autorizar_demora(uuid,text,text,numeric,text,timestamptz,text) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.autorizar_demora(uuid,text,text,numeric,text,timestamptz,text) TO authenticated, service_role;
