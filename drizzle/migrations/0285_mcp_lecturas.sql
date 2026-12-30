-- Autorizaciones explícitas para lecturas. No se alteran perfiles anteriores ni solicitudes.
CREATE SCHEMA mcp_privado;
REVOKE ALL ON SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE mcp_privado.permisos (
  acceso uuid PRIMARY KEY REFERENCES public.mcp_accesos(id) ON DELETE CASCADE,
  nombres text[] NOT NULL DEFAULT '{}',
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  autorizado_por uuid NOT NULL,
  autorizado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE mcp_privado.permisos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mcp_privado.permisos FROM PUBLIC, anon, authenticated, service_role;

-- El catálogo sólo incluye dominios con lector instalado. Una cuenta limitada nunca
-- hereda las consultas bancarias de una conexión financiera completa.
CREATE FUNCTION mcp_privado.catalogo() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY['lc_cuentas']::text[]
$$;

CREATE FUNCTION mcp_privado.perfil(org_id uuid, actor uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p jsonb; roles jsonb;
BEGIN
 SELECT jsonb_build_object('miembro',m.id,'rol',m.role,'modular',true) INTO p
 FROM public.organization_members m JOIN public.organizations o ON o.id=m.organization_id
 JOIN auth.users u ON u.id=m.user_id
 WHERE m.organization_id=org_id AND o.activo AND m.user_id=actor
 AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
 AND m.role::text IN ('admin','admin_org','contador','tesorero','operador','coordinador_logistico',
     'customer_service','vendedor','ejecutivo_pricing','gerente_visor','gerente_operaciones','gerente_comercial')
 FOR SHARE OF m,o,u;
 IF p IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p->>'rol' IN ('admin','admin_org','contador','tesorero') THEN
   RETURN public._mcp_perfil(org_id,actor)||jsonb_build_object('modular',true);
 END IF;
 SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) INTO roles FROM (
    SELECT id,role FROM public.user_roles WHERE user_id=actor FOR SHARE
 ) r;
 IF roles IS NULL OR NOT roles @> jsonb_build_array(jsonb_build_object('role',p->>'rol')) THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 RETURN p||jsonb_build_object('roles',roles);
END $$;

CREATE FUNCTION mcp_privado.actual(a public.mcp_accesos) RETURNS jsonb
LANGUAGE sql SET search_path='' AS $$
 SELECT CASE WHEN a.perfil->'modular'='true' THEN mcp_privado.perfil(a.org,a.persona)
 ELSE public._mcp_perfil(a.org,a.persona) END
$$;

-- La conexión queda acotada a la membresía que la creó. En el caso de administradores
-- de varias empresas se comprueba la selección activa de nuevo en cada petición.
CREATE FUNCTION mcp_privado.activa(a public.mcp_accesos) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN public.has_role(a.persona,'super_admin'::public.app_role)
   THEN EXISTS(SELECT 1 FROM public.super_admin_org_activa s
     WHERE s.user_id=a.persona AND s.organization_id=a.org)
   ELSE a.org=(SELECT m.organization_id FROM public.organization_members m
     LEFT JOIN public.organizations o ON o.id=m.organization_id WHERE m.user_id=a.persona
     ORDER BY CASE WHEN EXISTS(SELECT FROM public.embarques e WHERE e.organization_id=m.organization_id)
       OR EXISTS(SELECT FROM public.cotizaciones c WHERE c.organization_id=m.organization_id) THEN 0 ELSE 1 END,
       CASE WHEN coalesce(o.nombre,'') ILIKE '%demo%' THEN 1 ELSE 0 END,m.created_at,m.organization_id LIMIT 1) END
$$;

CREATE FUNCTION mcp_privado.puede(a public.mcp_accesos, nombre text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT nombre=ANY(mcp_privado.catalogo()) AND CASE
   WHEN nombre='lc_cuentas' THEN a.perfil->'modular'='true' AND a.perfil->>'rol' IN ('admin','admin_org','contador','tesorero')
   WHEN nombre IN ('lc_excepciones_mes','lc_mis_solicitudes','lc_cartera','lc_simular_remesa') THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador','tesorero')
   WHEN nombre IN ('lc_cotejo_contable','lc_pendientes_facturacion') THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador')
   WHEN nombre='lc_alertas_embarques' THEN
     a.perfil->>'rol' IN ('admin','admin_org','operador','coordinador_logistico','customer_service','gerente_visor','gerente_operaciones')
   WHEN nombre='lc_margen_embarque' THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador','gerente_visor','gerente_operaciones','gerente_comercial')
   WHEN nombre='lc_seguimiento_comercial' THEN
     a.perfil->>'rol' IN ('admin','admin_org','vendedor','ejecutivo_pricing','gerente_comercial')
   ELSE false END
$$;

CREATE FUNCTION mcp_privado.contexto(a public.mcp_accesos) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p mcp_privado.permisos; visibles text[]:='{}';
BEGIN
 SELECT * INTO p FROM mcp_privado.permisos WHERE acceso=a.id FOR SHARE;
 IF FOUND AND mcp_privado.activa(a) THEN
   visibles:=ARRAY(SELECT n FROM unnest(p.nombres) n WHERE mcp_privado.puede(a,n) ORDER BY n);
 END IF;
 RETURN jsonb_build_object('modular',coalesce((a.perfil->>'modular')::boolean,false),
   'lecturas',visibles,'revisionLecturas',p.revision);
END $$;

-- La lista de administración se calcula con el perfil vigente de cada titular.
-- No devuelve su identidad, secreto, huella, datos fiscales ni el detalle de sus solicitudes.
CREATE FUNCTION mcp_privado.opciones(a public.mcp_accesos) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE disponibles text[];
BEGIN
 IF a.perfil IS DISTINCT FROM mcp_privado.actual(a) OR mcp_privado.activa(a) IS NOT TRUE THEN RETURN NULL; END IF;
 disponibles:=ARRAY(SELECT n FROM unnest(mcp_privado.catalogo()) n WHERE mcp_privado.puede(a,n) ORDER BY n);
 IF cardinality(disponibles)=0 THEN RETURN NULL; END IF;
 RETURN mcp_privado.contexto(a)||jsonb_build_object('id',a.id,'nombre',a.nombre,'rol',a.perfil->>'rol',
    'modo',a.modo,'vence',a.vence,'disponibles',disponibles);
EXCEPTION WHEN insufficient_privilege THEN RETURN NULL;
END $$;

CREATE FUNCTION mcp_privado.configurar(org_id uuid, actor uuid, accion text, datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a public.mcp_accesos; perfil jsonb; emitido timestamptz; secreto text; nombres text[];
BEGIN
 IF accion='crear_lector' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('mcp-acceso:'||actor,0));
   perfil:=mcp_privado.perfil(org_id,actor);
   IF datos IS DISTINCT FROM '{}'::jsonb THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   IF (SELECT count(*) FROM public.mcp_accesos WHERE org=org_id AND persona=actor
       AND revocado IS NULL AND vence>clock_timestamp())>=5 THEN RAISE EXCEPTION 'MCP_MAXIMO'; END IF;
   emitido:=clock_timestamp();
   secreto:='lc_mcp_'||encode(extensions.gen_random_bytes(32),'hex');
   INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,creado,vence,nombre)
   VALUES(org_id,actor,perfil,encode(sha256(convert_to(secreto,'UTF8')),'hex'),false,
      emitido,emitido+interval '168 hours','Lector por módulos') RETURNING * INTO a;
   RETURN jsonb_build_object('token',secreto,'id',a.id,'vence',a.vence);
 END IF;
 IF accion='mis_lecturas' THEN
   RETURN jsonb_build_object('accesos',coalesce((SELECT jsonb_agg(jsonb_build_object(
     'id',k.id,'nombre',k.nombre,'vence',k.vence,'modo',k.modo)||mcp_privado.contexto(k) ORDER BY k.creado,k.id)
     FROM public.mcp_accesos k WHERE k.org=org_id AND k.persona=actor AND k.revocado IS NULL
     AND k.vence>clock_timestamp() AND k.perfil=mcp_privado.actual(k)),'[]'));
 END IF;
 perfil:=public._mcp_perfil(org_id,actor);
 IF accion NOT IN ('configurar_lecturas','lectores_autorizables') OR perfil->>'rol' NOT IN ('admin','admin_org') THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF accion='lectores_autorizables' THEN
   RETURN jsonb_build_object('accesos',coalesce((SELECT jsonb_agg(opcion ORDER BY opcion->>'nombre',opcion->>'id')
    FROM (SELECT mcp_privado.opciones(k) opcion FROM public.mcp_accesos k WHERE k.org=org_id
      AND k.revocado IS NULL AND k.vence>clock_timestamp()) t WHERE opcion IS NOT NULL),'[]'::jsonb));
 END IF;
 SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=(datos->>'id')::uuid AND k.org=org_id
   AND k.revocado IS NULL AND k.vence>clock_timestamp() FOR NO KEY UPDATE;
 IF NOT FOUND OR a.perfil IS DISTINCT FROM mcp_privado.actual(a)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF NOT (datos ? 'revision') OR datos->>'revision' IS DISTINCT FROM (mcp_privado.contexto(a)->>'revisionLecturas')
 THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 IF jsonb_typeof(datos->'lecturas') IS DISTINCT FROM 'array' OR datos-'id'-'lecturas'-'revision'<>'{}'
    OR octet_length(datos::text)>2048 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 nombres:=ARRAY(SELECT DISTINCT n FROM jsonb_array_elements_text(datos->'lecturas') n ORDER BY n);
 IF (cardinality(nombres)>0 AND mcp_privado.activa(a) IS NOT TRUE) OR cardinality(nombres)<>jsonb_array_length(datos->'lecturas') OR
    EXISTS(SELECT FROM unnest(nombres) n WHERE mcp_privado.puede(a,n) IS NOT TRUE)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 INSERT INTO mcp_privado.permisos(acceso,nombres,autorizado_por) VALUES(a.id,nombres,actor)
 ON CONFLICT(acceso) DO UPDATE SET nombres=excluded.nombres, autorizado_por=actor,
    autorizado_en=clock_timestamp(),revision=gen_random_uuid();
 RETURN mcp_privado.contexto(a);
END $$;

-- Reconoce el lector bancario enmascarado que ya existe. Las altas limitadas
-- no pueden llamar 'consultar' con otra forma de datos ni entrar en los flujos de escritura.
CREATE FUNCTION mcp_privado.dominio(a public.mcp_accesos,n text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF n='lc_cuentas' AND p='{}'::jsonb THEN RETURN public._mcp_consulta(a.org,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;

CREATE FUNCTION mcp_privado.leer(a public.mcp_accesos,datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE n text:=datos->>'nombre'; p jsonb:=datos->'filtros'; ctx jsonb;
BEGIN
 ctx:=mcp_privado.contexto(a);
 IF n IS NULL OR (ctx->'lecturas' ? n) IS NOT TRUE OR ctx->>'revisionLecturas' IS NULL
    OR datos->>'revision' IS DISTINCT FROM ctx->>'revisionLecturas' THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR datos-'nombre'-'revision'-'filtros'<>'{}' THEN
   RAISE EXCEPTION 'MCP_DATOS';
 END IF;
 RETURN mcp_privado.dominio(a,n,p);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;

-- Ampliar la definición vigente en puntos comprobados. Conservar ACL, cuotas,
-- guardas fiscales y las decisiones del ERP sin copiar versiones antiguas.
DO $migracion$
DECLARE def text; previo text;
BEGIN
 def:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 -- Mostrar vigentes también las conexiones limitadas. Las reglas de renovación
 -- siguen exigiendo la igualdad exacta para no convertirlas en claves financieras.
 previo:='SELECT k.id,k.nombre,k.preparar,k.creado,k.vence,k.revocado,k.ultimo_uso,k.renovacion_de,';
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_LISTA_DRIFT'; END IF;
 def:=replace(def,previo,previo||$lista$ coalesce(k.perfil->'modular'='true',false) AS modular,$lista$);
 previo:='CASE WHEN k.revocado IS NOT NULL OR k.perfil<>perfil';
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_ESTADO_DRIFT'; END IF;
 def:=replace(def,previo,$lista$CASE WHEN k.revocado IS NOT NULL OR (k.perfil-'modular')<>perfil$lista$);
 previo:='k.revocado IS NULL AND k.perfil=perfil) DESC,k.creado DESC,k.id';
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_ORDEN_DRIFT'; END IF;
 def:=replace(def,previo,$lista$k.revocado IS NULL AND (k.perfil-'modular')=perfil) DESC,k.creado DESC,k.id$lista$);
 previo:='perfil:=public._mcp_perfil(p_org,actor);';
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_ERP_DRIFT'; END IF;
 EXECUTE replace(def,previo,$nuevo$IF p_accion IN ('crear_lector','mis_lecturas','configurar_lecturas','lectores_autorizables') THEN
   RETURN mcp_privado.configurar(p_org,actor,p_accion,p_datos);
 END IF;
 $nuevo$||previo);

 def:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 previo:='a.perfil IS DISTINCT FROM public._mcp_perfil(a.org,a.persona)';
 IF cardinality(string_to_array(def,previo))<>3 THEN RAISE EXCEPTION 'MCP_PERFIL_DRIFT'; END IF;
 def:=replace(def,previo,'a.perfil IS DISTINCT FROM mcp_privado.actual(a)');
 previo:=$anterior$IF p_accion='contexto' THEN RETURN jsonb_build_object('preparar',a.preparar); END IF;$anterior$;
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_CONTEXTO_DRIFT'; END IF;
 def:=replace(def,previo,$nuevo$IF p_accion='contexto' THEN
   res:=mcp_privado.contexto(a);
   -- Un perfil financiero sin lecturas extra conserva el contrato histórico, también en OAuth.
   IF res->'modular'='false' AND res->'lecturas'='[]' THEN res:='{}'; END IF;
   RETURN jsonb_build_object('preparar',a.preparar)||res;
 END IF;
 IF a.perfil->'modular'='true' AND p_accion IS DISTINCT FROM 'lectura' THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;$nuevo$);
 previo:=$anterior$IF p_accion='consultar' AND p_datos->>'vista'='rep_fuente' THEN$anterior$;
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_SERVICIO_DRIFT'; END IF;
 EXECUTE replace(def,previo,$nuevo$IF p_accion='lectura' THEN
   RETURN mcp_privado.leer(a,p_datos);
 END IF;
 $nuevo$||previo);

 def:=pg_get_functiondef('public.mcp_oauth_servicio(text,text,text,boolean,text,jsonb)'::regprocedure);
 previo:=$anterior$RETURN jsonb_build_object('profileId',v_acceso.id,'scope',$anterior$;
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_OAUTH_DRIFT'; END IF;
 EXECUTE replace(def,previo,$nuevo$RETURN (v_resultado-'preparar')||jsonb_build_object('profileId',v_acceso.id,'scope',$nuevo$);

 def:=pg_get_functiondef('public.mcp_oauth_alta(uuid,uuid,text,text,text,boolean,timestamptz)'::regprocedure);
 previo:='v_perfil:=public._mcp_perfil(p_org,p_actor);';
 IF cardinality(string_to_array(def,previo))<>2 THEN RAISE EXCEPTION 'MCP_OAUTH_ALTA_DRIFT'; END IF;
 EXECUTE replace(def,previo,$nuevo$IF NOT p_prepare AND EXISTS(SELECT FROM public.organization_members
   WHERE organization_id=p_org AND user_id=p_actor AND role::text NOT IN ('admin','admin_org','contador','tesorero')) THEN
   v_perfil:=mcp_privado.perfil(p_org,p_actor);
 ELSE
   v_perfil:=public._mcp_perfil(p_org,p_actor);
 END IF;$nuevo$);
END $migracion$;
