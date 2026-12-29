-- USD/MXN. Fuente pública SIDOF, indicador 158. Publicaciones verificadas con
-- la columna para pagos de Banxico. El día del cobro no se incluye en la búsqueda.
-- https://sidof.segob.gob.mx/dof/sidof/indicadores/158/20-06-2026/29-12-2026
-- Las huellas sólo cubren los tres campos públicos revisados del catálogo.
DO $$
DECLARE
  anterior text;
  posterior text;
  cambios integer;
BEGIN
  LOCK TABLE public.tipos_cambio_dof IN SHARE ROW EXCLUSIVE MODE;
  SELECT encode(sha256(convert_to(string_agg(fecha::text||'|'||fecha_publicacion_usd::text||'|'||usd_mxn::text,
          ',' ORDER BY fecha),'UTF8')),'hex')
    INTO anterior FROM public.tipos_cambio_dof
    WHERE origen='cron' AND fuente='banxico_sie' AND fecha BETWEEN '2026-06-30' AND '2026-12-29';
  -- Una base nueva no contiene el catálogo histórico de esta instalación.
  IF NOT EXISTS (SELECT FROM public.tipos_cambio_dof
       WHERE origen='cron' AND fuente='banxico_sie' AND fecha BETWEEN '2026-06-30' AND '2026-12-29') THEN RETURN; END IF;
  IF anterior IS DISTINCT FROM '2c3152469db1b566239385e9b12d7f1019e39aded4e1d55a3223480b64b1b2cf' THEN
    RAISE EXCEPTION 'TC_DOF_CORTE_MODIFICADO';
  END IF;

  WITH publicaciones(dia,valor) AS (VALUES
    (DATE '2026-06-29',17.4700),
    (DATE '2026-06-30',17.5053),
    (DATE '2026-07-01',17.4693),
    (DATE '2026-07-02',17.5368),
    (DATE '2026-07-03',17.4725),
    (DATE '2026-07-06',17.4758),
    (DATE '2026-07-07',17.4342),
    (DATE '2026-07-08',17.4958),
    (DATE '2026-07-09',17.5993),
    (DATE '2026-07-10',17.5350),
    (DATE '2026-07-13',17.4842),
    (DATE '2026-07-14',17.5023),
    (DATE '2026-07-15',17.4278),
    (DATE '2026-07-16',17.3910),
    (DATE '2026-07-17',17.4418),
    (DATE '2026-07-20',17.5242),
    (DATE '2026-07-21',17.4315),
    (DATE '2026-07-22',17.3975),
    (DATE '2026-07-23',17.3973),
    (DATE '2026-07-24',17.5130),
    (DATE '2026-07-27',17.4635),
    (DATE '2026-07-28',17.4440),
    (DATE '2026-07-29',17.4312),
    (DATE '2026-07-30',17.5133),
    (DATE '2026-07-31',17.3562),
    (DATE '2026-08-03',17.3288),
    (DATE '2026-08-04',17.3317),
    (DATE '2026-08-05',17.2717),
    (DATE '2026-08-06',17.2317),
    (DATE '2026-08-07',17.2195),
    (DATE '2026-08-10',17.1387),
    (DATE '2026-08-11',17.1408),
    (DATE '2026-08-12',17.1092),
    (DATE '2026-08-13',17.0627),
    (DATE '2026-08-14',17.0530),
    (DATE '2026-08-17',17.0218),
    (DATE '2026-08-18',17.0245),
    (DATE '2026-08-19',17.0638),
    (DATE '2026-08-20',16.9593),
    (DATE '2026-08-21',16.9583),
    (DATE '2026-08-24',16.9018),
    (DATE '2026-08-25',16.9647),
    (DATE '2026-08-26',16.9460),
    (DATE '2026-08-27',16.9660),
    (DATE '2026-08-28',16.9712),
    (DATE '2026-08-31',17.0427),
    (DATE '2026-09-01',17.0147),
    (DATE '2026-09-02',16.9755),
    (DATE '2026-09-03',16.9852),
    (DATE '2026-09-04',16.9560),
    (DATE '2026-09-07',16.8748),
    (DATE '2026-09-08',16.9237),
    (DATE '2026-09-09',16.9202),
    (DATE '2026-09-10',16.8947),
    (DATE '2026-09-11',16.9722),
    (DATE '2026-09-14',16.9707),
    (DATE '2026-09-15',17.1277),
    (DATE '2026-09-17',17.1527),
    (DATE '2026-09-18',17.1872),
    (DATE '2026-09-21',17.2450),
    (DATE '2026-09-22',17.2203),
    (DATE '2026-09-23',17.3015),
    (DATE '2026-09-24',17.5030),
    (DATE '2026-09-25',17.6425),
    (DATE '2026-09-28',17.7100),
    (DATE '2026-09-29',17.8413),
    (DATE '2026-09-30',18.0710),
    (DATE '2026-10-01',18.0692),
    (DATE '2026-10-02',18.3688),
    (DATE '2026-10-05',18.1903),
    (DATE '2026-10-06',18.1343),
    (DATE '2026-10-07',17.9670),
    (DATE '2026-10-08',17.9780),
    (DATE '2026-10-09',18.1128),
    (DATE '2026-10-12',18.4163),
    (DATE '2026-10-13',18.2542),
    (DATE '2026-10-14',18.3528),
    (DATE '2026-10-15',18.4888),
    (DATE '2026-10-16',18.4250),
    (DATE '2026-10-19',18.4930),
    (DATE '2026-10-20',18.4253),
    (DATE '2026-10-21',18.4200),
    (DATE '2026-10-22',18.6425),
    (DATE '2026-10-23',18.7005),
    (DATE '2026-10-26',18.6670),
    (DATE '2026-10-27',18.5798),
    (DATE '2026-10-28',18.6525),
    (DATE '2026-10-29',18.6673),
    (DATE '2026-10-30',18.8148),
    (DATE '2026-11-03',18.7962),
    (DATE '2026-11-04',18.7592),
    (DATE '2026-11-05',18.6285),
    (DATE '2026-11-06',18.7147),
    (DATE '2026-11-09',18.6297),
    (DATE '2026-11-10',18.5983),
    (DATE '2026-11-11',18.6678),
    (DATE '2026-11-12',18.6192),
    (DATE '2026-11-13',18.6188),
    (DATE '2026-11-17',18.5525),
    (DATE '2026-11-18',18.4677),
    (DATE '2026-11-19',18.6723),
    (DATE '2026-11-20',19.0270),
    (DATE '2026-11-23',19.0228),
    (DATE '2026-11-24',19.1648),
    (DATE '2026-11-25',19.3668),
    (DATE '2026-11-26',19.7040),
    (DATE '2026-11-27',19.7203),
    (DATE '2026-11-30',19.6598),
    (DATE '2026-12-01',19.7268),
    (DATE '2026-12-02',19.6533),
    (DATE '2026-12-03',19.6127),
    (DATE '2026-12-04',19.6772),
    (DATE '2026-12-07',19.7427),
    (DATE '2026-12-08',19.8195),
    (DATE '2026-12-09',19.9158),
    (DATE '2026-12-10',19.7590),
    (DATE '2026-12-11',19.8703),
    (DATE '2026-12-14',19.9222),
    (DATE '2026-12-15',19.8735),
    (DATE '2026-12-16',19.8737),
    (DATE '2026-12-17',19.9660),
    (DATE '2026-12-18',19.9257),
    (DATE '2026-12-21',20.0927),
    (DATE '2026-12-22',19.9452),
    (DATE '2026-12-23',19.9640),
    (DATE '2026-12-24',19.9072),
    (DATE '2026-12-28',19.8510)
  ), periodos AS (
    SELECT dia,valor,lead(dia,1,DATE '2026-12-29') OVER (ORDER BY dia) AS hasta FROM publicaciones
  )
  UPDATE public.tipos_cambio_dof t
    SET usd_mxn=p.valor,fecha_publicacion_usd=p.dia,fuente='sidof_158'
    FROM periodos p
    WHERE t.origen='cron' AND t.fuente='banxico_sie' AND t.fecha BETWEEN '2026-06-30' AND '2026-12-29'
      AND t.fecha>p.dia AND t.fecha<=p.hasta;
  GET DIAGNOSTICS cambios = ROW_COUNT;
  SELECT encode(sha256(convert_to(string_agg(fecha::text||'|'||fecha_publicacion_usd::text||'|'||usd_mxn::text,
          ',' ORDER BY fecha),'UTF8')),'hex')
    INTO posterior FROM public.tipos_cambio_dof
    WHERE origen='cron' AND fuente='sidof_158' AND fecha BETWEEN '2026-06-30' AND '2026-12-29';
  IF cambios<>183 OR posterior IS DISTINCT FROM '5b0176a790d0758a762c1047711cd832d2ca4e0cf5689d46747ca5467931e22a' THEN
    RAISE EXCEPTION 'TC_DOF_REVISAR_PUBLICACIONES';
  END IF;
