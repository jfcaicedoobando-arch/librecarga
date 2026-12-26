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
   VALUES
    ('11110000-1000-4000-8000-000000000004',org,account,'2026-11-27','test','Invoice','T-10',20),
    ('11110000-1000-4000-8000-000000000006',org,account,'2026-11-28','test-sin-referencia','Pago proveedor UX-37','',37.25);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor) VALUES(vendor,org,'Prueba Asia','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(cat,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,justificacion_sin_vinculo)
 VALUES(bill,org,vendor,'Prueba Asia',cat,'TEST-101','EX-123','2026-10-03','2026-11-30','USD',100,0,100,'Operación histórica antes del arranque de embarques');
END $test$;
NOTIFY pgrst,'reload schema';
COMMIT;
