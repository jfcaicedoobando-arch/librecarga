-- Comprobación de originales. La Edge coteja contra el archivo recuperado con el JWT, nunca
-- contra un archivo enviado en la solicitud. Las lecturas manuales siguen disponibles.
CREATE TABLE public.banco_pdf_fuentes (
 estado_id uuid PRIMARY KEY REFERENCES public.banco_estados(id),
 digest text NOT NULL, autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 lectura jsonb NOT NULL, informe jsonb NOT NULL, modelo_reportado boolean NOT NULL
);
CREATE TABLE public.banco_pdf_decisiones (
 estado_id uuid NOT NULL, version int NOT NULL, autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 evaluacion jsonb NOT NULL, confirmada boolean NOT NULL, excepcion boolean NOT NULL, motivo text,
 PRIMARY KEY(estado_id,version),
 FOREIGN KEY(estado_id,version) REFERENCES public.banco_versiones(estado_id,version),
 CHECK (NOT excepcion OR confirmada),
 CHECK ((motivo IS NOT NULL)=excepcion)
);
ALTER TABLE public.banco_pdf_fuentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banco_pdf_decisiones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.banco_pdf_fuentes, public.banco_pdf_decisiones FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
-- Verificar antes de enviar el original a IA y de nuevo al volver del proveedor.
-- El sello usa service_role sin JWT de usuario. No se sustituye auth.uid() por una identidad de servicio.
CREATE FUNCTION public.banco_pdf_para_ia(p_cuenta uuid,p_id uuid,p_actor uuid,p_empresa uuid)
RETURNS public.banco_estados LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.banco_estados; moneda_cuenta text; vinculo public.lp_connections;
BEGIN
 SELECT c.moneda::text INTO moneda_cuenta FROM public.cuentas_bancarias c
 WHERE c.id=p_cuenta AND c.organization_id=p_empresa AND c.activa AND c.deleted_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 SELECT l.* INTO vinculo FROM public.lp_connections l
 JOIN public.organizations o ON o.id=l.org AND o.activo
 JOIN public.organization_members m ON m.organization_id=l.org
 JOIN auth.users u ON u.id=m.user_id AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
 WHERE l.org=p_empresa AND m.user_id=p_actor AND m.role::text IN ('admin','admin_org','contador','tesorero')
   AND l.conciliacion_2027 AND l.state IN ('active','paused') AND NOT l.suspended AND NOT l.remote_suspended
   AND nullif(l.credential,'') IS NOT NULL AND nullif(l.company,'') IS NOT NULL FOR SHARE OF l,o,m,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 SELECT b.* INTO e FROM public.banco_estados b
 WHERE b.id=p_id AND b.cuenta_id=p_cuenta AND b.organization_id=p_empresa AND b.moneda=moneda_cuenta
   AND b.version=1 AND b.motivo_retiro IS NULL AND b.desde>=vinculo.cutoff
   AND b.destino=vinculo.company AND b.rfc=vinculo.rfc AND b.enlace=sha256(convert_to(vinculo.credential,'UTF8'))
   AND EXISTS (SELECT FROM public.banco_originales o WHERE o.cuenta_id=p_cuenta AND o.digest=b.digest
     AND encode(sha256(o.contenido),'hex')=b.digest)
 FOR UPDATE OF b;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_PDF_ORIGINAL'; END IF;
 RETURN e;
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_para_ia(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo la Edge autenticada puede depositar la primera lectura. Dos reintentos recuperan
-- el mismo resultado inicial, incluso si se perdió la respuesta antes de guardar el borrador.
CREATE FUNCTION public.banco_pdf_sellar(p_cuenta uuid,p_id uuid,p_actor uuid,p_empresa uuid,p_soporte text,
 p_lectura jsonb,p_informe jsonb,p_modelo boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.banco_estados; f public.banco_pdf_fuentes;
BEGIN
 e:=public.banco_pdf_para_ia(p_cuenta,p_id,p_actor,p_empresa);
 IF p_soporte IS DISTINCT FROM 'sha256:'||e.digest THEN RAISE EXCEPTION 'LC_PDF_ORIGINAL'; END IF;
 IF p_lectura->>'status' IS DISTINCT FROM 'review' OR octet_length(p_lectura::text)>6800000
   OR jsonb_typeof(p_lectura->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p_lectura->'lines')>5000
   OR p_modelo IS NULL OR jsonb_typeof(p_informe) IS DISTINCT FROM 'object'
   OR p_informe-ARRAY['campos','coinciden','impresas','diferencias','pendientes','ambiguos','sinTexto','sinMovimientos','conceptos']<>'{}'::jsonb
   OR (p_informe ? 'conceptos' AND (jsonb_typeof(p_informe->'conceptos') IS DISTINCT FROM 'number'
    OR (p_informe->>'conceptos')!~'^[0-9]{1,6}$' OR (p_informe->>'conceptos')::int>(p_informe->>'diferencias')::int))
   OR jsonb_typeof(p_informe->'sinMovimientos') IS DISTINCT FROM 'boolean'
   OR EXISTS (SELECT FROM unnest(ARRAY['campos','coinciden','impresas','diferencias','pendientes','ambiguos','sinTexto']) k
     WHERE jsonb_typeof(p_informe->k) IS DISTINCT FROM 'number' OR (p_informe->>k)!~'^[0-9]{1,6}$')
   OR (p_informe->>'coinciden')::int+(p_informe->>'pendientes')::int<>jsonb_array_length(p_lectura->'lines')
   OR (p_informe->>'coinciden')::int>(p_informe->>'impresas')::int
 THEN RAISE EXCEPTION 'LC_PDF_COTEJO'; END IF;
 INSERT INTO public.banco_pdf_fuentes(estado_id,digest,autor,lectura,informe,modelo_reportado)
 VALUES(e.id,e.digest,p_actor,p_lectura,p_informe,p_modelo) ON CONFLICT(estado_id) DO NOTHING;
 SELECT * INTO STRICT f FROM public.banco_pdf_fuentes WHERE estado_id=e.id;
 RETURN jsonb_build_object('lectura',f.lectura,'modelReport',CASE WHEN f.modelo_reportado THEN 'model_reported' ELSE 'model_unreported' END);
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_sellar(uuid,uuid,uuid,uuid,text,jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_pdf_sellar(uuid,uuid,uuid,uuid,text,jsonb,jsonb,boolean) TO service_role;
--> statement-breakpoint
-- La evaluación se calcula tanto al mostrar la vista previa como al confirmar. Vincula
-- documento, usuario, versión de partida, propuesta exacta y lectura inicial, no sólo los saldos.
CREATE FUNCTION public.banco_pdf_evaluar(e public.banco_estados,previa int,l jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE f public.banco_pdf_fuentes; i jsonb; veredicto text; cambio boolean; datos jsonb; inicial text;
BEGIN
 SELECT * INTO f FROM public.banco_pdf_fuentes WHERE estado_id=e.id AND digest=e.digest;
 i:=f.informe;
 IF f.estado_id IS NULL THEN
   veredicto:='sin_fuente';
 ELSE
   inicial:=encode(sha256(convert_to(f.lectura::text,'UTF8')),'hex');
   cambio:=(f.lectura-'status') IS DISTINCT FROM (l-'status');
   veredicto:=CASE
    WHEN (i->>'diferencias')::int>0 THEN 'diferencias'
    WHEN (i->>'campos')::int=0 AND (i->>'impresas')::int=0 AND NOT (i->>'sinMovimientos')::boolean THEN 'sin_texto'
    WHEN NOT f.modelo_reportado OR (i->>'pendientes')::int>0 OR (i->>'ambiguos')::int>0 OR (i->>'sinTexto')::int>0
      OR (i->>'impresas')::int<>(i->>'coinciden')::int
      OR ((i->>'impresas')::int=0 AND NOT (i->>'sinMovimientos')::boolean)
      OR ((i->>'sinMovimientos')::boolean AND (i->>'impresas')::int>0)
      OR (i->>'campos')::int<(CASE WHEN f.lectura->>'bank'='BBVA' THEN 9 ELSE 7 END) THEN 'parcial'
    WHEN cambio THEN 'correccion'
    ELSE 'coincidencia' END;
 END IF;
 datos:=jsonb_build_object('estado',e.id,'soporte','sha256:'||e.digest,'anterior',previa,
   'lectura',encode(sha256(convert_to(l::text,'UTF8')),'hex'),'inicial',inicial,'cambio',cambio,
   'resultado',veredicto,'texto',i,'modeloReportado',f.modelo_reportado);
 RETURN datos||jsonb_build_object('firma',encode(sha256(convert_to(
   jsonb_build_array(e.organization_id,e.cuenta_id,auth.uid(),datos)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_evaluar(public.banco_estados,int,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Conservar reglas financieras y bloqueos del RPC anterior, sin otra ruta de escritura.
ALTER FUNCTION public.banco_estado_pdf(uuid,text,jsonb) RENAME TO banco_estado_pdf_0230;
REVOKE ALL ON FUNCTION public.banco_estado_pdf_0230(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.banco_estado_pdf(p_cuenta uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 e public.banco_estados; r jsonb; l jsonb:=p_datos->'lectura'; a jsonb; d jsonb:=p_datos->'decision';
 verificada boolean; excepcion boolean:=false; justificacion text;
BEGIN
 IF p_accion='extraer' THEN
   -- La descarga manual conserva su permiso. El envío a IA requiere además un enlace y original vigentes.
   r:=public.banco_estado_pdf_0230(p_cuenta,'descargar',p_datos);
   PERFORM public.banco_pdf_para_ia(p_cuenta,(p_datos->>'id')::uuid,auth.uid(),public.org_scope());
   RETURN r;
 END IF;
 IF p_accion IN ('cotejar','historial') THEN
   -- detalle bloquea cuenta y estado, y comprueba empresa activa, perfil financiero y piloto.
   r:=public.banco_estado_pdf_0230(p_cuenta,'detalle',p_datos);
   SELECT * INTO STRICT e FROM public.banco_estados b WHERE b.id=(r->>'id')::uuid;
   IF p_accion='historial' THEN
     RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('version',v.version,'autor',v.autor,
       'fecha',v.creado,'evaluacion',v.evaluacion,'confirmada',v.confirmada,'excepcion',v.excepcion,
       'motivo',v.motivo) ORDER BY v.version DESC),'[]'::jsonb) FROM public.banco_pdf_decisiones v WHERE v.estado_id=e.id);
   END IF;
   IF (p_datos->>'version')::int IS DISTINCT FROM e.version OR e.motivo_retiro IS NOT NULL
     THEN RAISE EXCEPTION 'LC_PDF_VERSION'; END IF;
   IF l->>'status' IS DISTINCT FROM 'verified' OR octet_length(l::text)>6800000 THEN RAISE EXCEPTION 'LC_PDF_LECTURA'; END IF;
   RETURN public.banco_pdf_evaluar(e,e.version,l);
 END IF;
 -- Cualquier discrepancia aborta también la proyección y la nueva versión en la misma transacción.
 r:=public.banco_estado_pdf_0230(p_cuenta,p_accion,p_datos);
 IF p_accion IS DISTINCT FROM 'lectura' THEN RETURN r; END IF;
 SELECT * INTO STRICT e FROM public.banco_estados b WHERE b.id=(r->>'id')::uuid;
 IF NOT EXISTS (SELECT FROM public.banco_originales o WHERE o.cuenta_id=p_cuenta AND o.digest=e.digest
    AND encode(sha256(o.contenido),'hex')=e.digest) THEN RAISE EXCEPTION 'LC_PDF_ORIGINAL'; END IF;
 IF p_datos->>'origen'='ia' AND (e.version<>2 OR NOT EXISTS (
    SELECT FROM public.banco_pdf_fuentes f WHERE f.estado_id=e.id AND f.digest=e.digest AND f.lectura=l))
 THEN RAISE EXCEPTION 'LC_PDF_FUENTE'; END IF;
 a:=public.banco_pdf_evaluar(e,e.version-1,l);
 verificada:=l->>'status'='verified';
 IF verificada THEN
   IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR d->'confirmo' IS DISTINCT FROM 'true'::jsonb
     OR d->>'firma' IS DISTINCT FROM a->>'firma'
     OR d-ARRAY['firma','confirmo','acepto','motivo']<>'{}'::jsonb THEN RAISE EXCEPTION 'LC_PDF_COTEJO'; END IF;
   excepcion:=a->>'resultado'<>'coincidencia' OR (d->'acepto') IS NOT DISTINCT FROM 'true'::jsonb;
   IF excepcion THEN
     justificacion:=btrim(d->>'motivo');
     IF d->'acepto' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(d->'motivo') IS DISTINCT FROM 'string'
       OR length(justificacion) NOT BETWEEN 8 AND 300 OR justificacion ~ '[[:cntrl:]]'
       OR length(regexp_replace(justificacion,'[^[:alnum:]]','','g'))<5 THEN RAISE EXCEPTION 'LC_PDF_EXCEPCION'; END IF;
   ELSIF d ? 'motivo' THEN RAISE EXCEPTION 'LC_PDF_EXCEPCION'; END IF;
 ELSIF d IS NOT NULL THEN RAISE EXCEPTION 'LC_PDF_COTEJO';
 END IF;
 INSERT INTO public.banco_pdf_decisiones(estado_id,version,autor,evaluacion,confirmada,excepcion,motivo)
 VALUES(e.id,e.version,auth.uid(),a,verificada,excepcion,justificacion);
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb) TO authenticated;
