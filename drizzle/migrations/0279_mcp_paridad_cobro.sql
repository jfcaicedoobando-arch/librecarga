-- Sólo lectura. Usar el pago ya autorizado en cada consulta, aun sin evento
-- de salida. Conservar la paginación y los filtros de cuenta, empresa y versión.
-- Como en 0258, añadir sólo la proyección sobre la definición instalada. Exigir
-- un ancla única y rechazar una definición que ya contenga la nueva proyección.
DO $paridad$
DECLARE cuerpo text; ancla text;
BEGIN
 cuerpo:=pg_get_functiondef('public._mcp_rep_estado(public.mcp_accesos,jsonb)'::regprocedure);
 ancla:=$a$'recibido',p.monto,'moneda',p.moneda,$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR position('paridadPuente' IN cuerpo)>0
   THEN RAISE EXCEPTION '0279 · Revisar la consulta de estado del REP en _mcp_rep_estado'; END IF;
 EXECUTE replace(cuerpo,ancla,ancla||$b$
   'paridadPuente',public.lp_paridad_cobro(a.org,p.id),$b$);

 cuerpo:=pg_get_functiondef('public._mcp_documentos(uuid,jsonb)'::regprocedure);
 ancla:=$a$'importePago',p.monto::text,'monedaPago',p.moneda,$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR position('paridadPuente' IN cuerpo)>0
   THEN RAISE EXCEPTION '0279 · Revisar la búsqueda de facturas en _mcp_documentos'; END IF;
 EXECUTE replace(cuerpo,ancla,ancla||$b$
       'paridadPuente',public.lp_paridad_cobro(org_,p.id),$b$);

 cuerpo:=pg_get_functiondef('public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid)'::regprocedure);
 ancla:=$a$'repEstado',p.estado_rep,'repEmitido',p.uuid_rep IS NOT NULL$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR position('paridadPuente' IN cuerpo)>0
   THEN RAISE EXCEPTION '0279 · Revisar las aplicaciones en _mcp_linea_pagina'; END IF;
 EXECUTE replace(cuerpo,ancla,ancla||$b$,
             'paridadPuente',public.lp_paridad_cobro(e.organization_id,p.id)$b$);
END $paridad$;
--> statement-breakpoint
-- El TC de una versión preparada se compara con la fuente de ese mismo evento.
-- Separar esa diferencia de la que pueda haber entre el cobro y el REP vigente.
-- Nunca devolver payload, issue de texto libre, referencias o rutas de respaldo.
DO $envios$
DECLARE cuerpo text; ancla text;
BEGIN
 cuerpo:=pg_get_functiondef('public._mcp_envios(uuid,jsonb)'::regprocedure);
 ancla:=$a$q.payload->>'date' preparada,$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR position('tc_preparado' IN cuerpo)>0
   THEN RAISE EXCEPTION '0279 · Revisar la versión preparada en _mcp_envios'; END IF;
 cuerpo:=replace(cuerpo,ancla,ancla||$b$
     CASE WHEN jsonb_typeof(q.payload->'rate')='number' THEN q.payload->'rate' END tc_preparado,
     CASE WHEN q.kind='rep' THEN q.payload->>'paymentOn'
          WHEN q.kind='receipt' AND q.source NOT LIKE 'opening:%' THEN q.payload->>'date' END pago_preparado,
     $b$);
 ancla:=$a$'categoria',p.actual->>'category','validacionPrevista',CASE$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR position('paridadPuente' IN cuerpo)>0
   THEN RAISE EXCEPTION '0279 · Revisar la fuente vigente en _mcp_envios'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$'tcPreparado',p.tc_preparado,
      'tcVigente',CASE WHEN jsonb_typeof(p.actual->'rate')='number' THEN p.actual->'rate' END,
      'discrepanciaTc',CASE WHEN jsonb_typeof(p.actual->'rate')='number' THEN p.tc_preparado<>p.actual->'rate' END,
      'fechaPagoPreparada',p.pago_preparado,
      'fechaPago',CASE WHEN p.kind='rep' THEN p.actual->>'paymentOn'
                       WHEN p.kind='receipt' AND p.source NOT LIKE 'opening:%' THEN p.actual->>'date' END,
      'paridadPuente',CASE WHEN p.kind IN ('rep','receipt') AND position(':' IN p.source)=0
                           THEN public.lp_paridad_cobro(org_,p.source::uuid) END,
      'origenConAviso',p.actual->>'issue' IS NOT NULL,
      $b$||ancla||$b$
        WHEN p.actual->>'issue' IS NOT NULL THEN 'revisar_origen'$b$);
END $envios$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_rep_estado(public.mcp_accesos,jsonb),
 public._mcp_documentos(uuid,jsonb),public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid),
 public._mcp_envios(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
