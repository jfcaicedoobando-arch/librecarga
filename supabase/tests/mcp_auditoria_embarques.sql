-- Sólo para PostgreSQL local. Datos sintéticos y rollback al terminar.
BEGIN;
SET LOCAL statement_timeout='45s';
DO $test$
DECLARE
 org uuid:=gen_random_uuid();
 ajena uuid:=gen_random_uuid();
 usuario uuid:=gen_random_uuid();
 cliente uuid:=gen_random_uuid();
 cliente_ajeno uuid:=gen_random_uuid();
 origen uuid:=gen_random_uuid();
 otra uuid:=gen_random_uuid();
 contenedor uuid:=gen_random_uuid();
 costo uuid:=gen_random_uuid();
 primer uuid:=gen_random_uuid();
 proveedor uuid:=gen_random_uuid();
 naviera uuid:=gen_random_uuid();
 tipo uuid:=gen_random_uuid();
 condicion uuid:=gen_random_uuid();
 permiso public.mcp_accesos;
 resultado jsonb;
 revision uuid;
 cursor_primero text;
BEGIN
 INSERT INTO public.organizations(id,nombre,rfc) VALUES
   (org,'Auditoría simulada','AAA010101AAA'),(ajena,'Auditoría fuera del alcance','BBB010101BBB');
 INSERT INTO auth.users(id,email,raw_user_meta_data)
 VALUES(usuario,usuario||'@auditoria.example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,usuario,'admin_org');
 INSERT INTO public.user_roles(user_id,role) VALUES(usuario,'admin_org') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
 INSERT INTO public.clientes(id,organization_id,nombre,email,sin_comision)
 VALUES(cliente,org,'Cliente de prueba','cliente@auditoria.example.test',true),
       (cliente_ajeno,ajena,'Cliente de otra empresa','cliente-externo@auditoria.example.test',true);
 INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,tipo_servicio,estado,fecha_creacion,created_at)
 VALUES(primer,org,cliente,'ELIMP99980','Marítimo','Importación','FCL','Cerrado','2026-01-01 10:00:00+00','2026-01-01'),
       (origen,org,cliente,'ELIMP99981','Marítimo','Importación','FCL','EIR','2026-01-02 10:00:00+00','2026-01-02'),
       (otra,ajena,cliente_ajeno,'ELIMP99982','Marítimo','Importación','FCL','Borrador','2025-01-01 10:00:00+00','2025-01-01');
 INSERT INTO public.embarques(organization_id,cliente_id,expediente,modo,tipo,tipo_servicio,estado,fecha_creacion)
 SELECT org,cliente,'ELIMP999'||lpad(n::text,2,'0'),'Marítimo','Importación','FCL','Borrador', '2026-01-03'::date+n
 FROM generate_series(1,15) n;
 INSERT INTO public.embarque_contenedores(id,embarque_id,organization_id,numero_contenedor,tipo_contenedor,
   peso_kg,volumen_m3,fecha_descarga,dias_libres_override)
 VALUES(contenedor,origen,org,'TLLU8071714','40HC',100,5,'2026-01-15',21);
 INSERT INTO public.eventos_embarque(organization_id,embarque_id,tipo,fecha)
 VALUES(org,origen,'Entrega','2026-03-30 10:00:00+00');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',usuario,'role','authenticated')::text,true);
 INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,concepto,moneda,monto,contenedor_id)
 VALUES(costo,org,origen,'Demora de prueba','USD',11715,contenedor);
 permiso.id:=gen_random_uuid();
 permiso.org:=org;
 permiso.persona:=usuario;
 permiso.perfil:='{"rol":"admin_org"}';

 resultado:=mcp_privado.auditar_embarques(permiso,'{}');
 IF resultado->>'total' IS DISTINCT FROM '17'
    OR resultado#>>'{filas,0,id}' IS DISTINCT FROM primer::text
    OR resultado#>>'{filas,0,estado}' IS DISTINCT FROM 'Cerrado'
    OR resultado#>>'{filas,0,baja,bloqueado}' IS DISTINCT FROM 'true'
    OR jsonb_array_length(resultado#>'{filas,1,checklist}')<1
    OR resultado#>>'{filas,2,accion}' IS DISTINCT FROM 'evaluar_baja'
 THEN RAISE EXCEPTION 'AUDITORIA_ORDEN_O_DIAGNOSTICO: %',resultado; END IF;
 cursor_primero:=resultado->>'siguienteCursor';
 IF cursor_primero IS NULL OR jsonb_array_length(
   mcp_privado.auditar_embarques(permiso,jsonb_build_object('cursor',cursor_primero))->'filas')<>2
 THEN RAISE EXCEPTION 'AUDITORIA_PAGINACION'; END IF;
 BEGIN
   PERFORM mcp_privado.auditar_demoras(permiso,jsonb_build_object('embarque',otra));
   RAISE EXCEPTION 'AUDITORIA_LEYO_ORGANIZACION_AJENA';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;

 resultado:=mcp_privado.auditar_demoras(permiso,jsonb_build_object('embarque',origen));
 IF resultado#>>'{resumen,eventoEntrega}' IS DISTINCT FROM '2026-03-30'
    OR resultado#>>'{filas,0,devolucion}' IS NOT NULL
    OR resultado#>>'{filas,0,diasExcedidos}' IS NOT NULL
    OR resultado#>>'{filas,1,importe}' IS DISTINCT FROM '11715'
    OR resultado#>>'{filas,1,autorizacion}' IS DISTINCT FROM 'pendiente'
 THEN RAISE EXCEPTION 'AUDITORIA_DEMORAS: %',resultado; END IF;
 INSERT INTO public.proveedores(id,organization_id,nombre,tipo) VALUES(proveedor,org,'Naviera simulada','Naviera');
 INSERT INTO public.navieras(id,code,name) VALUES(naviera,'TQA9','Naviera simulada');
 INSERT INTO public.tipos_contenedor(id,code,name) VALUES(tipo,'TQA-AUD','Tipo simulado');
 INSERT INTO public.costeo_navieras_condiciones(id,organization_id,naviera_id,proveedor_id)
 VALUES(condicion,org,naviera,proveedor);
 INSERT INTO public.costeo_naviera_demoras_tarifa(
    organization_id,naviera_condicion_id,tipo_contenedor_id,desde_dia,hasta_dia,monto_por_dia,moneda)
 VALUES(org,condicion,tipo,1,2,10,'USD'),(org,condicion,tipo,3,NULL,15,'USD');
 INSERT INTO public.costeo_demoras_venta_tarifa(organization_id,tipo_contenedor_id,desde_dia,hasta_dia,monto_por_dia_usd)
 VALUES(org,tipo,1,2,12);
 resultado:=mcp_privado.estimar_demora(org,tipo,condicion,'USD',3);
 IF (resultado->>'costo')::numeric IS DISTINCT FROM 35 OR resultado->>'ventaUsd' IS NOT NULL
 THEN RAISE EXCEPTION 'AUDITORIA_ESTIMACION_TARIFA_INCOMPLETA: %',resultado; END IF;
 resultado:=mcp_privado.estimar_demora(org,tipo,condicion,'USD',2);
 IF (resultado->>'costo')::numeric IS DISTINCT FROM 20 OR (resultado->>'ventaUsd')::numeric IS DISTINCT FROM 24
 THEN RAISE EXCEPTION 'AUDITORIA_ESTIMACION_MONTO: %',resultado; END IF;
 resultado:=public.seguimiento_auditoria_embarque(origen,'retenido_legal','Asunto legal de prueba',NULL);
 revision:=(resultado->>'revision')::uuid;
 resultado:=mcp_privado.auditar_embarques(permiso,jsonb_build_object('embarque',origen));
 IF resultado#>>'{filas,0,accion}' IS DISTINCT FROM 'retener_legal'
    OR resultado::text LIKE '%Asunto legal%'
 THEN RAISE EXCEPTION 'AUDITORIA_RETENCION_O_FUGA'; END IF;
 BEGIN
   PERFORM mcp_privado.auditar_embarques(permiso,jsonb_build_object('cursor',cursor_primero));
   RAISE EXCEPTION 'AUDITORIA_CURSO_ANTIGUO';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.seguimiento_auditoria_embarque(origen,'revisado','Revisión incompatible',NULL);
   RAISE EXCEPTION 'AUDITORIA_REVISION_ANTIGUA';
 EXCEPTION WHEN serialization_failure THEN NULL;
 END;
 BEGIN
   UPDATE public.embarques SET estado='Cerrado' WHERE id=origen;
   RAISE EXCEPTION 'AUDITORIA_RETENCION_PERMITIO_CIERRE';
 EXCEPTION WHEN check_violation THEN
   IF SQLERRM NOT LIKE 'LC_EMBARQUE_RETENIDO%' THEN RAISE; END IF;
 END;
 PERFORM public.seguimiento_auditoria_embarque(origen,'pendiente','Prueba de liberación',revision);
 IF mcp_privado.embarque_retenido(org,origen) THEN RAISE EXCEPTION 'AUDITORIA_NO_LIBERO'; END IF;
 permiso.perfil:='{"rol":"operador"}';
 BEGIN
   PERFORM mcp_privado.auditar_embarques(permiso,'{}');
   RAISE EXCEPTION 'AUDITORIA_LECTOR_SIN_ROL';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 BEGIN
   PERFORM public.seguimiento_auditoria_embarque(origen);
   RAISE EXCEPTION 'AUDITORIA_SERVICE_ROLE_LEYO_NOTA';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF has_function_privilege('authenticated','mcp_privado.auditar_demoras(public.mcp_accesos,jsonb)','EXECUTE')
    OR has_table_privilege('service_role','mcp_privado.seguimiento_embarques','SELECT')
 THEN RAISE EXCEPTION 'AUDITORIA_ACL_AMPLIADA'; END IF;
END $test$;
ROLLBACK;
