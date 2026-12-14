-- H04. Acuse y cartera no son intercambiables. La cola se consulta al corte y por organización.
BEGIN;
DO $$
DECLARE
  org_a uuid:=gen_random_uuid(); org_b uuid:=gen_random_uuid(); result jsonb;
  d jsonb:='{"date":"2026-11-21","currency":"MXN","rate":1,"amount":80,"reference":"Prueba","state":"active"}';
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(org_a,'Cierre A'),(org_b,'Cierre B');
  INSERT INTO public.lp_connections(org,rfc,cutoff,state)
    VALUES(org_a,'AAA010101AAA','2026-11-01','active'),(org_b,'BBB010101BBB','2026-11-01','paused');
  INSERT INTO public.lp_outbox(org,kind,source,payload,status) VALUES
    (org_a,'advance','enviado',d,'failed'),(org_a,'advance','enviado',d,'pending'),
    (org_a,'advance','reintento',d,'retry'),(org_a,'advance','salida',d,'sending'),
    (org_a,'advance','fallo',d,'failed'),(org_b,'advance','otro',d,'queued'),
    (org_a,'advance','posterior',d||'{"date":"2026-12-01"}','queued');
  INSERT INTO public.lp_outbox(org,kind,source,payload,status)
    SELECT org_a,'advance','fila-'||i,d,'queued' FROM generate_series(1,49) i;
  result:=public.lp_closing_origin(org_a,'2026-11-30',0);
  IF (result->>'count')::int<>52 OR jsonb_array_length(result->'rows')<>51
    OR jsonb_array_length(public.lp_closing_origin(org_a,'2026-11-30',1)->'rows')<>2
    OR (public.lp_closing_origin(org_a,'2026-11-20')->>'count')::int<>0
    OR (public.lp_closing_origin(org_b,'2026-11-30')->>'count')::int<>1
    THEN RAISE EXCEPTION 'Pendientes de cierre por organización, versión o corte incorrectos'; END IF;
  IF has_function_privilege('authenticated','public.lp_closing_origin(uuid,date,integer)','execute')
    OR has_function_privilege('anon','public.lp_closing_origin(uuid,date,integer)','execute')
    THEN RAISE EXCEPTION 'Los pendientes de origen requieren autorización en Edge'; END IF;
END $$;
ROLLBACK;
