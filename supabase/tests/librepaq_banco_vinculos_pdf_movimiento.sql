-- Lectura del vínculo vigente al PDF, siempre en un esquema de prueba.
BEGIN;
SET LOCAL ROLE postgres;
CREATE FUNCTION pg_temp.vinculo_id(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('aa400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
INSERT INTO public.organizations(id,nombre)
VALUES(pg_temp.vinculo_id(1),'Banco PDF QA'),(pg_temp.vinculo_id(2),'Otra empresa QA'),
      (pg_temp.vinculo_id(3),'Empresa sin piloto QA');
INSERT INTO auth.users(id,email,raw_user_meta_data)
SELECT pg_temp.vinculo_id(n),'vinculo-'||n||'@example.test','{"skip_auto_org":true}'::jsonb
FROM generate_series(11,14) n;
INSERT INTO public.organization_members(organization_id,user_id,role)
VALUES(pg_temp.vinculo_id(1),pg_temp.vinculo_id(11),'contador'),
      (pg_temp.vinculo_id(1),pg_temp.vinculo_id(12),'customer_service'),
      (pg_temp.vinculo_id(2),pg_temp.vinculo_id(13),'contador'),
      (pg_temp.vinculo_id(3),pg_temp.vinculo_id(14),'contador');
INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
VALUES(pg_temp.vinculo_id(1),'AAA010101AAA','2026-01-01','paused',true),
      (pg_temp.vinculo_id(2),'BBB010101BBB','2026-01-01','paused',true);
INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
SELECT pg_temp.vinculo_id(n),pg_temp.vinculo_id(org),'QA '||n,'BBVA',moneda,1000,'2026-08-01',true
FROM (VALUES(21,1,'MXN'::public.moneda),(22,1,'USD'::public.moneda),(23,2,'MXN'::public.moneda)) v(n,org,moneda);

INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
SELECT pg_temp.vinculo_id(cuenta),'vinculo-digest-'||d,'fixture'::bytea,'qa.pdf',pg_temp.vinculo_id(11)
FROM (VALUES (21,31),(22,32),(23,33),(21,34)) v(cuenta,d);
INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version)
SELECT pg_temp.vinculo_id(n),pg_temp.vinculo_id(org),pg_temp.vinculo_id(cuenta),'vinculo-digest-'||n,
  moneda,'2026-08-01','2026-08-28','laboratorio','AAA010101AAA','fixture'::bytea,version
FROM (VALUES(31,1,21,'MXN',1),(32,1,22,'USD',2),(33,2,23,'MXN',1)) v(n,org,cuenta,moneda,version);
INSERT INTO public.banco_versiones(estado_id,version,origen,estado,autor)
SELECT pg_temp.vinculo_id(n),version,'manual',estado,pg_temp.vinculo_id(11)
FROM (VALUES(31,1,'verified'),(32,1,'verified'),(32,2,'review'),(33,1,'verified')) v(n,version,estado);

INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
  archivo,huella,ocurrencia,autor,origen)
SELECT pg_temp.vinculo_id(n),pg_temp.vinculo_id(org),pg_temp.vinculo_id(cuenta),moneda,
  CASE WHEN digest=34 THEN '2026-08-29'::date ELSE '2026-08-28'::date END,
  'QA-'||n,'Cargo QA',-100,'estado-qa','fixture-'||n,1,pg_temp.vinculo_id(11),'vinculo-digest-'||digest
FROM (VALUES(41,1,21,'MXN',31),(42,1,21,'MXN',31),(43,1,21,'MXN',31),(44,1,21,'USD',31),
            (45,1,22,'USD',32),(46,2,23,'MXN',33),(47,1,21,'MXN',34)) v(n,org,cuenta,moneda,digest);
INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,concepto,cargo,abono,hash_dedupe,importado_por,deleted_at)
SELECT pg_temp.vinculo_id(n),pg_temp.vinculo_id(org),pg_temp.vinculo_id(cuenta),'2026-08-28',
  'Cargo auxiliar QA',100,0,'manual-vinculo-qa-'||n,pg_temp.vinculo_id(11),CASE WHEN n=54 THEN now() END
