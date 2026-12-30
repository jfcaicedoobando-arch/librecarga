-- Cola sintética pausada. La fecha preparada y la vigente pueden diferir.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 org_ uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid(); factura uuid:=gen_random_uuid();
 vigente uuid:=gen_random_uuid(); preparado uuid:=gen_random_uuid(); relacionado uuid:=gen_random_uuid();
 dia date:='2026-08-31'; consulta jsonb:=jsonb_build_object('vista','envios','inicio',dia,'fin',dia);
 una jsonb; dos jsonb; filtro jsonb; cantidad int; inicio timestamptz;
BEGIN
 IF has_function_privilege('authenticated','public._mcp_envios(uuid,jsonb)','EXECUTE')
    OR has_function_privilege('service_role','public._mcp_envios(uuid,jsonb)','EXECUTE')
    THEN RAISE EXCEPTION 'Lectura privada expuesta'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(org_,'Cola de laboratorio');
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,org_,'Cliente QA','cola@example.test');
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,
   moneda,tipo_cambio,metodo_pago,fecha_emision,fecha_vencimiento,estado,uuid_fiscal)
 VALUES(factura,org_,cliente,'Cliente QA','COLA-QA',100,0,100,'MXN',1,'PPD',dia-1,dia+30,'Emitida',vigente);
 INSERT INTO public.lp_connections(org,rfc,cutoff,state) VALUES(org_,'BBB010101BBB',dia-31,'paused');
 -- Las primeras 1588 versiones no pertenecen al día solicitado.
 INSERT INTO public.lp_outbox(org,kind,source)
 SELECT org_,'sale',factura::text FROM generate_series(1,1588);
 una:=public._mcp_envios(org_,jsonb_build_object('inicio',dia-1,'fin',dia-1));
 IF (una#>'{eventos,0}') @> '{"tcPreparado":null,"tcVigente":1,"discrepanciaTc":null}' IS NOT TRUE
    THEN RAISE EXCEPTION 'No comparar una versión aún sin preparar'; END IF;
 FOREACH cantidad IN ARRAY ARRAY[0,44,50,51] LOOP
   INSERT INTO public.lp_outbox(org,kind,source,payload)
   SELECT org_,'sale',factura::text,jsonb_build_object('date',dia,'uuid',preparado,'relatedUuid',relacionado,
     'rate',CASE WHEN n=1 THEN 17.1092 ELSE 1.00 END,'issue','interno','_xml','interno')
   FROM generate_series(1,CASE cantidad WHEN 0 THEN 0 WHEN 44 THEN 44 WHEN 50 THEN 6 ELSE 1 END) t(n);
   inicio:=clock_timestamp();
   una:=public._mcp_consulta(org_,consulta);
   RAISE NOTICE 'Cola de % versiones · % coincidencias · %',1588+cantidad,cantidad,clock_timestamp()-inicio;
   IF jsonb_array_length(una->'eventos') IS DISTINCT FROM least(cantidad,50)
      OR (una->>'revisados')::int IS DISTINCT FROM least(cantidad,50)
      OR (una->>'siguienteOffset')::int IS DISTINCT FROM (CASE WHEN cantidad>50 THEN 50 ELSE NULL::int END)
      OR una->>'estado' IS DISTINCT FROM 'paused'
      THEN RAISE EXCEPTION 'Primera página errónea para %',cantidad; END IF;
 END LOOP;
 IF (una#>'{eventos,0}') @> '{"tcPreparado":17.1092,"tcVigente":1,"discrepanciaTc":true,"paridadPuente":null}' IS NOT TRUE
   OR (una#>'{eventos,1}') @> '{"tcPreparado":1,"tcVigente":1,"discrepanciaTc":false}' IS NOT TRUE
   OR una::text LIKE '%interno%'
   THEN RAISE EXCEPTION 'Diferencia de TC por versión o campos privados de la cola'; END IF;
 dos:=public._mcp_envios(org_,consulta||jsonb_build_object('offset',una->'siguienteOffset'));
 IF jsonb_array_length(dos->'eventos') IS DISTINCT FROM 1 OR dos->>'siguienteOffset' IS NOT NULL
   OR (SELECT array_agg(e->>'evento' ORDER BY n)
      FROM jsonb_array_elements((una->'eventos')||(dos->'eventos')) WITH ORDINALITY x(e,n))
      IS DISTINCT FROM (SELECT array_agg(q.id::text ORDER BY q.version,q.id)
        FROM public.lp_outbox q WHERE q.org=org_ AND q.payload IS NOT NULL)
   THEN RAISE EXCEPTION 'Eventos ausentes, repetidos o fuera de orden'; END IF;
 FOREACH filtro IN ARRAY ARRAY[jsonb_build_object('uuid',preparado),jsonb_build_object('uuid',relacionado),
     jsonb_build_object('uuid',upper(vigente::text))] LOOP
   IF public._mcp_envios(org_,consulta||filtro) IS DISTINCT FROM una
     THEN RAISE EXCEPTION 'UUID de la versión o del origen ignorado'; END IF;
 END LOOP;
 filtro:=jsonb_build_object('evento',dos#>>'{eventos,0,evento}','version',dos#>>'{eventos,0,version}');
 IF public._mcp_envios(org_,consulta||filtro) IS DISTINCT FROM dos
   OR public._mcp_envios(org_,consulta||jsonb_build_object('inicio',dia-1,'fin',dia-1)||filtro) IS DISTINCT FROM dos
   OR public._mcp_envios(org_,consulta||jsonb_build_object('uuid',gen_random_uuid()))->>'revisados' IS DISTINCT FROM '0'
   OR public._mcp_envios(gen_random_uuid(),consulta)->>'revisados' IS DISTINCT FROM '0'
   OR EXISTS(SELECT FROM public.lp_outbox WHERE org=org_ AND (attempts>0 OR status<>'queued'))
   THEN RAISE EXCEPTION 'Fallo de aislamiento, pausa, filtro de origen o versión'; END IF;
END $test$;
ROLLBACK;
