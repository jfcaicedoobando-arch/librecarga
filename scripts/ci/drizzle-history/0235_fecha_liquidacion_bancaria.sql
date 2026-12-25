-- Líneas anteriores pueden omitir la liquidación. Conservar la fecha de operación como fecha del auxiliar.
DO $migracion$
DECLARE
 cuerpo text:=pg_get_functiondef('public.banco_estado_pdf_0230(uuid,text,jsonb)'::regprocedure);
 anterior text:=$a$OR x-ARRAY['id','date','description','reference','page','amount']<>'{}'::jsonb)$a$;
 nuevo text:=$n$OR x-ARRAY['id','date','description','reference','page','amount','settlementDate']<>'{}'::jsonb
          OR (x ? 'settlementDate' AND (jsonb_typeof(x->'settlementDate') IS DISTINCT FROM 'string'
            OR (x->>'settlementDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            OR (x->>'settlementDate')::date::text IS DISTINCT FROM x->>'settlementDate')))$n$;
BEGIN
 IF cardinality(string_to_array(cuerpo,anterior))<>2 THEN RAISE EXCEPTION 'Definición inesperada de lectura PDF'; END IF;
 EXECUTE replace(cuerpo,anterior,nuevo);
END $migracion$;
--> statement-breakpoint
-- Leer LIQ del JSON inmutable de esta versión, nunca de una estimación ni del auxiliar.
DO $migracion$
DECLARE
 cuerpo text:=pg_get_functiondef('public._mcp_detalle_bancario(uuid,jsonb)'::regprocedure);
 anterior text:=$a$SELECT jsonb_agg(public._mcp_detalle_linea_bancaria(p.b) ORDER BY p.n) FILTER(WHERE p.n<=10),
     CASE WHEN count(*)>10 THEN (array_agg(p.id) FILTER(WHERE p.n=10))[1] END
   INTO datos,siguiente FROM pagina p;$a$;
 nuevo text:=$n$SELECT jsonb_agg(public._mcp_detalle_linea_bancaria(p.b)
     ||jsonb_build_object('fechaLiquidacion',x."settlementDate") ORDER BY p.n) FILTER(WHERE p.n<=10),
     CASE WHEN count(*)>10 THEN (array_agg(p.id) FILTER(WHERE p.n=10))[1] END
   INTO datos,siguiente FROM pagina p
   LEFT JOIN jsonb_to_recordset(v.lectura->'lines') x(id uuid,"settlementDate" date) ON x.id=p.id;$n$;
BEGIN
 IF cardinality(string_to_array(cuerpo,anterior))<>2 THEN RAISE EXCEPTION 'Definición inesperada de detalle MCP'; END IF;
 EXECUTE replace(cuerpo,anterior,nuevo);
END $migracion$;