FROM (VALUES(51,1,21),(52,1,21),(53,1,21),(54,1,21),(55,1,21),(56,1,21),(57,2,23),(58,1,22),(59,1,21)) v(n,org,cuenta);
INSERT INTO public.banco_aplicaciones(id,evidencia_id,movimiento_id,importe,motivo,autor,reverso,solicitud)
SELECT pg_temp.vinculo_id(n),pg_temp.vinculo_id(evidencia),pg_temp.vinculo_id(movimiento),importe,'Aplicación QA',
  pg_temp.vinculo_id(11),pg_temp.vinculo_id(reverso),gen_random_uuid()
FROM (VALUES(61,41,51,100,NULL::int),(62,42,52,30,NULL),(63,43,53,100,NULL),(64,43,53,100,63),
            (65,43,54,100,NULL),(66,44,56,100,NULL),(67,46,57,100,NULL),(68,45,58,100,NULL),
            (69,47,59,100,NULL)) v(n,evidencia,movimiento,importe,reverso) ORDER BY n;

DO $acl$
BEGIN
  IF NOT has_function_privilege('authenticated','public.banco_vinculos_pdf_movimiento(uuid[])','EXECUTE')
    OR has_function_privilege('anon','public.banco_vinculos_pdf_movimiento(uuid[])','EXECUTE')
    OR has_function_privilege('service_role','public.banco_vinculos_pdf_movimiento(uuid[])','EXECUTE')
    OR has_table_privilege('authenticated','public.banco_aplicaciones','SELECT')
  THEN RAISE EXCEPTION 'Cambió la frontera de lectura bancaria'; END IF;
END $acl$;

SET LOCAL ROLE authenticated;
DO $vinculos$
DECLARE r jsonb; ids uuid[]; persona int; lote uuid[];
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.vinculo_id(11),'role','authenticated')::text,true);
  SELECT array_agg(pg_temp.vinculo_id(n)) INTO ids FROM generate_series(51,59) n;
  SELECT jsonb_agg(to_jsonb(v) ORDER BY v.movimiento) INTO r FROM public.banco_vinculos_pdf_movimiento(ids) v;
  IF r IS DISTINCT FROM jsonb_build_array(
    jsonb_build_object('movimiento',pg_temp.vinculo_id(51),'estado','vinculado','cuenta',pg_temp.vinculo_id(21),'mes','2026-08','linea',pg_temp.vinculo_id(41)),
    jsonb_build_object('movimiento',pg_temp.vinculo_id(52),'estado','parcial','cuenta',pg_temp.vinculo_id(21),'mes','2026-08','linea',pg_temp.vinculo_id(42)))
  THEN RAISE EXCEPTION 'Vínculos completos, parciales o aislados incorrectos: %',r; END IF;

  FOREACH persona IN ARRAY ARRAY[12,14] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.vinculo_id(persona),'role','authenticated')::text,true);
    BEGIN
      PERFORM public.banco_vinculos_pdf_movimiento(ids);
      RAISE EXCEPTION 'Se aceptó perfil sin permiso o sin piloto';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.vinculo_id(13),'role','authenticated')::text,true);
  IF (SELECT count(*) FROM public.banco_vinculos_pdf_movimiento(ids))<>1 OR NOT EXISTS (
    SELECT FROM public.banco_vinculos_pdf_movimiento(ids) WHERE movimiento=pg_temp.vinculo_id(57)
  ) THEN RAISE EXCEPTION 'La otra empresa recibió movimientos ajenos'; END IF;
  FOREACH lote SLICE 1 IN ARRAY ARRAY[ARRAY[NULL::uuid],ARRAY[pg_temp.vinculo_id(57)]] LOOP
    IF lote[1] IS NOT NULL THEN lote:=array_fill(lote[1], ARRAY[201]); END IF;
    BEGIN
      PERFORM public.banco_vinculos_pdf_movimiento(lote);
      RAISE EXCEPTION 'Se aceptó lote inválido';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
END $vinculos$;
ROLLBACK;
