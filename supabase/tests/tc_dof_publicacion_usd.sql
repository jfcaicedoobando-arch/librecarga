-- 0262. Fechas y valores sintéticos, fuera del corte histórico de la migración.
BEGIN;
DO $test$
DECLARE
  dia constant date := DATE '1902-01-16';
  caso record;
  afectadas integer;
BEGIN
  IF has_function_privilege('anon','public._tc_dof_proteger_origen()','EXECUTE')
     OR has_function_privilege('authenticated','public._tc_dof_proteger_origen()','EXECUTE') THEN
    RAISE EXCEPTION 'La función del trigger quedó expuesta';
  END IF;

  FOR caso IN
    SELECT * FROM (VALUES
      (NULL::date, 18), (dia, 18), (dia + 1, 18), (dia - 8, 18),
      (dia - 1, 4.9999), (dia - 1, 40.0001)
    ) AS datos(publicacion, usd)
  LOOP
    BEGIN
      INSERT INTO public.tipos_cambio_dof(fecha, usd_mxn, fuente, origen, fecha_publicacion_usd)
      VALUES (dia, caso.usd, 'sidof_158', 'cron', caso.publicacion);
      RAISE EXCEPTION 'Publicación inválida aceptada para % a %', caso.publicacion, caso.usd;
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM <> 'TC_DOF_PUBLICACION_INVALIDA' THEN RAISE; END IF;
    END;
  END LOOP;

  -- Ambos límites son inclusivos. Una recarga sin EUR conserva el dato anterior.
  INSERT INTO public.tipos_cambio_dof(fecha, usd_mxn, eur_mxn, fuente, origen, fecha_publicacion_usd)
  VALUES (dia, 5, 21.1250, 'sidof_158', 'cron', dia - 7);
  UPDATE public.tipos_cambio_dof
     SET usd_mxn = 40, eur_mxn = NULL, fecha_publicacion_usd = dia - 1
   WHERE fecha = dia;
  IF NOT EXISTS (SELECT FROM public.tipos_cambio_dof WHERE fecha = dia AND usd_mxn = 40
       AND eur_mxn = 21.1250 AND fecha_publicacion_usd = dia - 1) THEN
    RAISE EXCEPTION 'La recarga perdió EUR o no actualizó la referencia';
  END IF;

  BEGIN
    UPDATE public.tipos_cambio_dof SET fecha_publicacion_usd = dia WHERE fecha = dia;
    RAISE EXCEPTION 'La actualización aceptó una publicación del mismo día';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'TC_DOF_PUBLICACION_INVALIDA' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.tipos_cambio_dof SET fuente = 'banxico_sie' WHERE fecha = dia;
    RAISE EXCEPTION 'Una recarga anterior sustituyó la fuente SIDOF';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'TC_DOF_ORIGEN_OBSOLETO' THEN RAISE; END IF;
  END;

  -- El RPC manual sólo actualiza importes y origen en el conflicto.
  INSERT INTO public.tipos_cambio_dof(fecha, usd_mxn, eur_mxn, fuente, origen)
  VALUES (dia, 18, NULL, 'banxico_sie', 'manual'), (dia + 1, 19, 22, 'banxico_sie', 'manual')
  ON CONFLICT (fecha) DO UPDATE SET usd_mxn = EXCLUDED.usd_mxn,
    eur_mxn = coalesce(EXCLUDED.eur_mxn, public.tipos_cambio_dof.eur_mxn), origen = 'manual';
  IF (SELECT count(*) FROM public.tipos_cambio_dof WHERE fecha IN (dia, dia + 1)
       AND origen = 'manual' AND fuente = 'manual' AND fecha_publicacion_usd IS NULL) <> 2 THEN
    RAISE EXCEPTION 'La captura manual conservó metadatos oficiales';
  END IF;

  -- El lote diario envía origen y fuente. Sólo se guarda la fecha libre.
  INSERT INTO public.tipos_cambio_dof(fecha, usd_mxn, eur_mxn, fuente, origen, fecha_publicacion_usd)
  VALUES (dia, 23, 24, 'sidof_158', 'cron', dia - 1),
         (dia + 2, 20, 22, 'sidof_158', 'cron', dia + 1)
  ON CONFLICT (fecha) DO UPDATE SET usd_mxn = EXCLUDED.usd_mxn, eur_mxn = EXCLUDED.eur_mxn,
    fuente = EXCLUDED.fuente, origen = EXCLUDED.origen, fecha_publicacion_usd = EXCLUDED.fecha_publicacion_usd;
  GET DIAGNOSTICS afectadas = ROW_COUNT;
  IF afectadas <> 1 OR NOT EXISTS (SELECT FROM public.tipos_cambio_dof WHERE fecha = dia
       AND origen = 'manual' AND fuente = 'manual' AND fecha_publicacion_usd IS NULL
       AND usd_mxn = 18 AND eur_mxn = 21.1250)
     OR NOT EXISTS (SELECT FROM public.tipos_cambio_dof WHERE fecha = dia + 2
       AND origen = 'cron' AND fuente = 'sidof_158' AND fecha_publicacion_usd = dia + 1 AND usd_mxn = 20) THEN
    RAISE EXCEPTION 'La recarga alteró una captura manual o perdió una fila válida';
  END IF;
END
$test$;
ROLLBACK;
