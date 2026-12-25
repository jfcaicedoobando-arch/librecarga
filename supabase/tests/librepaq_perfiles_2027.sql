BEGIN;
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:='11110000-1000-4000-8000-000000000001'; account uuid:='11110000-1000-4000-8000-000000000002';
 bill uuid:='11110000-1000-4000-8000-000000000003'; vendor uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Empresa de prueba');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA','2026-01-01','revoked',true);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(account,org,'Prueba','BBVA','USD',150000,'2026-10-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo)
   VALUES('11110000-1000-4000-8000-000000000004',org,account,'2026-11-27','test','Invoice','T-10',20);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor) VALUES(vendor,org,'Prueba Asia','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(cat,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,justificacion_sin_vinculo)
 VALUES(bill,org,vendor,'Prueba Asia',cat,'TEST-101','EX-123','2026-10-03','2026-11-30','USD',100,0,100,'Operación histórica antes del arranque de embarques');
END $test$;

-- Cada usuario tiene una única membresía local. El rol global no concede más acceso.
DO $setup$
DECLARE r public.app_role; actor uuid; org uuid;
BEGIN
 SELECT organization_id INTO STRICT org FROM public.cuentas_bancarias WHERE id='11110000-1000-4000-8000-000000000002';
 FOREACH r IN ARRAY enum_range(NULL::public.app_role) LOOP
   actor:=md5('qa27-'||r)::uuid;
   INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,r||'@example.test','{"skip_auto_org":true}');
   BEGIN
     INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,r);
     IF r IN ('admin','operador','viewer','super_admin') THEN RAISE EXCEPTION 'Alta indebida %',r; END IF;
   EXCEPTION WHEN check_violation THEN
     IF r NOT IN ('admin','operador','viewer') OR SQLERRM NOT LIKE 'LC_ROL_LEGACY_BLOQUEADO%' THEN RAISE; END IF;
   WHEN insufficient_privilege THEN
     IF r<>'super_admin' OR SQLERRM NOT LIKE 'LC_ROL_PLATAFORMA_NO_PERMITIDO%' THEN RAISE; END IF;
   END;
   IF r='super_admin' THEN
     INSERT INTO public.user_roles(user_id,role) VALUES(actor,r) ON CONFLICT DO NOTHING;
     INSERT INTO public.super_admin_org_activa(user_id,organization_id) VALUES(actor,org);
   END IF;
 END LOOP;
 IF has_table_privilege('authenticated','public.banco_originales','SELECT') OR
    has_table_privilege('authenticated','public.invoice_expediente','INSERT') OR
    has_function_privilege('anon','public.banco_operar(uuid,text,jsonb)','EXECUTE') OR
    has_function_privilege('anon','public.invoice_documentar(uuid,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Privilegios directos del piloto'; END IF;
END $setup$;
SET LOCAL ROLE authenticated;
DO $roles$
DECLARE r public.app_role; bank boolean; invoice boolean; result jsonb; line jsonb; op jsonb;
 account uuid:='11110000-1000-4000-8000-000000000002'; bill uuid:='11110000-1000-4000-8000-000000000003';
 payload jsonb:='{"inicio":"2026-11-01","fin":"2026-11-30","moneda":"USD","archivo":"test.csv","original":"QUJD","filas":[{"fecha":"2026-11-27","cargo":20,"abono":0,"concepto":"Orden","referencia":"T-10"}]}';
BEGIN
 FOREACH r IN ARRAY enum_range(NULL::public.app_role) LOOP
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',md5('qa27-'||r)::uuid,'role','authenticated')::text,true);
   invoice:=r IN ('admin_org','contador');
   bank:=invoice OR r='tesorero';
   BEGIN
     PERFORM public.banco_operar(account,'recibir',payload);
     IF NOT bank THEN RAISE EXCEPTION 'Recepción indebida %',r; END IF;
     result:=public.banco_operar(account,'revisar',payload);
     line:=result->'filas'->0; op:=result->'movimientos'->0;
     IF public.banco_operar(account,'original',jsonb_build_object('linea',line->>'id')) IS DISTINCT FROM '"QUJD"'::jsonb
       THEN RAISE EXCEPTION 'Original no disponible %',r; END IF;
     PERFORM public.banco_operar(account,'confirmar',jsonb_build_object('solicitud',gen_random_uuid(),'partidas',jsonb_build_array(
       jsonb_build_object('linea',line->>'id','movimiento',op->>'id','version',op->>'version','importe',20,'motivo','Revisión'))));
     result:=public.banco_operar(account,'revisar',payload);
     PERFORM public.banco_operar(account,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),'partidas',jsonb_build_array(
       jsonb_build_object('vinculo',result#>>'{filas,0,vinculos,0,id}','motivo','Corrección'))));
   EXCEPTION WHEN OTHERS THEN IF bank OR SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.invoice_documentar(bill,'{"pais":"CHN","identificacion":"IT","beneficiario":"Naviera","transporte":"BL","fin_servicio":"2026-10-09","comprobante":"POD"}');
     IF NOT invoice THEN RAISE EXCEPTION 'Versión no autorizada %',r; END IF;
   EXCEPTION WHEN OTHERS THEN IF invoice OR SQLERRM<>'LC_CXP_PERMISO' THEN RAISE; END IF; END;
   RAISE NOTICE 'Perfil % banco=% invoice=%',r,bank,invoice;
 END LOOP;
END $roles$;
ROLLBACK;
