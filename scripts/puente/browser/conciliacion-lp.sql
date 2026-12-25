BEGIN;
DO $test$
DECLARE actor uuid:='11110000-1000-4000-8000-000000000001'; co text:='demo'; l text;
BEGIN
 INSERT INTO auth.users(id,email) VALUES(actor,actor||'@example.test');
 INSERT INTO public.organizations(id,name,owner_user_id) VALUES(co,'Prueba',actor::text);
 INSERT INTO public.companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
 VALUES(co,actor::text,co,'Prueba','AAA010101AAA','601','64000');
 INSERT INTO public.user_profiles(id,email,platform_role,status) VALUES(actor::text,actor||'@example.test','NONE','ACTIVO')
 ON CONFLICT(id) DO UPDATE SET platform_role='NONE',status='ACTIVO';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.erp27_pilot VALUES(co);
 INSERT INTO public.accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance)
 VALUES(co||'ar',co,'105.01','Clientes','ACTIVO','DEUDORA',1,true,'105.01',0),
 (co||'bank',co,'102.01','Banco','ACTIVO','DEUDORA',1,true,'102.01',0);
 FOREACH l IN ARRAY ARRAY['a','b','c'] LOOP
   INSERT INTO public.polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,review_status)
    VALUES(co||l,co,'INGRESO',ascii(l),'2026-10-03',2026,10,'Ejemplo','APROBADA');
   INSERT INTO public.poliza_movements(id,poliza_id,account_id,account_code,account_name,referencia,cargo,abono,line_position)
    VALUES(co||l||'1',co||l,co||'bank','102.01','Banco',CASE WHEN l='c' THEN 'unique' ELSE 'same' END,123,0,1),
          (co||l||'2',co||l,co||'ar','105.01','Clientes','',0,123,2);
   INSERT INTO public.bank_statement_lines(id,company_id,account_id,fecha,ejercicio,periodo,descripcion,referencia,abono_banco,cargo_banco)
   VALUES(co||l,co,co||'bank','2026-10-03',2026,10,'Prueba',CASE WHEN l='c' THEN 'unique' ELSE 'same' END,123,0);
 END LOOP;
 INSERT INTO public.cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,serie,folio,emisor_rfc,emisor_nombre,receptor_rfc,receptor_nombre,
 concepto_principal,xml_raw,moneda,total,is_foreign_no_cfdi,review_origin,poliza_id)
 VALUES(co||'doc',co,'EXT-TEST-1','2026-10-03','I','RECIBIDO','EXT','INV-01','XEXX010101000','Prueba exterior','AAA010101AAA','Prueba',
 'Flete','','USD',120,true,'{"country":"CHN","taxId":"123"}',NULL);
 UPDATE public.cfdi_documents SET poliza_id=co||'a' WHERE id=co||'doc';
 INSERT INTO public.fiscal_firms(workspace_id,owner_user_id,verification_ref,verified_at)
 VALUES(co,actor::text,'TEST',statement_timestamp()-interval '1 minute');
END $test$;
NOTIFY pgrst,'reload schema';
COMMIT;
