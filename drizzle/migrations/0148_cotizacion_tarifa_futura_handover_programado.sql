-- Cotizar con tarifas de vigencia futura y handover manual diferido.
ALTER TABLE public.cotizaciones
  ADD COLUMN IF NOT EXISTS fecha_estimada_operacion date,
  ADD COLUMN IF NOT EXISTS handover_liberado_at timestamptz,
  ADD COLUMN IF NOT EXISTS notificado_handover_at timestamptz;
COMMENT ON COLUMN public.cotizaciones.fecha_estimada_operacion IS 'Fecha estimada de operación capturada por el comercial cuando la tarifa inicia en el futuro.';

CREATE INDEX IF NOT EXISTS idx_cotizaciones_handover_programado
  ON public.cotizaciones (organization_id, fecha_estimada_operacion)
  WHERE fecha_estimada_operacion IS NOT NULL AND handover_liberado_at IS NULL;

CREATE OR REPLACE FUNCTION public._cotizacion_tarifa_futura(p_tarifa_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT t.vigente_desde > public.fecha_negocio_mx()
    FROM public.costeo_tarifas t WHERE t.id = p_tarifa_id), false);
$$;
REVOKE ALL ON FUNCTION public._cotizacion_tarifa_futura(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._cotizacion_handover_programado_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF (NEW.fecha_estimada_operacion IS DISTINCT FROM OLD.fecha_estimada_operacion
      OR NEW.handover_liberado_at IS DISTINCT FROM OLD.handover_liberado_at
      OR NEW.notificado_handover_at IS DISTINCT FROM OLD.notificado_handover_at)
     AND current_setting('lc.handover_programado', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'LC_SIN_PERMISO: el handover programado sólo cambia por su acción' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_cotizacion_handover_programado_guard ON public.cotizaciones;
CREATE TRIGGER trg_cotizacion_handover_programado_guard BEFORE UPDATE ON public.cotizaciones
  FOR EACH ROW EXECUTE FUNCTION public._cotizacion_handover_programado_guard();


DO $mig$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public._cotizacion_crear_handover'::regproc);
  d := replace(d, $x$  IF NEW.autorizada_at IS NULL OR OLD.autorizada_at IS NOT NULL THEN RETURN NEW; END IF;$x$,
$x$  IF NEW.autorizada_at IS NULL THEN RETURN NEW; END IF;
  IF OLD.autorizada_at IS NOT NULL
     AND NOT (OLD.handover_liberado_at IS NULL AND NEW.handover_liberado_at IS NOT NULL) THEN RETURN NEW; END IF;
  -- Tarifa que aún no inicia: el handover espera la liberación manual.
  IF NEW.handover_liberado_at IS NULL AND public._cotizacion_tarifa_futura(NEW.tarifa_id) THEN RETURN NEW; END IF;$x$);
  IF position('_cotizacion_tarifa_futura' in d) = 0 THEN RAISE EXCEPTION 'handover sin parche'; END IF;
  EXECUTE d;
  d := pg_get_functiondef('public._cotizacion_embarque_al_aceptar'::regproc);
  d := replace(d, $x$BEGIN
  SELECT coordinador_id INTO v_coord$x$, $x$BEGIN
  IF NEW.handover_liberado_at IS NULL AND public._cotizacion_tarifa_futura(NEW.tarifa_id) THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.embarques em WHERE em.cotizacion_id = NEW.id
             AND em.deleted_at IS NULL AND em.estado::text <> 'Cancelado') THEN RETURN NEW; END IF;
  SELECT coordinador_id INTO v_coord$x$);
  IF position('_cotizacion_tarifa_futura' in d) = 0 THEN RAISE EXCEPTION 'embarque sin parche'; END IF;
  EXECUTE d;
  -- Tarifas que inician en el futuro se pueden cotizar (sólo se exige que no hayan vencido).
  d := pg_get_functiondef('public.crm_aplicar_tarifa_tarifario'::regproc);
  IF position($x$     AND (vigente_desde IS NULL OR vigente_desde <= v_fecha_carga)$x$ in d) = 0 THEN RAISE EXCEPTION 'aplicar sin patrón'; END IF;
  EXECUTE replace(d, $x$     AND (vigente_desde IS NULL OR vigente_desde <= v_fecha_carga)$x$, '');
  d := pg_get_functiondef('public.crm_vincular_cotizacion_cliente_pricing'::regproc);
  IF position($x$    OR (v_t.vigente_desde IS NOT NULL AND v_t.vigente_desde > v_fecha_carga)$x$ in d) = 0 THEN RAISE EXCEPTION 'vincular sin patrón'; END IF;
  EXECUTE replace(d, $x$    OR (v_t.vigente_desde IS NOT NULL AND v_t.vigente_desde > v_fecha_carga)$x$, '');
  d := pg_get_functiondef('public.guard_cotizacion_origen_pricing'::regproc);
  IF position($x$          AND (t.vigente_desde IS NULL OR t.vigente_desde <= greatest(public.fecha_negocio_mx(), s.fecha_tentativa_carga))$x$ in d) = 0 THEN RAISE EXCEPTION 'guard sin patrón'; END IF;
  EXECUTE replace(d, $x$          AND (t.vigente_desde IS NULL OR t.vigente_desde <= greatest(public.fecha_negocio_mx(), s.fecha_tentativa_carga))$x$, '');
END $mig$;

DROP TRIGGER IF EXISTS trg_cotizacion_crear_handover ON public.cotizaciones;
CREATE TRIGGER trg_cotizacion_crear_handover AFTER UPDATE ON public.cotizaciones FOR EACH ROW
  WHEN ((old.autorizada_at IS NULL AND new.autorizada_at IS NOT NULL)
     OR (old.handover_liberado_at IS NULL AND new.handover_liberado_at IS NOT NULL))
  EXECUTE FUNCTION public._cotizacion_crear_handover();
DROP TRIGGER IF EXISTS trg_cotizacion_zz_embarque_al_aceptar ON public.cotizaciones;
CREATE TRIGGER trg_cotizacion_zz_embarque_al_aceptar AFTER UPDATE OF estado, handover_liberado_at ON public.cotizaciones FOR EACH ROW
  WHEN (new.estado = 'Aceptada'::estado_cotizacion AND (old.estado IS DISTINCT FROM new.estado
     OR (old.handover_liberado_at IS NULL AND new.handover_liberado_at IS NOT NULL)))
  EXECUTE FUNCTION public._cotizacion_embarque_al_aceptar();

CREATE OR REPLACE FUNCTION public._embarque_tarifa_aun_no_vigente_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_tarifa uuid; v_lib timestamptz;
BEGIN
  IF NEW.cotizacion_id IS NULL THEN RETURN NEW; END IF;
  SELECT c.tarifa_id, c.handover_liberado_at INTO v_tarifa, v_lib
    FROM public.cotizaciones c WHERE c.id = NEW.cotizacion_id;
  IF v_lib IS NULL AND public._cotizacion_tarifa_futura(v_tarifa) THEN
    RAISE EXCEPTION 'LC_TARIFA_AUN_NO_VIGENTE: la tarifa de la cotización aún no inicia' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._embarque_tarifa_aun_no_vigente_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_embarque_tarifa_aun_no_vigente ON public.embarques;
CREATE TRIGGER trg_embarque_tarifa_aun_no_vigente BEFORE INSERT ON public.embarques
  FOR EACH ROW EXECUTE FUNCTION public._embarque_tarifa_aun_no_vigente_guard();

CREATE OR REPLACE FUNCTION public.cotizacion_programar_handover(p_cotizacion_id uuid, p_fecha date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cotizaciones; v_inicio date;
BEGIN
  SELECT * INTO c FROM public.cotizaciones WHERE id = p_cotizacion_id AND deleted_at IS NULL FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'LC_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._assert_writer_cotizacion(c.organization_id);
  IF c.estado <> 'Aceptada' OR c.handover_liberado_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: sólo cotizaciones aceptadas pendientes de handover' USING ERRCODE = 'P0001';
  END IF;
  SELECT vigente_desde INTO v_inicio FROM public.costeo_tarifas WHERE id = c.tarifa_id;
  IF NOT public._cotizacion_tarifa_futura(c.tarifa_id) AND c.fecha_estimada_operacion IS NULL THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: la tarifa ya está vigente' USING ERRCODE = 'P0001';
  END IF;
  IF p_fecha IS NULL OR (v_inicio IS NOT NULL AND p_fecha < v_inicio) THEN
    RAISE EXCEPTION 'LC_FECHA_INVALIDA: la fecha estimada no puede ser anterior al inicio de la tarifa' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('lc.handover_programado', '1', true);
  UPDATE public.cotizaciones SET fecha_estimada_operacion = p_fecha,
    notificado_handover_at = CASE WHEN p_fecha IS DISTINCT FROM c.fecha_estimada_operacion THEN NULL ELSE notificado_handover_at END
   WHERE id = c.id;
  PERFORM set_config('lc.handover_programado', '', true);
END $$;

CREATE OR REPLACE FUNCTION public.cotizacion_pasar_a_handover(p_cotizacion_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cotizaciones;
BEGIN
  SELECT * INTO c FROM public.cotizaciones WHERE id = p_cotizacion_id AND deleted_at IS NULL FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'LC_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._assert_writer_cotizacion(c.organization_id);
  IF c.estado <> 'Aceptada' OR c.autorizada_at IS NULL OR c.handover_liberado_at IS NOT NULL
     OR c.fecha_estimada_operacion IS NULL THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: la cotización no está pendiente de handover' USING ERRCODE = 'P0001';
  END IF;
  IF public._cotizacion_tarifa_futura(c.tarifa_id) THEN
    RAISE EXCEPTION 'LC_TARIFA_AUN_NO_VIGENTE: la tarifa de la cotización aún no inicia' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('lc.handover_programado', '1', true);
  UPDATE public.cotizaciones SET handover_liberado_at = now() WHERE id = c.id;
  PERFORM set_config('lc.handover_programado', '', true);
END $$;
REVOKE ALL ON FUNCTION public.cotizacion_programar_handover(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cotizacion_pasar_a_handover(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cotizacion_programar_handover(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cotizacion_pasar_a_handover(uuid) TO authenticated;

-- Aviso diario (una vez) al comercial responsable cuando llega la fecha estimada.
CREATE OR REPLACE FUNCTION public.cotizacion_avisar_handover_programado()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_n integer;
BEGIN
  PERFORM set_config('lc.handover_programado', '1', true);
  WITH due AS (
    SELECT c.id, c.organization_id, c.folio, c.oportunidad_id,
           COALESCE(o.vendedor_id, c.vendedor_id) AS uid
      FROM public.cotizaciones c
      LEFT JOIN public.crm_oportunidades o ON o.id = c.oportunidad_id
     WHERE c.fecha_estimada_operacion IS NOT NULL AND c.handover_liberado_at IS NULL
       AND c.notificado_handover_at IS NULL AND c.deleted_at IS NULL AND c.estado = 'Aceptada'
       AND c.fecha_estimada_operacion <= public.fecha_negocio_mx()
       AND NOT public._cotizacion_tarifa_futura(c.tarifa_id)
     LIMIT 500
  ), ins AS (
    INSERT INTO public.crm_notificaciones (organization_id, user_id, tipo, titulo, mensaje, link)
    SELECT organization_id, uid, 'handover_programado',
      'Ya puedes pasar a handover ' || COALESCE(folio, ''),
      'Llegó la fecha estimada de operación; da clic en "Pasar a handover" en la cotización.',
      '/cotizaciones/' || id
      FROM due WHERE uid IS NOT NULL
  )
  UPDATE public.cotizaciones c SET notificado_handover_at = now() FROM due WHERE c.id = due.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('lc.handover_programado', '', true);
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.cotizacion_avisar_handover_programado() FROM PUBLIC, anon, authenticated;
