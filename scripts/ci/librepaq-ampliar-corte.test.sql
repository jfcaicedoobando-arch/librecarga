BEGIN;
DO $test$
DECLARE tenant uuid;
BEGIN
  IF to_regclass('puente_test.migrations') IS NULL THEN RAISE EXCEPTION 'Sólo laboratorio del puente'; END IF;
  SELECT id INTO STRICT tenant FROM public.organizations LIMIT 1;
  DELETE FROM public.lp_connections WHERE org=tenant;
  INSERT INTO public.lp_connections(org,company,rfc,cutoff,state)
    VALUES(tenant,'historico','XEXX010101003','2026-12-01','revoked');
  BEGIN
    UPDATE public.lp_connections SET cutoff='2026-01-01' WHERE org=tenant;
    RAISE EXCEPTION 'Cambio sin acuse';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_CUTOFF_MISMATCH' THEN RAISE; END IF;
  END;
  UPDATE public.lp_connections SET state='connecting',requested_cutoff='2026-01-01' WHERE org=tenant;
  BEGIN
    UPDATE public.lp_connections SET requested_cutoff='2025-01-01' WHERE org=tenant;
    RAISE EXCEPTION 'Intento alterado';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_CUTOFF_MISMATCH' THEN RAISE; END IF;
  END;
  UPDATE public.lp_connections SET state='paused',cutoff='2026-01-01',requested_cutoff=NULL WHERE org=tenant;
  IF NOT EXISTS (SELECT FROM public.lp_connections WHERE org=tenant AND cutoff='2026-01-01'
    AND company='historico' AND state='paused') THEN RAISE EXCEPTION 'Acuse inválido'; END IF;
END $test$;
ROLLBACK;
