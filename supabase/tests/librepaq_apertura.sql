-- Las cuentas que nacen al corte o después comparan el saldo capturado,
-- excluyendo las transferencias y cargos que se enviarán por separado.
BEGIN;
DO $$
DECLARE
  demo uuid:=gen_random_uuid(); cutoff date:='2026-11-01'; old_bank uuid:=gen_random_uuid();
  bank uuid:=gen_random_uuid(); future uuid:=gen_random_uuid(); negative uuid:=gen_random_uuid();
  k text; actual jsonb; sr text:='opening:'||future;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(demo,'Auditoría de aperturas aislada');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(old_bank,demo,'Anterior','BBVA','MXN',200,cutoff-1),
          (bank,demo,'Mismo día','BBVA','MXN',500,cutoff),
          (future,demo,'Posterior','BBVA','MXN',900,cutoff+1),
          (negative,demo,'Sobregiro','BBVA','MXN',-100,cutoff+1);
  INSERT INTO public.lp_connections(org,rfc,cutoff,state) VALUES(demo,'AAA010101AAA',cutoff,'paused');
  PERFORM public.lp_seed(demo,cutoff);
  PERFORM public.lp_seed(demo,cutoff);
  IF (SELECT count(*) FROM public.lp_outbox q WHERE q.org=demo AND q.source LIKE 'opening:%')<>4 THEN
    RAISE EXCEPTION 'Una entrega por apertura, incluida la fecha de corte y altas posteriores'; END IF;
  FOR k IN SELECT q.source FROM public.lp_outbox q WHERE q.org=demo AND q.kind='receipt' LOOP
    actual:=public.lp_source(demo,'receipt',k,cutoff);
    IF actual->>'state' IS DISTINCT FROM 'active' OR NOT EXISTS (
      SELECT FROM public.cuentas_bancarias b WHERE b.organization_id=demo AND b.id=(actual->>'bankId')::uuid
        AND b.fecha_saldo_inicial=(actual->>'date')::date AND b.saldo_inicial=(actual->>'openAmount')::numeric) THEN
      RAISE EXCEPTION 'Saldo o fecha incorrectos %',actual; END IF;
  END LOOP;
  actual:=public.lp_source(demo,'payment','opening:'||negative,cutoff);
  IF actual->>'state' IS DISTINCT FROM 'active' OR (actual->>'openAmount')::numeric<>100
    OR (public.lp_balances(demo,cutoff+1)->>'banks')::numeric<>1500 THEN RAISE EXCEPTION 'Sobregiro'; END IF;
  UPDATE public.lp_outbox SET payload=public.lp_source(demo,'receipt',sr,cutoff),status='approved'
    WHERE org=demo AND source=sr AND kind='receipt';
  UPDATE public.cuentas_bancarias SET saldo_inicial=-90,fecha_saldo_inicial=cutoff+4 WHERE id=future;
  actual:=public.lp_source(demo,'payment',sr,cutoff);
  IF actual->>'state' IS DISTINCT FROM 'active' OR (actual->>'openAmount')::numeric<>90
    OR (actual->>'date')::date<>cutoff+4 OR public.lp_source(demo,'receipt',sr,cutoff)->>'state'<>'excluded'
    THEN RAISE EXCEPTION 'El cambio de signo es una sola propuesta de sustitución %',actual; END IF;
  UPDATE public.cuentas_bancarias SET saldo_inicial=0 WHERE id=future;
  IF public.lp_source(demo,'receipt',sr,cutoff)->>'state' IS DISTINCT FROM 'cancelled'
    THEN RAISE EXCEPTION 'Eliminar apertura al quedar en cero'; END IF;
  IF public.lp_source(gen_random_uuid(),'receipt',sr,cutoff)->>'bankId' IS NOT NULL
     OR has_function_privilege('authenticated','public.lp_bank_opening(uuid,text,text,date,jsonb)','EXECUTE')
    THEN RAISE EXCEPTION 'Aislamiento de aperturas'; END IF;
END $$;
ROLLBACK;
