-- Original y versiones inmutables. La cola de documentos no toca el auxiliar ni lp_outbox.
ALTER TABLE public.banco_originales DROP CONSTRAINT banco_originales_contenido_check,
 ADD CONSTRAINT banco_originales_contenido_check CHECK (octet_length(contenido) BETWEEN 1 AND 10485760);
CREATE TABLE public.banco_estados (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 cuenta_id uuid NOT NULL, digest text NOT NULL, moneda text NOT NULL CHECK (moneda IN ('MXN','USD')),
 desde date NOT NULL, hasta date NOT NULL, CHECK (hasta-desde BETWEEN 0 AND 92),
 destino text NOT NULL, rfc text NOT NULL, enlace bytea NOT NULL,
 version int NOT NULL DEFAULT 1, entregada int NOT NULL DEFAULT 0 CHECK (entregada BETWEEN 0 AND version),
 reserva uuid, disponible timestamptz NOT NULL DEFAULT now(), motivo text,
 motivo_retiro text CHECK (length(btrim(motivo_retiro)) BETWEEN 8 AND 300),
 FOREIGN KEY (cuenta_id,digest) REFERENCES public.banco_originales(cuenta_id,digest)
);
CREATE INDEX banco_estados_cuenta ON public.banco_estados(cuenta_id,desde,hasta);
CREATE UNIQUE INDEX banco_estados_original_vigente ON public.banco_estados(organization_id,digest) WHERE motivo_retiro IS NULL;
CREATE INDEX banco_estados_cola ON public.banco_estados(disponible) WHERE entregada<version;
CREATE TABLE public.banco_versiones (
 estado_id uuid NOT NULL REFERENCES public.banco_estados(id), version int NOT NULL,
 origen text NOT NULL CHECK (origen IN ('original','ia','manual')),
 estado text NOT NULL CHECK (estado IN ('received','review','verified','withdrawn')), lectura jsonb,
 autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now(), acuse timestamptz,
 PRIMARY KEY(estado_id,version)
);
ALTER TABLE public.banco_estados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banco_versiones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.banco_estados,public.banco_versiones FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Comprobar ambos sentidos por separado incluso cuando los faltantes se compensan.
CREATE FUNCTION public.banco_pdf_validar(e public.banco_estados,c public.cuentas_bancarias,l jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE paginas int; abonos numeric; cargos numeric; positivos int; negativos int; total int; unicos int; validas boolean;
BEGIN
 paginas:=(l->>'pages')::int;
 IF l->>'bank' IS DISTINCT FROM (CASE WHEN c.banco ~* '\mBBVA\M' THEN 'BBVA'
    WHEN c.banco ~* '\mBASE\M' THEN 'BASE' ELSE '' END)
    OR coalesce(l->>'bank','') NOT IN ('BBVA','BASE')
    OR coalesce(l->>'accountLast4','') !~ '^[0-9]{4}$'
    OR l->>'accountLast4' IS DISTINCT FROM right(regexp_replace(c.numero_cuenta,'[^0-9]','','g'),4)
    OR l->>'currency' IS DISTINCT FROM e.moneda OR l->>'from' IS DISTINCT FROM e.desde::text
    OR l->>'to' IS DISTINCT FROM e.hasta::text OR coalesce(paginas,0) NOT BETWEEN 1 AND 500
    OR EXISTS (SELECT FROM public.banco_versiones ai WHERE ai.estado_id=e.id AND ai.origen='ia'
       AND ai.lectura->>'pages' IS NOT NULL AND (ai.lectura->>'pages')::int<>paginas)
    OR jsonb_array_length(l->'readPages') IS DISTINCT FROM paginas
    OR NOT (l->'readPages' @> to_jsonb(ARRAY(SELECT generate_series(1,paginas))))
    OR EXISTS (SELECT FROM unnest(ARRAY['opening','closing','credits','debits','creditCount','debitCount','pages']) k
      WHERE jsonb_typeof(l->k) IS DISTINCT FROM 'number' OR abs((l->>k)::numeric)>=1e12
       OR (l->>k)::numeric<>round((l->>k)::numeric,2))
 THEN RAISE EXCEPTION 'LC_PDF_LECTURA'; END IF;
 SELECT count(*),count(DISTINCT x.id),count(*) FILTER(WHERE x.amount>0),count(*) FILTER(WHERE x.amount<0),
   coalesce(sum(x.amount) FILTER(WHERE x.amount>0),0),coalesce(-sum(x.amount) FILTER(WHERE x.amount<0),0),
   bool_and(coalesce(x.date BETWEEN e.desde AND e.hasta AND x.amount=round(x.amount,2)
    AND abs(x.amount)<1e12 AND x.amount<>0 AND x.page BETWEEN 1 AND paginas
    AND length(trim(x.description)) BETWEEN 1 AND 1000 AND length(x.reference)<=250,false))
 INTO total,unicos,positivos,negativos,abonos,cargos,validas
 FROM jsonb_to_recordset(l->'lines') AS x(id uuid,date date,amount numeric,page int,description text,reference text);
 IF validas IS FALSE OR total<>unicos OR abonos IS DISTINCT FROM (l->>'credits')::numeric
   OR cargos IS DISTINCT FROM (l->>'debits')::numeric OR positivos IS DISTINCT FROM (l->>'creditCount')::numeric
   OR negativos IS DISTINCT FROM (l->>'debitCount')::numeric
   OR (l->>'opening')::numeric+abonos-cargos IS DISTINCT FROM (l->>'closing')::numeric
 THEN RAISE EXCEPTION 'LC_PDF_LECTURA'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_validar(public.banco_estados,public.cuentas_bancarias,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.banco_pdf_proyectar(e public.banco_estados,l jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT FROM public.banco_estados b JOIN public.banco_versiones v ON v.estado_id=b.id AND v.version=b.version
    WHERE b.cuenta_id=e.cuenta_id AND b.id<>e.id AND b.desde<=e.hasta AND b.hasta>=e.desde AND v.estado='verified')
 OR EXISTS (SELECT FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id
    AND b.origen<>e.digest AND b.fecha BETWEEN e.desde AND e.hasta)
 THEN RAISE EXCEPTION 'LC_PDF_DUPLICADO'; END IF;
 -- La evidencia conciliada o clasificada no se puede reemplazar silenciosamente.
 IF EXISTS (SELECT FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest AND (
    EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=b.id)
    OR EXISTS(SELECT FROM public.banco_revision r WHERE r.evidencia_id=b.id)))
 THEN RAISE EXCEPTION 'LC_PDF_APLICADO'; END IF;
 DELETE FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest;
 WITH datos AS (
   SELECT x.*,o.i,encode(sha256(convert_to(jsonb_build_array(x.date,trim(x.description),trim(x.reference),
     round(x.amount,2))::text,'UTF8')),'hex') AS firma
   FROM jsonb_array_elements(l->'lines') WITH ORDINALITY o(v,i)
   CROSS JOIN LATERAL jsonb_to_record(o.v) x(id uuid,date date,description text,reference text,amount numeric)
 )
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,archivo,huella,ocurrencia,autor,origen)
 SELECT d.id,e.organization_id,e.cuenta_id,e.moneda,d.date,d.reference,d.description,d.amount,'estado-'||e.desde||'.pdf',d.firma,
   row_number() OVER(PARTITION BY d.firma ORDER BY d.i),auth.uid(),e.digest FROM datos d;
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_proyectar(public.banco_estados,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.banco_estado_pdf(p_cuenta uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); c public.cuentas_bancarias;
 e public.banco_estados; vinculo public.lp_connections; inicio date; fin date;
 doc bytea; firma text; l jsonb; estado_previo text; origen_previo text; motivo_actual text;
BEGIN
 IF actor IS NULL OR empresa IS NULL OR NOT public.conciliacion_habilitada(empresa) OR NOT EXISTS (
   SELECT FROM public.organization_members om WHERE om.organization_id=empresa AND om.user_id=actor
    AND om.role::text IN ('admin','admin_org','contador','tesorero')
 ) THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.id=p_cuenta AND b.organization_id=empresa
  AND b.deleted_at IS NULL AND b.activa FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 SELECT * INTO STRICT vinculo FROM public.lp_connections b WHERE b.org=empresa FOR SHARE;
 IF p_accion IN ('recibir','listar') THEN
   inicio:=(p_datos->>'desde')::date; fin:=(p_datos->>'hasta')::date;
   IF inicio IS NULL OR fin IS NULL OR fin-inicio NOT BETWEEN 0 AND 92 THEN RAISE EXCEPTION 'LC_PDF_PERIODO'; END IF;
 END IF;
 IF p_accion='recibir' THEN
   IF vinculo.company IS NULL OR vinculo.credential IS NULL OR vinculo.state NOT IN ('active','paused')
     THEN RAISE EXCEPTION 'LC_PDF_VINCULO'; END IF;
   IF inicio<vinculo.cutoff THEN RAISE EXCEPTION 'LC_PDF_PERIODO'; END IF;
   IF coalesce(length(p_datos->>'base64'),0) NOT BETWEEN 24 AND 13981016 THEN RAISE EXCEPTION 'LC_PDF_ARCHIVO'; END IF;
   doc:=decode(p_datos->>'base64','base64');
   IF octet_length(doc)>10485760 OR substring(doc FROM 1 FOR 5)<>convert_to('%PDF-','UTF8')
    OR position(convert_to('%%EOF','UTF8') in substring(doc FROM greatest(1,octet_length(doc)-1023)))=0
    THEN RAISE EXCEPTION 'LC_PDF_ARCHIVO'; END IF;
   firma:=encode(sha256(doc),'hex');
   PERFORM pg_advisory_xact_lock(hashtextextended(empresa::text||firma,0));
   SELECT * INTO e FROM public.banco_estados b WHERE b.organization_id=empresa AND b.digest=firma
    AND b.motivo_retiro IS NULL FOR UPDATE;
   IF FOUND THEN
     IF e.cuenta_id<>p_cuenta OR e.desde<>inicio OR e.hasta<>fin THEN RAISE EXCEPTION 'LC_PDF_CUENTA'; END IF;
   ELSE
     IF inicio<=public.cierre_periodo_fecha(empresa) THEN RAISE EXCEPTION 'LC_PDF_CERRADO'; END IF;
     IF EXISTS(SELECT FROM public.banco_estados b WHERE b.cuenta_id=p_cuenta AND b.motivo_retiro IS NULL AND b.desde<=fin AND b.hasta>=inicio)
     OR EXISTS(SELECT FROM public.banco_evidencias b WHERE b.cuenta_id=p_cuenta AND b.fecha BETWEEN inicio AND fin)
      THEN RAISE EXCEPTION 'LC_PDF_DUPLICADO'; END IF;
     INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
      VALUES(p_cuenta,firma,doc,'estado-'||inicio||'.pdf',actor) ON CONFLICT(cuenta_id,digest) DO NOTHING;
     INSERT INTO public.banco_estados(organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace)
      VALUES(empresa,p_cuenta,firma,c.moneda,inicio,fin,vinculo.company,vinculo.rfc,sha256(convert_to(vinculo.credential,'UTF8')))
      RETURNING * INTO e;
     INSERT INTO public.banco_versiones(estado_id,version,origen,estado,autor) VALUES(e.id,1,'original','received',actor);
   END IF;
 ELSIF p_accion IN ('descargar','detalle','lectura','retirar') THEN
   SELECT * INTO e FROM public.banco_estados b WHERE b.id=(p_datos->>'id')::uuid
     AND b.cuenta_id=p_cuenta AND b.organization_id=empresa FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
   IF p_accion='descargar' THEN
     RETURN (SELECT jsonb_build_object('base64',replace(encode(o.contenido,'base64'),chr(10),''),
         'support','sha256:'||e.digest) FROM public.banco_originales o WHERE o.cuenta_id=p_cuenta AND o.digest=e.digest);
   ELSIF p_accion IN ('lectura','retirar') THEN
     IF e.desde<=public.cierre_periodo_fecha(empresa) THEN RAISE EXCEPTION 'LC_PDF_CERRADO'; END IF;
     IF e.moneda<>c.moneda::text OR vinculo.company IS DISTINCT FROM e.destino
       OR vinculo.rfc IS DISTINCT FROM e.rfc OR vinculo.state NOT IN ('active','paused')
       OR sha256(convert_to(vinculo.credential,'UTF8')) IS DISTINCT FROM e.enlace THEN RAISE EXCEPTION 'LC_PDF_VINCULO'; END IF;
     SELECT v.estado,v.origen INTO STRICT estado_previo,origen_previo FROM public.banco_versiones v
       WHERE v.estado_id=e.id AND v.version=e.version;
     IF p_accion='retirar' THEN
       IF jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
         OR length(btrim(p_datos->>'motivo')) NOT BETWEEN 8 AND 300
         OR p_datos->>'motivo' ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'LC_PDF_MOTIVO'; END IF;
       IF estado_previo='withdrawn' AND e.motivo_retiro=btrim(p_datos->>'motivo')
         AND e.version=(p_datos->>'version')::int+1 THEN
         -- Un reintento tras perder la respuesta recupera la misma decisión.
         NULL;
       ELSIF estado_previo NOT IN ('received','review') OR (p_datos->>'version')::int IS DISTINCT FROM e.version
         OR EXISTS(SELECT FROM public.banco_versiones x WHERE x.estado_id=e.id AND x.estado='verified')
         THEN RAISE EXCEPTION 'LC_PDF_VERSION';
       ELSE
         -- La retirada sustituye sólo el envío pendiente. No borra originales ni acuses.
         UPDATE public.banco_estados b SET version=b.version+1,motivo_retiro=btrim(p_datos->>'motivo'),
           reserva=NULL,disponible=clock_timestamp(),motivo=NULL WHERE b.id=e.id RETURNING * INTO e;
         INSERT INTO public.banco_versiones(estado_id,version,origen,estado,autor)
           VALUES(e.id,e.version,'manual','withdrawn',actor);
       END IF;
     END IF;
   END IF;
   IF p_accion='lectura' THEN
     l:=p_datos->'lectura';
     IF estado_previo='withdrawn' OR (p_datos->>'version')::int IS DISTINCT FROM e.version OR
       (p_datos->>'origen'='ia' AND (origen_previo='manual' OR l->>'status'<>'review'))
       OR (estado_previo='verified' AND l->>'status'<>'verified')
       THEN RAISE EXCEPTION 'LC_PDF_VERSION'; END IF;
     IF coalesce(p_datos->>'origen','') NOT IN ('manual','ia') OR coalesce(l->>'status','') NOT IN ('review','verified')
       OR jsonb_typeof(l->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(l->'lines')>5000
       OR octet_length(l::text)>6800000 OR EXISTS (
         SELECT FROM jsonb_array_elements(l->'lines') x WHERE jsonb_typeof(x->'id') IS DISTINCT FROM 'string'
          OR jsonb_typeof(x->'date') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'description') IS DISTINCT FROM 'string'
          OR jsonb_typeof(x->'reference') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'page') IS DISTINCT FROM 'number'
          OR jsonb_typeof(x->'amount') IS DISTINCT FROM 'number'
          OR x-ARRAY['id','date','description','reference','page','amount']<>'{}'::jsonb)
       THEN RAISE EXCEPTION 'LC_PDF_LECTURA'; END IF;
     -- Un borrador incompleto debe seguir siendo legible en la bandeja de la cuenta.
     IF NOT l ?& ARRAY['bank','accountLast4','from','to','currency','pages','readPages','opening','closing',
      'credits','debits','creditCount','debitCount'] OR jsonb_typeof(l->'readPages') IS DISTINCT FROM 'array'
      OR jsonb_array_length(l->'readPages')>500 OR l->>'bank' NOT IN ('BBVA','BASE')
      OR l->>'currency' NOT IN ('MXN','USD') OR l->>'accountLast4' !~ '^[0-9]{4}$'
      OR jsonb_typeof(l->'accountLast4') NOT IN ('null','string')
      OR EXISTS (SELECT FROM unnest(ARRAY['from','to']) k WHERE l->>k IS NOT NULL AND
       ((l->>k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (l->>k)::date::text<>l->>k))
      OR EXISTS (SELECT FROM unnest(ARRAY['opening','closing','credits','debits','creditCount','debitCount','pages']) k
       WHERE l->>k IS NOT NULL AND (jsonb_typeof(l->k)<>'number' OR abs((l->>k)::numeric)>=1e12
        OR (l->>k)::numeric<>round((l->>k)::numeric,2)
        OR (k IN ('credits','debits') AND (l->>k)::numeric<0)
        OR (k IN ('creditCount','debitCount') AND (l->>k)::int NOT BETWEEN 0 AND 5000)
        OR (k='pages' AND (l->>k)::int NOT BETWEEN 1 AND 500)))
      OR EXISTS (SELECT FROM jsonb_array_elements(l->'readPages') p WHERE jsonb_typeof(p)<>'number'
       OR p::text::int NOT BETWEEN 1 AND 500)
      OR EXISTS (SELECT FROM jsonb_array_elements(l->'lines') x WHERE x->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       OR (x->>'date'<>'' AND ((x->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR nullif(x->>'date','')::date::text<>x->>'date'))
       OR (x->>'page')::int NOT BETWEEN 1 AND 500 OR length(x->>'description')>1000 OR length(x->>'reference')>250
       OR abs((x->>'amount')::numeric)>=1e12 OR (x->>'amount')::numeric<>round((x->>'amount')::numeric,2))
      THEN RAISE EXCEPTION 'LC_PDF_LECTURA'; END IF;
     IF l->>'status'='verified' THEN
       PERFORM public.banco_pdf_validar(e,c,l);
       PERFORM public.banco_pdf_proyectar(e,l);
     END IF;
     UPDATE public.banco_estados b SET version=b.version+1 WHERE b.id=e.id RETURNING * INTO e;
     INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor)
       VALUES(e.id,e.version,p_datos->>'origen',l->>'status',l,actor);
   END IF;
 ELSIF p_accion IS DISTINCT FROM 'listar' THEN RAISE EXCEPTION 'LC_BANCO_PERMISO';
 END IF;
 IF vinculo.suspended OR vinculo.remote_suspended OR vinculo.state NOT IN ('active','paused')
 THEN motivo_actual:='LC_SUSPENDED'; END IF;
 RETURN (SELECT CASE WHEN p_accion='listar' THEN coalesce(jsonb_agg(y.item ORDER BY y.desde),'[]'::jsonb)
   ELSE jsonb_agg(y.item)->0 END FROM (
   SELECT b.desde,jsonb_build_object('id',b.id,'version',b.version,'status',v.estado,'from',b.desde,'to',b.hasta,
    'currency',b.moneda,'support','sha256:'||b.digest,'lectura',v.lectura,'deliveredVersion',b.entregada,
    'withdrawalReason',b.motivo_retiro,
    'pagesDetected',(SELECT (ai.lectura->>'pages')::int FROM public.banco_versiones ai
      WHERE ai.estado_id=b.id AND ai.origen='ia' AND ai.lectura->>'pages' IS NOT NULL
      ORDER BY ai.version DESC LIMIT 1),
    'reason',CASE WHEN b.entregada<b.version THEN coalesce(motivo_actual,CASE WHEN b.destino IS DISTINCT FROM vinculo.company
      OR b.enlace IS DISTINCT FROM sha256(convert_to(vinculo.credential,'UTF8')) THEN 'LC_SUSPENDED' END,b.motivo) END) item
   FROM public.banco_estados b JOIN public.banco_versiones v ON v.estado_id=b.id AND v.version=b.version
   WHERE b.organization_id=empresa AND b.cuenta_id=p_cuenta AND
    ((p_accion='listar' AND b.desde<=fin AND b.hasta>=inicio) OR b.id=e.id)
 ) y);
END $$;
REVOKE ALL ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb) TO authenticated;
--> statement-breakpoint
-- Un intento por estado. La misma versión vuelve a estar disponible si se pierde el acuse.
CREATE FUNCTION public.lp_bank_next(p_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.banco_estados; v public.banco_versiones; paquete jsonb; archivo text;
BEGIN
 SELECT b.* INTO e FROM public.banco_estados b JOIN public.lp_connections c ON c.org=b.organization_id
 JOIN public.cuentas_bancarias a ON a.id=b.cuenta_id AND a.organization_id=c.org AND a.deleted_at IS NULL
  AND a.activa AND a.moneda::text=b.moneda
 WHERE b.entregada<b.version AND (p_id IS NULL OR b.id=p_id)
  AND (b.disponible<=clock_timestamp() OR (b.reserva IS NULL AND p_id IS NOT NULL))
  AND c.conciliacion_2027 AND c.state IN ('active','paused') AND NOT c.suspended AND NOT c.remote_suspended
  AND c.company=b.destino AND c.rfc=b.rfc AND c.cutoff<=b.desde AND b.enlace=sha256(convert_to(c.credential,'UTF8'))
 ORDER BY b.disponible,b.id LIMIT 1 FOR UPDATE OF b SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.banco_estados b SET reserva=gen_random_uuid(),disponible=clock_timestamp()+interval '90 seconds'
 WHERE b.id=e.id RETURNING * INTO e;
 -- Nunca volver a transmitir un original retirado que carecía de acuse.
 SELECT * INTO STRICT v FROM public.banco_versiones x WHERE x.estado_id=e.id AND
   x.version=CASE WHEN e.motivo_retiro IS NULL THEN e.entregada+1 ELSE e.version END;
 paquete:=jsonb_build_object('id',e.id,'org',e.organization_id,'bankId',e.cuenta_id,'currency',e.moneda,
   'from',e.desde,'to',e.hasta,'support','sha256:'||e.digest,'status',v.estado,'version',v.version);
 IF v.version=1 THEN
   SELECT replace(encode(o.contenido,'base64'),chr(10),'') INTO STRICT archivo FROM public.banco_originales o
    WHERE o.cuenta_id=e.cuenta_id AND o.digest=e.digest;
 ELSIF v.estado='verified' THEN
   paquete:=paquete||jsonb_build_object('opening',v.lectura->'opening','closing',v.lectura->'closing','lines',v.lectura->'lines');
 ELSE
   -- Las lecturas en revisión pueden contener fechas o importes incompletos.
   paquete:=paquete||jsonb_build_object('lines','[]'::jsonb);
 END IF;
 RETURN jsonb_build_object('statement',paquete,'file',archivo,'lease',e.reserva,'company',e.destino,'rfc',e.rfc,
    'binding',encode(e.enlace,'hex'));
END $$;
CREATE FUNCTION public.lp_bank_ack(p_id uuid,p_lease uuid,p_version int,p_received timestamptz,p_error text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_lease IS NULL OR (p_received IS NULL)=(p_error IS NULL) OR p_error !~ '^LC_[A-Z_]{1,48}$'
    OR NOT isfinite(p_received) THEN RETURN false; END IF;
 UPDATE public.banco_estados b SET reserva=NULL,motivo=p_error,entregada=CASE WHEN p_received IS NULL
   THEN b.entregada ELSE p_version END,disponible=clock_timestamp()+CASE WHEN p_received IS NULL
   THEN interval '5 minutes' ELSE interval '0 seconds' END
 WHERE b.id=p_id AND b.reserva=p_lease AND b.version>=p_version AND
  CASE WHEN b.motivo_retiro IS NULL THEN b.entregada+1 ELSE b.version END=p_version;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_received IS NOT NULL THEN
   UPDATE public.banco_versiones v SET acuse=p_received WHERE v.estado_id=p_id AND v.version=p_version;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.lp_bank_next(uuid),public.lp_bank_ack(uuid,uuid,int,timestamptz,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.lp_bank_next(uuid),public.lp_bank_ack(uuid,uuid,int,timestamptz,text) TO service_role;
--> statement-breakpoint
-- Tampoco importar un CSV superpuesto después de haber guardado un PDF.
CREATE FUNCTION public.banco_pdf_solape()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM public.banco_estados b WHERE b.cuenta_id=NEW.cuenta_id AND b.motivo_retiro IS NULL AND b.digest<>NEW.origen
   AND NEW.fecha BETWEEN b.desde AND b.hasta) THEN RAISE EXCEPTION 'LC_PDF_DUPLICADO'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_solape() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER banco_pdf_solape BEFORE INSERT ON public.banco_evidencias FOR EACH ROW EXECUTE FUNCTION public.banco_pdf_solape();
