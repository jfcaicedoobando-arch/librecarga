-- Seguimiento de excepciones con dos clientes ficticios. Ningún cargo ni póliza se registra.
BEGIN;
CREATE FUNCTION pg_temp.lp_assert(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Excepciones LibrePaq: %',msg; END IF; END $$;

CREATE FUNCTION pg_temp.lp_exception_money_hidden(response jsonb) RETURNS boolean LANGUAGE sql AS $$
  -- Los identificadores y las fechas de auditoría pueden contener los mismos dígitos que un importe.
  SELECT (response #- '{userId}' #- '{rows,0,id}' #- '{rows,0,ownerId}' #- '{rows,0,shipmentId}'
    #- '{rows,0,createdAt}' #- '{rows,0,updatedAt}')::text NOT LIKE '%7982%'
$$;

DO $checks$
DECLARE
  tenant uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid();
  reviewer uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); platform uuid:=gen_random_uuid();
  operator_id uuid:=gen_random_uuid(); colleague uuid:=gen_random_uuid(); denied uuid:=gen_random_uuid();
  client_id uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); source_id text:=gen_random_uuid()::text;
  -- Ejercer la coincidencia de dígitos en los dos eventos sin cambiar sus datos privados.
  ticket uuid:=overlay(gen_random_uuid()::text placing '7982' from 1 for 4)::uuid;
  next_ticket uuid:=gen_random_uuid(); purchase uuid:=gen_random_uuid();
  ambiguous uuid:=gen_random_uuid(); remote uuid:=gen_random_uuid(); r record;
  result jsonb; before_row jsonb; field text; data jsonb; target uuid;
  pdf uuid:=overlay(gen_random_uuid()::text placing '7982' from 1 for 4)::uuid;
  mapping uuid:=gen_random_uuid(); change jsonb;
