BEGIN;
SET LOCAL ROLE postgres;

DO $prueba$
DECLARE
  -- La base de CI conserva la excepción del índice de embarques históricos.
  empresa uuid := '00000000-0000-0000-0000-000000000001';
  otra_empresa uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  cliente uuid := gen_random_uuid();
  otro_cliente uuid := gen_random_uuid();
  origen uuid := gen_random_uuid();
  destino uuid := gen_random_uuid();
  reutilizacion uuid := gen_random_uuid();
  ajeno uuid := gen_random_uuid();
  archivo uuid;
  embarque uuid;
  clase text;
  huella text;
  ruta text;
  ruta_master text;
  origen_master uuid;
  destino_master uuid;
  acceso public.mcp_accesos;
  revision uuid := gen_random_uuid();
  filtros jsonb;
  lista jsonb;
  comparacion jsonb;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Prueba documental'),(otra_empresa,'Otra empresa')
  ON CONFLICT DO NOTHING;
  INSERT INTO auth.users(id,email,raw_user_meta_data)
  VALUES(actor,actor||'@example.test','{"skip_auto_org":true}'::jsonb);
  INSERT INTO public.organization_members(organization_id,user_id,role)
  VALUES(empresa,actor,'admin_org');
  INSERT INTO public.user_roles(user_id,role)
  VALUES(actor,'admin_org') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
  VALUES(empresa,'AAA010101AAA',current_date,'paused',true,'prueba','ensayo',false,false)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.clientes(id,organization_id,nombre,email)
  VALUES(cliente,empresa,'Cliente de prueba','cliente@example.test'),
        (otro_cliente,otra_empresa,'Cliente ajeno','otro@example.test');
  INSERT INTO public.embarques
    (id,organization_id,expediente,cliente_id,cliente_nombre,modo,tipo,estado,bl_master,bl_house,contenedor)
  VALUES
    (origen,empresa,'ELIMP98140',cliente,'Cliente de prueba','Marítimo','Importación','Por liquidar','QA-RESERVA','QA-HOUSE','DEMO9814039'),
    (destino,empresa,'ELIMP98222',cliente,'Cliente de prueba','Marítimo','Importación','Por liquidar','QA-MASTER','QA-HOUSE','DEMO9814039'),
    (reutilizacion,empresa,'ELIMP98900',cliente,'Cliente de prueba','Marítimo','Importación','Por liquidar','OTRO-MASTER','OTRO-HOUSE','DEMO9814039'),
    (ajeno,otra_empresa,'ELIMP98140',otro_cliente,'Cliente ajeno','Marítimo','Importación','Por liquidar','QA-RESERVA','QA-HOUSE','DEMO9814039');

  INSERT INTO storage.buckets(id,name,public) VALUES('documentos','documentos',false) ON CONFLICT DO NOTHING;
  FOREACH embarque IN ARRAY ARRAY[origen,destino] LOOP
    FOREACH clase IN ARRAY ARRAY['House','Master'] LOOP
      archivo := gen_random_uuid();
      huella := md5(clase);
      ruta := format('embarques/%s/%s/%s-%s.pdf',embarque,archivo,left(huella,12),clase);
      INSERT INTO storage.objects(bucket_id,name,metadata,owner)
      VALUES('documentos',ruta,jsonb_build_object('eTag',to_jsonb(huella)::text,'size',2719),actor);
      INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado,archivo)
      VALUES(archivo,empresa,embarque,format('Bill of Lading (BL %s)',clase),'Recibido',ruta);
      IF clase='Master' THEN
        IF embarque=destino THEN
          ruta_master := ruta;
          destino_master := archivo;
        ELSE
          origen_master := archivo;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  IF has_function_privilege('anon','mcp_privado.comparar_documentos_embarques(public.mcp_accesos,jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','mcp_privado.previsualizar_fusion(public.mcp_accesos,jsonb)','EXECUTE')
     OR has_function_privilege('service_role','mcp_privado.documentos_transporte(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Las lecturas documentales privadas se expusieron directamente';
  END IF;
  INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
  VALUES(empresa,actor,mcp_privado.perfil(empresa,actor),repeat('f',64),false,clock_timestamp()+interval '1 hour')
  RETURNING * INTO acceso;
  filtros := jsonb_build_object('nombre','lc_buscar_duplicados_embarques','revision',revision,
                               'filtros',jsonb_build_object('embarque',origen));
  BEGIN
    PERFORM public.mcp_servicio(acceso.huella,'lectura',filtros);
    RAISE EXCEPTION 'La nueva lectura se habilitó sin autorización';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF;
  END;
  INSERT INTO mcp_privado.permisos(acceso,nombres,revision,autorizado_por)
  VALUES(acceso.id,ARRAY['lc_buscar_duplicados_embarques','lc_revisar_documentos_embarque','lc_previsualizar_fusion'],
         revision,actor);
  lista := public.mcp_servicio(acceso.huella,'lectura',filtros);
  IF lista->>'total'<>'2' OR (lista#>>'{filas,0,id}')::uuid IS DISTINCT FROM destino
     OR lista#>>'{filas,0,mismoMaster}'<>'false' OR lista#>>'{filas,0,mismoHouse}'<>'true'
     OR jsonb_array_length(lista#>'{filas,0,archivosCoincidentes}')<>2
     OR jsonb_array_length(lista#>'{origen,pdfs}')<>2
     OR lista#>>'{origen,pdfs,0,tipo}'<>'bl_house'
     OR (lista#>>'{filas,1,id}')::uuid IS DISTINCT FROM reutilizacion
     OR lista#>>'{filas,1,mismoContenedor}'<>'true'
     OR jsonb_array_length(lista#>'{filas,1,archivosCoincidentes}')<>0
     OR position('embarques/' IN lista::text)<>0 THEN
    RAISE EXCEPTION 'Comparación documental incorrecta';
  END IF;
  comparacion := public.mcp_servicio(acceso.huella,'lectura',jsonb_build_object(
    'nombre','lc_previsualizar_fusion','revision',revision,'filtros',jsonb_build_object('origen',origen,'destino',destino)));
  IF comparacion->>'apto' IS DISTINCT FROM 'false' OR comparacion->>'revision' IS NOT NULL
     OR comparacion ? 'antes' OR comparacion ? 'archivoInterno'
     OR comparacion#>>'{origen,folio}' IS DISTINCT FROM 'ELIMP98140'
     OR comparacion->>'modalidad' IS DISTINCT FROM 'documental' THEN
    RAISE EXCEPTION 'La vista de fusión disponible para MCP no respetó los bloqueos ni los datos permitidos';
  END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  PERFORM public.seguimiento_auditoria_embarque(origen,'retenido_legal','Incidencia confidencial de prueba',NULL);
  comparacion := public.mcp_servicio(acceso.huella,'lectura',jsonb_build_object(
    'nombre','lc_previsualizar_fusion','revision',revision,'filtros',jsonb_build_object('origen',origen,'destino',destino)));
  IF NOT (comparacion->'bloqueos' @> '["Hay un expediente retenido por una incidencia legal."]'::jsonb)
     OR comparacion::text LIKE '%confidencial%' THEN
    RAISE EXCEPTION 'El bloqueo legal de la vista debe ser visible y preservar su motivo reservado';
  END IF;
  BEGIN
    PERFORM mcp_privado.comparar_documentos_embarques(acceso,jsonb_build_object('embarque',origen,'comparar',ajeno));
    RAISE EXCEPTION 'La comparación reveló un embarque de otra organización';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.mcp_servicio(acceso.huella,'lectura',
      jsonb_set(filtros,'{revision}',to_jsonb(gen_random_uuid())));
    RAISE EXCEPTION 'La revisión vencida pudo consultar documentos';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF;
  END;
  comparacion := mcp_privado.comparar_documentos_embarques(acceso,
    jsonb_build_object('embarque',origen,'documento',origen_master));
  IF (comparacion#>>'{archivoInterno,id}')::uuid IS DISTINCT FROM origen_master
     OR comparacion#>>'{archivoInterno,tamano}'<>'2719'
     OR comparacion#>>'{archivoInterno,path}' NOT LIKE 'embarques/'||origen||'/'||origen_master||'/%' THEN
    RAISE EXCEPTION 'La extracción no recibió el PDF solicitado del embarque';
  END IF;
  BEGIN
    PERFORM mcp_privado.comparar_documentos_embarques(acceso,
      jsonb_build_object('embarque',origen,'documento',destino_master));
    RAISE EXCEPTION 'Se pudo extraer un PDF de un embarque distinto';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF;
  END;

  -- El prefijo del nombre por sí mismo no vale como prueba del contenido.
  UPDATE storage.objects SET metadata=jsonb_set(metadata,'{eTag}','"otro"'::jsonb)
  WHERE name=ruta_master AND bucket_id='documentos';
  comparacion := mcp_privado.comparar_documentos_embarques(acceso,jsonb_build_object('embarque',origen,'comparar',destino));
  IF comparacion->>'total'<>'1' OR jsonb_array_length(comparacion#>'{filas,0,archivosCoincidentes}')<>1
     OR comparacion#>>'{filas,0,archivosCoincidentes,0,clase}'<>'House' THEN
    RAISE EXCEPTION 'Se aceptó un Master con diferente contenido';
  END IF;
END;
$prueba$;

ROLLBACK;