END $$;
--> statement-breakpoint
-- El RPC manual conserva sus permisos. Evitar una fecha oficial heredada y
-- proteger ajustes humanos de las recargas automáticas, incluso concurrentes.
CREATE FUNCTION public._tc_dof_proteger_origen() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF NEW.origen='manual' THEN
    NEW.fuente:='manual';
    NEW.fecha_publicacion_usd:=NULL;
  ELSIF TG_OP='UPDATE' AND OLD.origen='manual' THEN
    RETURN NULL;
  ELSIF NEW.fuente='sidof_158' THEN
    IF NEW.fecha_publicacion_usd IS NULL OR NEW.fecha_publicacion_usd NOT BETWEEN NEW.fecha-7 AND NEW.fecha-1
        OR NEW.usd_mxn NOT BETWEEN 5 AND 40 THEN
      RAISE EXCEPTION 'TC_DOF_PUBLICACION_INVALIDA' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' THEN NEW.eur_mxn:=coalesce(NEW.eur_mxn,OLD.eur_mxn); END IF;
  ELSIF TG_OP='UPDATE' AND OLD.fuente='sidof_158' THEN
    RAISE EXCEPTION 'TC_DOF_ORIGEN_OBSOLETO' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._tc_dof_proteger_origen() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER tc_dof_proteger_origen BEFORE INSERT OR UPDATE ON public.tipos_cambio_dof
FOR EACH ROW EXECUTE FUNCTION public._tc_dof_proteger_origen();