BEGIN
  FOREACH field IN ARRAY ARRAY['lp_exceptions(uuid,uuid,jsonb)',
    'lp_exception_action(uuid,uuid,uuid,integer,text,uuid)','lp_exception_history(uuid,uuid,uuid,integer)'] LOOP
    PERFORM pg_temp.lp_assert(NOT has_function_privilege('authenticated','public.'||field,'execute')
      AND NOT has_function_privilege('anon','public.'||field,'execute')
      AND has_function_privilege('service_role','public.'||field,'execute'),'ACL de RPC '||field);
  END LOOP;
  PERFORM pg_temp.lp_assert(NOT has_table_privilege('authenticated','public.lp_exception_steps','SELECT')
    AND NOT has_table_privilege('service_role','public.lp_exception_steps','INSERT')
    AND NOT has_function_privilege('service_role','public.lp_exception_rows(uuid,uuid,boolean,uuid,boolean)','execute')
    AND NOT has_function_privilege('authenticated','public.lp_exception_roster(uuid)','execute'),'proyección privada');
  INSERT INTO public.organizations(id,nombre,activo) VALUES(tenant,'Prueba de excepciones',true),(other,'Aislada',true);
  FOR r IN SELECT * FROM (VALUES(admin_id,tenant,'admin_org'),(reviewer,tenant,'contador'),
      (operator_id,tenant,'coordinador_logistico'),(colleague,tenant,'gerente_operaciones'),
      (stranger,other,'admin_org'),(denied,tenant,'auxiliar_contable'),(platform,tenant,'admin_org')) t(uid,org,role)
  LOOP
    INSERT INTO auth.users(id,email,raw_user_meta_data)
      VALUES(r.uid,r.uid||'@example.test',jsonb_build_object('skip_auto_org',true,'nombre',r.role));
    INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(r.org,r.uid,r.role::public.app_role);
    INSERT INTO public.user_roles(user_id,role)
      VALUES(r.uid,(CASE WHEN r.uid=platform THEN 'super_admin' ELSE r.role END)::public.app_role)
      ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
  END LOOP;
  INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
    VALUES(tenant,'empresa','rfc','"AAA010101AAA"'),(other,'empresa','rfc','"BBB010101BBB"')
    ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor;
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(client_id,tenant,'Cliente sintético','demo@example.test');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,tenant,client_id,'DEMO-2026-741892','Marítimo','Importación','Confirmado',20);
  INSERT INTO public.lp_connections(org,company,rfc,cutoff,state)
    VALUES(tenant,'proyecto-1','AAA010101AAA','2026-01-01','active'),(other,'proyecto-2','BBB010101BBB','2026-01-01','active');
  data:=jsonb_build_object('reference','Referencia privada','currency','MXN','amount',7982.17,'xml','privado',
    'date','2026-08-01','state','active','allocations',jsonb_build_array(jsonb_build_object('shipmentId',ship)));
  INSERT INTO public.lp_outbox(id,org,kind,source,status,payload,reason) VALUES
    (ticket,tenant,'accrual_cost',source_id,'blocked',data,'Diagnóstico privado'),
    (purchase,tenant,'purchase',gen_random_uuid()::text,'failed',data,'LC_SOURCE_OR_NETWORK'),
    (ambiguous,tenant,'accrual_income',gen_random_uuid()::text,'rejected',
      jsonb_set(data,'{allocations,1}',jsonb_build_object('shipmentId',gen_random_uuid())),'Mixto'),
    (remote,other,'accrual_cost',source_id,'rejected',data,'Información ajena'),
    (gen_random_uuid(),tenant,'rep',gen_random_uuid()::text,'pending',data,NULL),
    (gen_random_uuid(),tenant,'rep',gen_random_uuid()::text,'pending',data||'{"issue":"Falta REP"}'::jsonb,NULL),
    (gen_random_uuid(),tenant,'receipt',gen_random_uuid()::text,'approved',data,NULL);
  SELECT to_jsonb(o) INTO before_row FROM public.lp_outbox o WHERE o.id=ticket;
  FOREACH target IN ARRAY ARRAY[platform,stranger,denied,gen_random_uuid()] LOOP
    BEGIN
      PERFORM public.lp_exceptions(tenant,target,'{}');
      RAISE EXCEPTION 'Aceptó usuario ajeno o no autorizado';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_FORBIDDEN' THEN RAISE; END IF; END;
  END LOOP;
  result:=public.lp_exceptions(tenant,reviewer,'{}');
  PERFORM pg_temp.lp_assert(result @> jsonb_build_object('total',4,'canManage',true,'userId',reviewer)
    AND NOT (result::text LIKE '%'||platform||'%' OR result::text LIKE '%'||stranger||'%')
    AND NOT (result::text LIKE '%7982.17%' OR result::text LIKE '%"xml"%'),'alcance de empresa y eventos accionables');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,admin_id,'{"status":"pending"}') @> '{"total":1}',
    'solo pendientes con diagnóstico');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,operator_id,'{}') @> '{"total":0,"owners":[],"canManage":false}',
    'sin asignar no es visible al operativo');
  FOREACH target IN ARRAY ARRAY[platform,stranger,denied] LOOP
    BEGIN
      PERFORM public.lp_exception_action(tenant,reviewer,ticket,1,'assign',target);
      RAISE EXCEPTION 'Asignó a responsable no autorizado';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_EXCEPTION_OWNER' THEN RAISE; END IF; END;
  END LOOP;
  FOREACH target IN ARRAY ARRAY[purchase,ambiguous] LOOP
    BEGIN
      PERFORM public.lp_exception_action(tenant,reviewer,target,1,'assign',operator_id);
      RAISE EXCEPTION 'Asignó finanzas o embarque ambiguo a operativo';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_EXCEPTION_OWNER' THEN RAISE; END IF; END;
  END LOOP;
  result:=public.lp_exception_action(tenant,reviewer,ticket,1,'assign',operator_id);
  PERFORM pg_temp.lp_assert(result @> '{"revision":2,"stage":"open"}','primera asignación');
  BEGIN
    PERFORM public.lp_exception_action(tenant,admin_id,ticket,1,'take');
    RAISE EXCEPTION 'Dos usuarios editaron la misma revisión';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_EXCEPTION_STALE' THEN RAISE; END IF; END;
  result:=public.lp_exceptions(tenant,operator_id,'{"owner":"mine"}');
  PERFORM pg_temp.lp_assert(result @> '{"total":1,"owners":[],"rows":[{"source":null,"reason":null,"date":null}]}'
    AND result#>>'{rows,0,shipmentId}'=ship::text AND result#>>'{rows,0,reference}'='DEMO-2026-741892'
    AND result::text NOT LIKE '%privad%' AND pg_temp.lp_exception_money_hidden(result)
    AND result::text NOT LIKE '%'||source_id||'%',
    'operativo solo ve el expediente');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,colleague,'{}') @> '{"total":0}','no muestra asignación ajena');
  BEGIN
    PERFORM public.lp_exception_history(tenant,operator_id,ticket);
    RAISE EXCEPTION 'El operativo leyó la bitácora';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_FORBIDDEN' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.lp_exception_action(tenant,operator_id,ticket,2,'take');
    RAISE EXCEPTION 'El operativo tomó una tarea';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_FORBIDDEN' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.lp_exception_action(tenant,reviewer,ticket,2,'resolve');
    RAISE EXCEPTION 'Permitió resolver manualmente';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_EXCEPTION_INVALID' THEN RAISE; END IF; END;
  PERFORM public.lp_exception_action(tenant,operator_id,ticket,2,'work');
  PERFORM public.lp_exception_action(tenant,operator_id,ticket,3,'verify');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,reviewer,'{"stage":"verify","area":"operaciones"}')
    @> '{"total":1,"rows":[{"status":"blocked","stage":"verify"}]}','verificar no cierra');
  PERFORM public.lp_exception_action(tenant,reviewer,ticket,4,'reopen');
  PERFORM public.lp_exception_action(tenant,admin_id,ticket,5,'unassign');
  PERFORM public.lp_exception_action(tenant,reviewer,ticket,6,'take');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,operator_id,'{}') @> '{"total":0}','revocación de acceso inmediata');
  PERFORM pg_temp.lp_assert((SELECT to_jsonb(o)=before_row FROM public.lp_outbox o WHERE o.id=ticket),
    'el seguimiento no altera la cola');
  PERFORM pg_temp.lp_assert((SELECT count(*)=6 FROM public.bitacora_actividad
    WHERE organization_id=tenant AND entidad_id=ticket AND modulo='librepaq'),'bitácora de responsables');
  UPDATE public.lp_outbox SET status='approved' WHERE id=ticket;
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,reviewer,'{"stage":"closed"}') @>
    '{"total":1,"rows":[{"status":"approved","stage":"closed"}]}','cierre por acuse real');
  BEGIN
    PERFORM public.lp_exception_action(tenant,reviewer,ticket,7,'work');
    RAISE EXCEPTION 'Reabrió una compra contabilizada';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_EXCEPTION_CLOSED' THEN RAISE; END IF; END;
  INSERT INTO public.lp_outbox(id,org,kind,source,status,payload)
    VALUES(next_ticket,tenant,'accrual_cost',source_id,'rejected',data);
  result:=public.lp_exception_history(tenant,admin_id,next_ticket);
  PERFORM pg_temp.lp_assert((result->>'total')::int=9 AND result#>>'{rows,0,eventId}'=next_ticket::text
    AND result#>>'{rows,1,status}'='approved' AND result#>>'{rows,2,action}'='take','historial entre versiones');
  INSERT INTO public.lp_outbox(org,kind,source,status) VALUES(tenant,'accrual_cost',source_id,'queued');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,admin_id,jsonb_build_object('eventId',next_ticket)) @> '{"total":0}',
    'nueva versión desplaza al rechazo anterior');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,admin_id,jsonb_build_object('eventId',next_ticket,'stage','closed'))
    @> '{"total":1}', 'rechazo desplazado permanece consultable');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,reviewer,'{"area":"ventas","status":"pending"}')
    @> '{"total":1,"rows":[{"kind":"rep"}]}','el REP corresponde a facturación');
  INSERT INTO public.lp_outbox(id,org,kind,source,status,payload,reason) VALUES
    (pdf,tenant,'purchase',gen_random_uuid()::text,'blocked',
      data||'{"issue":"Falta un PDF original válido y verificable de la compra extranjera"}',NULL),
    (mapping,tenant,'accrual_cost',gen_random_uuid()::text,'rejected',data,'Falta equivalencia contable');
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,reviewer,'{"area":"contabilidad"}')
    @> jsonb_build_object('total',1,'rows',jsonb_build_array(jsonb_build_object('id',mapping))),'equivalencias contables');
  PERFORM public.lp_exception_action(tenant,admin_id,pdf,1,'assign',operator_id);
  PERFORM public.lp_exception_action(tenant,operator_id,pdf,2,'work');
  PERFORM public.lp_exception_action(tenant,operator_id,pdf,3,'verify');
  result:=public.lp_exceptions(tenant,operator_id,'{}');
  PERFORM pg_temp.lp_assert(result @> '{"total":1,"rows":[{"kind":"purchase","area":"operaciones","stage":"verify"}]}'
    AND result::text NOT LIKE '%privad%' AND pg_temp.lp_exception_money_hidden(result),'PDF sin datos financieros');
  change:=jsonb_build_array(jsonb_build_object('event_id',pdf,'seq',1,'status','blocked','reason','Falta equivalencia'));
  PERFORM public.lp_ack(tenant,change);
  PERFORM public.lp_ack(tenant,change);
  PERFORM pg_temp.lp_assert(public.lp_exceptions(tenant,operator_id,'{}') @> '{"total":0}',
    'el diagnóstico de equivalencia deja de corresponder a operaciones');
  result:=public.lp_exceptions(tenant,admin_id,jsonb_build_object('eventId',pdf));
  PERFORM pg_temp.lp_assert(result @> '{"rows":[{"revision":5,"area":"contabilidad","ownerId":null,"stage":"open"}]}',
    'un acuse nuevo de igual estado invalida la revisión, el repetido no la duplica');
  BEGIN
    PERFORM public.lp_exception_action(tenant,admin_id,pdf,4,'take');
    RAISE EXCEPTION 'Se aceptó una revisión anterior al acuse';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_EXCEPTION_STALE' THEN RAISE; END IF; END;
  UPDATE public.lp_connections SET state='paused',modified_by=admin_id WHERE org=tenant;
  PERFORM pg_temp.lp_assert(EXISTS(SELECT FROM public.lp_history h WHERE h.org=tenant AND h.action='paused'
    AND h.actor=admin_id AND h.event_id IS NULL),'bitácora previa de pausa intacta');
  INSERT INTO public.lp_outbox(org,kind,source,status,payload)
    SELECT tenant,'sale',gen_random_uuid()::text,'failed',jsonb_build_object('reference','Serie QA '||n) FROM generate_series(1,28) n;
  result:=public.lp_exceptions(tenant,reviewer,'{"page":1,"owner":"none","search":"serie qa","area":"ventas"}');
  PERFORM pg_temp.lp_assert((result->>'total')::int=28 AND jsonb_array_length(result->'rows')=3,'paginación y filtros');
  UPDATE public.configuracion SET valor='"CCC010101CCC"'
    WHERE organization_id=tenant AND categoria='empresa' AND clave='rfc';
  BEGIN
    PERFORM public.lp_exceptions(tenant,reviewer,'{}');
    RAISE EXCEPTION 'Se ignoró el RFC distinto';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_FORBIDDEN' THEN RAISE; END IF; END;
END $checks$;
ROLLBACK;
