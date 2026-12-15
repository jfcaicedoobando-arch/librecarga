-- Misma unión de importes efectivos que crear_embarque_borrador_core.
CREATE FUNCTION public._cotizacion_mezcla_tc(p_id uuid, p_ventas jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT count(*) > 1
    FROM (
      SELECT upper(btrim(COALESCE(c->>'moneda', 'MXN'))) AS m
        FROM jsonb_array_elements(
               CASE WHEN jsonb_typeof(COALESCE(p_ventas, '[]'::jsonb)) = 'array'
                    THEN p_ventas ELSE '[]'::jsonb END) c
       -- v13.823.347: el importe efectivo cae a cantidad x precio cuando el
       -- renglón legacy trae `total` nulo o 0; antes esas filas USD no contaban y
       -- una cotización mixta se convertía sin tipo de cambio.
       WHERE COALESCE(
               NULLIF(
                 CASE WHEN COALESCE(NULLIF(c->>'total', ''), '0') ~ '^-?[0-9]+(\.[0-9]+)?$'
                      THEN (c->>'total')::numeric ELSE 0 END, 0),
               CASE WHEN COALESCE(NULLIF(c->>'cantidad', ''), '0') ~ '^-?[0-9]+(\.[0-9]+)?$'
                     AND COALESCE(NULLIF(c->>'precio_unitario', ''), '0') ~ '^-?[0-9]+(\.[0-9]+)?$'
                    THEN (c->>'cantidad')::numeric * (c->>'precio_unitario')::numeric
                    ELSE 0 END
             ) <> 0
      UNION
      SELECT upper(btrim(COALESCE(cc.moneda, 'MXN')))
        FROM public.cotizacion_costos cc
       WHERE cc.cotizacion_id = p_id
         AND cc.deleted_at IS NULL
         AND COALESCE(NULLIF(cc.costo_total, 0),
                      NULLIF(COALESCE(cc.costo_unitario, 0) * COALESCE(cc.cantidad, 0), 0),
                      0) <> 0
    ) u;
$$;
REVOKE ALL ON FUNCTION public._cotizacion_mezcla_tc(uuid,jsonb) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public._cotizacion_tc_transicion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.estado IN ('Enviada','Aceptada') AND (TG_OP='INSERT' OR OLD.estado IS DISTINCT FROM NEW.estado)
     AND (coalesce(NEW.tipo_cambio_usd,0)<=0 OR NEW.tipo_cambio_usd::text IN ('NaN','Infinity','-Infinity'))
     AND public._cotizacion_mezcla_tc(NEW.id,NEW.conceptos_venta) THEN
    RAISE EXCEPTION 'LC_COT_TC_REQUERIDO: captura el tipo de cambio antes de enviar o aceptar';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._cotizacion_tc_transicion() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_cotizacion_tc_transicion BEFORE INSERT OR UPDATE OF estado ON public.cotizaciones
FOR EACH ROW EXECUTE FUNCTION public._cotizacion_tc_transicion();

-- Sin p_tc sólo consulta si debe abrirse la captura. No expone costos.
CREATE FUNCTION public.cotizacion_tc_embarque(p_id uuid, p_tc numeric DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  q public.cotizaciones%ROWTYPE;
  guardada public.cotizaciones%ROWTYPE;
BEGIN
  SELECT * INTO q FROM public.cotizaciones c WHERE c.id=p_id AND c.deleted_at IS NULL
    AND c.organization_id=public.org_scope() AND auth.uid() IS NOT NULL
    AND (public.has_role(auth.uid(),'super_admin') OR EXISTS (
      SELECT 1 FROM public.organization_members m WHERE m.organization_id=c.organization_id
        AND m.user_id=auth.uid() AND m.role::text IN ('admin_org','admin','gerente_operaciones','coordinador_logistico','operador')
        AND public.has_role(auth.uid(),m.role::text::public.app_role)
    )) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NO_AUTORIZADO' USING ERRCODE='42501'; END IF;
  IF q.estado IS DISTINCT FROM 'Aceptada' OR q.embarque_id IS NOT NULL OR q.tipo_cambio_usd IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.embarques e WHERE e.cotizacion_id=p_id AND e.deleted_at IS NULL)
     OR NOT public._cotizacion_mezcla_tc(q.id,q.conceptos_venta) THEN
    IF p_tc IS NULL THEN RETURN false; END IF;
    RAISE EXCEPTION 'La cotización cambió o ya tiene tipo de cambio. Actualiza la página.';
  END IF;
  IF p_tc IS NULL THEN RETURN true; END IF;
  IF p_tc<=0 OR p_tc::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Tipo de cambio inválido'; END IF;
  IF q.evaluacion_fiscal IS NOT NULL THEN RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA'; END IF;
  UPDATE public.cotizaciones SET tipo_cambio_usd=p_tc WHERE id=p_id AND tipo_cambio_usd IS NULL RETURNING * INTO guardada;
  IF NOT FOUND OR guardada.tipo_cambio_usd IS DISTINCT FROM p_tc OR
     (to_jsonb(guardada)-'tipo_cambio_usd'-'updated_at') IS DISTINCT FROM (to_jsonb(q)-'tipo_cambio_usd'-'updated_at') THEN
    RAISE EXCEPTION 'El tipo de cambio modificaría la cotización aceptada. Solicita revisión.';
  END IF;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.cotizacion_tc_embarque(uuid,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cotizacion_tc_embarque(uuid,numeric) TO authenticated;
