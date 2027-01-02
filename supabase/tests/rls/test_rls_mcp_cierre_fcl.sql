-- Registros ficticios de prueba. No se invoca ningún servicio externo.
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $pruebas$
DECLARE
  fx record;
  cli uuid:=gen_random_uuid(); fcl uuid:=gen_random_uuid(); caja uuid:=gen_random_uuid();
  venta uuid:=gen_random_uuid(); compra uuid:=gen_random_uuid(); costo uuid:=gen_random_uuid();
  directa uuid:=gen_random_uuid(); inactivo uuid:=gen_random_uuid(); sin_descarga uuid:=gen_random_uuid();
  listo uuid:=gen_random_uuid(); antiguo uuid:=gen_random_uuid(); dudoso uuid:=gen_random_uuid();
  lcl uuid:=gen_random_uuid(); aereo uuid:=gen_random_uuid(); otro uuid:=gen_random_uuid();
  cerrado uuid:=gen_random_uuid(); desconocido uuid:=gen_random_uuid(); doc_pendiente uuid:=gen_random_uuid();
  a public.mcp_accesos; r jsonb; v jsonb; x uuid; filtro jsonb;
  seleccion jsonb; detalle jsonb;
  cerrada timestamptz:=now()-interval '4 days'; abierta timestamptz:=now()-interval '3 days';
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('MCP-CIERRE-FCL');
  INSERT INTO public.clientes(id,organization_id,nombre,rfc,email)
    VALUES(cli,fx.org_a,'Marítimo QA','AAA010101AAA','maritimo@example.test');
  a.id:=gen_random_uuid(); a.org:=fx.org_a; a.persona:=fx.admin_a; a.perfil:='{"rol":"admin_org"}';

  -- La semilla incluye estados históricos, un contenedor eliminado y compras
  -- ya aplicadas. Reactivar los disparadores antes de efectuar cualquier prueba.
  SET LOCAL session_replication_role=replica;
  PERFORM pg_temp.seed_auth_user(inactivo,'inactivo-mcp@test.local');
  UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id=inactivo;
  INSERT INTO public.organization_members(organization_id,user_id,role)
    VALUES(fx.org_a,inactivo,'coordinador_logistico');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_servicio,
    tipo_carga,cerrado_at,reabierto_at,sin_comision)
  VALUES
   (fcl,fx.org_a,cli,'ELFCL0101','Marítimo','Importación','Por liquidar','FCL','Carga General',cerrada,abierta,true),
   (lcl,fx.org_a,cli,'ELFCL0102','Marítimo','Importación','EIR','LCL','FCL',NULL,NULL,true),
   (aereo,fx.org_a,cli,'ELFCL0103','Aéreo','Importación','EIR',NULL,'FCL',NULL,NULL,true),
   (antiguo,fx.org_a,cli,'ELFCL0104','Marítimo','Importación','Entregado',NULL,' FCL 40',NULL,NULL,true),
   (dudoso,fx.org_a,cli,'ELFCL0105','Marítimo','Importación','Por liquidar',NULL,'Carga General',abierta,cerrada,true),
   (listo,fx.org_a,cli,'ELFCL0106','Marítimo','Importación','Por liquidar','FCL','Carga General',NULL,NULL,true),
   (otro,fx.org_b,cli,'ELFCL0107','Aéreo','Importación','EIR',NULL,'Carga General',NULL,NULL,true),
   (cerrado,fx.org_a,cli,'ELFCL0108','Marítimo','Importación','Cerrado','FCL','Carga General',cerrada,NULL,true),
   (gen_random_uuid(),fx.org_a,cli,'ELFCL0109','Marítimo','Importación','Cancelado','FCL','Carga General',NULL,NULL,true);
  UPDATE public.embarques SET operador='mcp-cierre-fcl-a@test.local' WHERE id=fcl;
  UPDATE public.embarques SET operador='inactivo-mcp@test.local' WHERE id=listo;
  INSERT INTO public.embarques(organization_id,cliente_id,expediente,modo,tipo,estado,deleted_at)
    SELECT fx.org_a,cli,'ELFCL'||(2000+i),'Terrestre','Nacional','Confirmado',CASE WHEN i=102 THEN now() END
    FROM generate_series(1,102) i;
  INSERT INTO public.embarque_contenedores(id,organization_id,embarque_id,numero_contenedor,peso_kg,
    volumen_m3,fecha_descarga,fecha_devolucion,deleted_at)
    VALUES (caja,fx.org_a,fcl,'LABU0000111',0,2,current_date-1,NULL,NULL),
      (gen_random_uuid(),fx.org_a,fcl,'LABU0000222',0,0,NULL,NULL,now()),
      (gen_random_uuid(),fx.org_a,lcl,'LABU0000333',0,0,NULL,NULL,NULL),
      (gen_random_uuid(),fx.org_a,aereo,'LABU0000444',0,0,NULL,NULL,NULL),
      (gen_random_uuid(),fx.org_a,antiguo,'LABU0000555',2,2,NULL,NULL,NULL),
      (sin_descarga,fx.org_a,antiguo,'LABU0000888',2,2,NULL,current_date,NULL),
      (gen_random_uuid(),fx.org_a,dudoso,'LABU0000666',2,2,NULL,NULL,NULL),
      (gen_random_uuid(),fx.org_a,listo,'LABU0000777',2,2,current_date-2,current_date-1,NULL);
  INSERT INTO public.documentos_embarque(organization_id,embarque_id,nombre,estado,archivo)
    VALUES (fx.org_a,fcl,'Bill of Lading (BL Master)','No aplica',NULL),
      (fx.org_a,fcl,'Bill of Lading (BL House)','No aplica',NULL),
      (fx.org_a,fcl,'Otros','Recibido','privado.pdf'),
      (fx.org_a,listo,'Bill of Lading (BL Master)','No aplica',NULL),
      (fx.org_a,listo,'Bill of Lading (BL House)','No aplica',NULL),
      (fx.org_a,listo,'Otros','Recibido','privado.pdf'),
      (fx.org_a,listo,'Factura comercial','Validado','privado.pdf');
  INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado)
    VALUES(doc_pendiente,fx.org_a,fcl,'Factura comercial','Pendiente');
  INSERT INTO public.facturas(id,organization_id,embarque_id,cliente_id,numero,fecha_vencimiento,
    moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES (venta,fx.org_a,fcl,cli,'LAB-FCL1',current_date+10,'MXN',100,0,100,'Pagada','PUE'),
      (gen_random_uuid(),fx.org_a,listo,cli,'LAB-FCL2',current_date+10,'MXN',100,0,100,'Pagada','PUE'),
      (gen_random_uuid(),fx.org_a,lcl,cli,'LAB-FCL3',current_date+10,'MXN',100,0,100,'Cancelada','PUE');
  INSERT INTO public.proveedor_facturas(id,organization_id,embarque_id,proveedor_id,folio_interno,folio_proveedor,
    categoria_presupuesto_id,subtotal,total,estado)
    VALUES (compra,fx.org_a,fcl,gen_random_uuid(),'LAB-P1','PROV-01',gen_random_uuid(),60,60,'Pagada'),
      (directa,fx.org_a,listo,gen_random_uuid(),'LAB-P2','PROV-02',gen_random_uuid(),30,30,'Pagada');
  INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,concepto,monto)
    VALUES(costo,fx.org_a,antiguo,'Transporte',60);
  INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto)
    VALUES(fx.org_a,compra,costo,60);
  INSERT INTO public.pagos_proveedor(organization_id,proveedor_factura_id,monto,monto_en_moneda_factura,es_anticipo_aplicado,es_ajuste)
    VALUES(fx.org_a,compra,10,10,true,false),(fx.org_a,compra,20,20,false,true),(fx.org_a,compra,30,30,false,false),
      (fx.org_a,directa,30,30,false,false);
  SET LOCAL session_replication_role=origin;

  PERFORM pg_temp.as_service_role();
  v:=public.validar_cierre_embarque(fcl);
  PERFORM pg_temp.assert((v->'checks' @> jsonb_build_array(
    jsonb_build_object('regla','contenedores_datos_completos','ok',false,'detalle',jsonb_build_object('ids',jsonb_build_array(caja))),
    jsonb_build_object('regla','contenedores_fechas_completas','ok',false,'detalle',jsonb_build_object('ids',jsonb_build_array(caja))))
    AND v->'puede_cerrar'='false'::jsonb) IS TRUE,'FCL vigente omitió peso o fecha');
  PERFORM pg_temp.assert((public.validar_cierre_embarque(antiguo)->'checks'
    @> '[{"regla":"contenedores_fechas_completas","ok":false}]') IS TRUE,'FCL histórico sin servicio');
  r:=mcp_privado.observaciones_embarque(fx.org_a,antiguo,false);
  PERFORM pg_temp.assert((jsonb_array_length(r->'contenedores')=2 AND r->'contenedores' @> jsonb_build_array(
    jsonb_build_object('id',sin_descarga,'faltaDescarga',true,'faltaDevolucion',false),
    jsonb_build_object('faltaDescarga',true,'faltaDevolucion',true))) IS TRUE,'Fechas por cada contenedor histórico');
  FOREACH x IN ARRAY ARRAY[lcl,aereo,dudoso] LOOP
    PERFORM pg_temp.assert(NOT EXISTS (SELECT FROM jsonb_array_elements(public.validar_cierre_embarque(x)->'checks') c
      WHERE c->>'regla' LIKE 'contenedores_%'),'FCL aplicado a un servicio no identificado como FCL');
  END LOOP;
  PERFORM pg_temp.assert((mcp_privado.observaciones_embarque(fx.org_a,dudoso,true)
    @> '{"avisos":["revisar_reapertura"],"sinComprobar":["servicio_maritimo"]}') IS TRUE,'Distinguir servicio indeterminado');
  r:=mcp_privado.observaciones_embarque(fx.org_a,fcl,true);
  PERFORM pg_temp.assert((r->'avisos' @> '["venta_sin_costos_ni_compras","fechas_contenedor","bl_no_aplican_solo_otros"]'
    AND r->'contenedores'=jsonb_build_array(jsonb_build_object('id',caja,'faltaDescarga',false,'faltaDevolucion',true))
    AND r::text NOT LIKE '%privado%') IS TRUE,'Respetar asignaciones activas, fechas parciales y privacidad');
  PERFORM pg_temp.assert((NOT (mcp_privado.observaciones_embarque(fx.org_a,fcl,false)->'avisos' ? 'venta_sin_costos_ni_compras')
    AND mcp_privado.observaciones_embarque(fx.org_a,lcl,true)->'avisos'='[]'::jsonb) IS TRUE,'Permiso y venta cancelada');
  PERFORM pg_temp.assert((mcp_privado.observaciones_embarque(fx.org_a,listo,true)->'avisos'='[]'::jsonb) IS TRUE,
    'La compra directa y el soporte adicional evitan falsos positivos');

  r:=public._ag06_consulta(fx.org_a,jsonb_build_object('vista','embarque','embarque',fcl));
  PERFORM pg_temp.assert((r->'fechasFclAplican'='true'::jsonb AND jsonb_array_length(r->'contenedores')=1
    AND r#>>'{contenedores,0,fechaDescarga}'=(current_date-1)::text
    AND r#>'{contenedores,0,fechaDevolucion}'='null'::jsonb) IS TRUE,'Fechas de contenedor en Compras');
  r:=public._ag06_consulta(fx.org_a,jsonb_build_object('vista','expediente_proveedor','factura',compra));
  PERFORM pg_temp.assert((r->'pagos' @> '[{"importe":10,"anticipoAplicado":true,"ajuste":false},
    {"importe":20,"anticipoAplicado":false,"ajuste":true},{"importe":30,"anticipoAplicado":false,"ajuste":false}]') IS TRUE,
    'Anticipo, ajuste y pago ordinario deben mantenerse separados');

  r:=mcp_privado.alertas(a,jsonb_build_object('embarque',fcl));
  PERFORM pg_temp.assert((r->>'total'='1' AND r#>'{filas,0,motivos}' ? 'reapertura'
    AND r#>'{filas,0,bloqueos}' ? 'contenedores_fechas_completas'
    AND r#>>'{filas,0,fechasContenedor,0,id}'=caja::text AND r::text NOT LIKE '%venta_sin_costos%') IS TRUE,
    'La reapertura vigente debe volver a consultarse y evaluarse');
  filtro:='{"sinResponsableActivo":true}';
  r:=mcp_privado.alertas(a,filtro);
  PERFORM pg_temp.assert((r->>'total'='106' AND jsonb_array_length(r->'filas')=100 AND r->>'siguienteCursor' IS NOT NULL
    AND NOT EXISTS (SELECT FROM jsonb_array_elements(r->'filas') f WHERE f->>'responsable' IS NOT NULL)) IS TRUE,
    'Filtro gerencial y exclusión de papelera, otros ámbitos y cerrados');
  r:=mcp_privado.alertas(a,filtro||jsonb_build_object('cursor',r->>'siguienteCursor'));
  PERFORM pg_temp.assert((r->>'total'='106' AND jsonb_array_length(r->'filas')=6 AND r->>'siguienteCursor' IS NULL) IS TRUE,
    'Segunda página con el mismo filtro');
  r:=mcp_privado.alertas(a,filtro||'{"soloSinBloqueosCierre":true}'::jsonb);
  PERFORM pg_temp.assert((r->>'total'='1' AND r#>>'{resumen,activos}'='1' AND r#>>'{filas,0,id}'=listo::text
    AND r#>'{filas,0,bloqueos}'='[]'::jsonb AND r#>'{filas,0,motivos}'='[]'::jsonb) IS TRUE,
    'Los dos filtros incluyen un cierre sin otras alertas asignado a un usuario inactivo. Resultado '||r::text);

  seleccion:=jsonb_build_array(fcl,lcl,aereo,antiguo,dudoso,listo,cerrado,otro,desconocido)
    || (SELECT jsonb_agg(id ORDER BY expediente) FROM public.embarques
        WHERE organization_id=fx.org_a AND expediente IN ('ELFCL2001','ELFCL2002','ELFCL2102'))
    || jsonb_build_array(upper(fcl::text),otro);
  r:=mcp_privado.alertas(a,jsonb_build_object('embarques',seleccion));
  PERFORM pg_temp.assert((r->>'total'='9' AND r#>>'{resumen,activos}'='8'
    AND r->>'siguienteCursor' IS NULL
    AND r->'noDisponibles'=jsonb_build_array(otro,desconocido,
      (SELECT id FROM public.embarques WHERE organization_id=fx.org_a AND expediente='ELFCL2102'))
    AND r->'filas' @> jsonb_build_array(jsonb_build_object(
      'id',cerrado,'estado','Cerrado','bloqueos',NULL,'motivos','[]'::jsonb))) IS TRUE,
    'Filas visibles únicas, incluidos los cerrados, con respuesta parcial indistinguible');
  SELECT f INTO STRICT detalle FROM jsonb_array_elements(r->'filas') f WHERE f->>'id'=fcl::text;
  v:=mcp_privado.alertas(a,jsonb_build_object('embarque',fcl));
  PERFORM pg_temp.assert((detalle=v#>'{filas,0}' AND detalle->'documentos'=jsonb_build_array(doc_pendiente)) IS TRUE,
    'El lote conserva las señales y el detalle FCL y documental de la consulta puntual');
  r:=mcp_privado.alertas(a,jsonb_build_object('embarques',seleccion,'soloSinBloqueosCierre',true));
  PERFORM pg_temp.assert((r->>'total'='1' AND r#>>'{filas,0,id}'=listo::text
    AND r->'noDisponibles' ? cerrado::text AND r->'noDisponibles' ? dudoso::text) IS TRUE,
    'El filtro exige comprobar el cierre también en un lote');
  FOREACH filtro IN ARRAY ARRAY[
    '{"embarques":[]}'::jsonb, jsonb_build_object('embarques',jsonb_build_array(fcl,'malo')),
    jsonb_build_object('embarques',jsonb_build_array(fcl,NULL)),
    jsonb_build_object('embarques',seleccion,'embarque',fcl),
    jsonb_build_object('embarques',seleccion,'cursor','no-aplica'),
    jsonb_build_object('embarques',(SELECT jsonb_agg(fcl) FROM generate_series(1,51)))
  ] LOOP
    BEGIN
      PERFORM mcp_privado.alertas(a,filtro);
      RAISE EXCEPTION 'El lote inválido debe rechazarse';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM<>'MCP_DATOS' THEN RAISE; END IF;
    END;
  END LOOP;

  filtro:='{"sinResponsableActivo":true}';
  a.perfil:='{"rol":"coordinador_logistico"}';
  r:=mcp_privado.alertas(a,jsonb_build_object('embarques',seleccion));
  PERFORM pg_temp.assert((r->>'total'='1' AND r#>>'{filas,0,id}'=fcl::text
    AND r->'noDisponibles' ? otro::text AND r->'noDisponibles' ? cerrado::text
    AND r->'noDisponibles' ? listo::text) IS TRUE,'Mantener el alcance por persona además del alcance por empresa');
  BEGIN
    PERFORM mcp_privado.alertas(a,filtro);
    RAISE EXCEPTION 'Un operador sin acceso al equipo no puede filtrar sin responsable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM mcp_privado.observaciones_embarque(fx.org_a,otro,true);
    RAISE EXCEPTION 'La evidencia de otra empresa no puede consultarse';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.assert(NOT has_function_privilege('authenticated','mcp_privado.observaciones_embarque(uuid,uuid,boolean)','EXECUTE')
    AND NOT has_function_privilege('service_role','mcp_privado.alertas(public.mcp_accesos,jsonb)','EXECUTE'),
    'El acceso exige el canal y el perfil de la conexión');

  PERFORM pg_temp.as_user(fx.admin_a);
  BEGIN
    PERFORM public.cerrar_embarque(fcl);
    RAISE EXCEPTION 'Debió bloquear el cierre normal';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Validaciones de cierre no satisfechas:%contenedores_fechas_completas%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_service_role();
  PERFORM set_config('app.cierre_automatico','on',true);
  BEGIN
    PERFORM public.cerrar_embarque(fcl);
    RAISE EXCEPTION 'Debió bloquear el cierre automático';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'LC_CIERRE_AUTOMATICO_NO_APLICA' THEN RAISE; END IF;
  END;
  PERFORM set_config('app.cierre_automatico','off',true);
  PERFORM pg_temp.assert(EXISTS(SELECT FROM public.embarques WHERE id=fcl AND estado='Por liquidar'
    AND cerrado_at=cerrada AND reabierto_at=abierta),'Conservar las fechas históricas y el estado al bloquear');
END $pruebas$;
ROLLBACK;
