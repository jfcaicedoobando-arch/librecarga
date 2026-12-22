BEGIN;
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); account uuid:=gen_random_uuid();
 other_bank uuid:=gen_random_uuid(); data0 jsonb; result jsonb; reversal jsonb; entries jsonb;
 line jsonb; bill uuid:=gen_random_uuid(); vendor uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid();
 dates jsonb:='{"inicio":"2026-11-01","fin":"2026-11-30"}';
 f jsonb:='{"fecha":"2026-11-27","cargo":96093,"abono":0,"concepto":"Remesa","referencia":"REM-1"}';
 x numeric; n int:=0;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Empresa de prueba');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(account,org,'Prueba','BBVA','USD',150000,'2026-10-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 IF public.conciliacion_habilitada(org) THEN RAISE EXCEPTION 'Activación sin autorización'; END IF;
 BEGIN
   PERFORM public.banco_operar(account,'revisar',dates);
   RAISE EXCEPTION 'Entró sin piloto';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA','2026-01-01','revoked',true);
 IF NOT public.conciliacion_habilitada(org) OR public.conciliacion_habilitada(gen_random_uuid())
   THEN RAISE EXCEPTION 'Piloto fuera de empresa'; END IF;
 data0:=dates||jsonb_build_object('moneda','USD','archivo','ejemplo.csv','original','QUJD','filas',
  (SELECT jsonb_agg(CASE WHEN i=1 THEN f ELSE f||jsonb_build_object('referencia','r'||greatest(i,3),'cargo',25) END)
    FROM generate_series(1,289) i));
 IF public.banco_operar(account,'recibir',data0)->>'nuevas' IS DISTINCT FROM '289'
  OR public.banco_operar(account,'recibir',data0)->>'repetidas' IS DISTINCT FROM '289'
  OR EXISTS(SELECT FROM public.bbva_movimientos WHERE cuenta_bancaria_id=account) THEN RAISE EXCEPTION 'Recepción duplicada o monetaria'; END IF;
 FOREACH x IN ARRAY ARRAY[16924,23537,16624,6748,6403,6498,13111,6248] LOOP
   n:=n+1;
   INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo)
    VALUES(org,account,'2026-11-27','pago-'||n,'Invoice','TEST-'||n,x);
 END LOOP;
 result:=public.banco_operar(account,'revisar',dates);
 SELECT value INTO STRICT line FROM jsonb_array_elements(result->'filas') WHERE value->>'referencia'='REM-1';
 IF public.banco_operar(account,'original',jsonb_build_object('linea',line->>'id')) IS DISTINCT FROM '"QUJD"'::jsonb
   OR (SELECT count(*) FROM public.banco_originales WHERE cuenta_id=account)<>1 THEN RAISE EXCEPTION 'El original no coincide'; END IF;
 SELECT jsonb_agg(jsonb_build_object('linea',line->>'id','movimiento',m->>'id','version',m->>'version',
   'importe',abs((m->>'importe')::numeric),'motivo','Orden verificada')) INTO entries
 FROM jsonb_array_elements(result->'movimientos') m;
 data0:=jsonb_build_object('solicitud',gen_random_uuid(),'modo','remesa','partidas',entries);
 BEGIN
   PERFORM public.banco_operar(account,'confirmar',data0-'modo');
   RAISE EXCEPTION 'Lote con partidas manuales';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_AMBIGUA' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(account,'clasificar',jsonb_build_object('linea',line->>'id','naturaleza','Por identificar','soporte','Por revisar','detalle','Revisar orden','aclaracion',true));
 BEGIN
   PERFORM public.banco_operar(account,'confirmar',data0);
   RAISE EXCEPTION 'Aceptó línea en aclaración';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_ACLARACION' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(account,'clasificar',jsonb_build_object('linea',line->>'id','naturaleza','Costo','soporte','Invoice extranjera','detalle','Orden documentada','aclaracion',false));
 PERFORM public.banco_operar(account,'confirmar',data0);
 PERFORM public.banco_operar(account,'confirmar',data0);
 BEGIN
  PERFORM public.banco_operar(account,'confirmar',data0||jsonb_build_object('solicitud',gen_random_uuid()));
  RAISE EXCEPTION 'Reutilizó la partida';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_EXCESO' THEN RAISE; END IF; END;
 result:=public.banco_operar(account,'revisar',dates);
 SELECT value INTO STRICT line FROM jsonb_array_elements(result->'filas') WHERE value->>'referencia'='REM-1';
 IF jsonb_array_length(line->'vinculos')<>8 OR (SELECT sum((v->>'importe')::numeric) FROM jsonb_array_elements(line->'vinculos') v)<>96093
 THEN RAISE EXCEPTION 'Distribución incorrecta'; END IF;
 reversal:=jsonb_build_object('solicitud',gen_random_uuid(),'partidas',jsonb_build_array(
   jsonb_build_object('vinculo',line#>>'{vinculos,0,id}','motivo','Corrección del folio')));
 PERFORM public.banco_operar(account,'revertir',reversal);
 result:=public.banco_operar(account,'revisar',dates);
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(result->'filas') b WHERE jsonb_array_length(b->'vinculos')=7)
  OR (SELECT sum(cargo) FROM public.bbva_movimientos WHERE cuenta_bancaria_id=account)<>96093 THEN RAISE EXCEPTION 'Reverso incorrecto'; END IF;
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor) VALUES(vendor,org,'Prueba Asia','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(cat,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,estado_aprobacion,tipo_cambio_usd,justificacion_sin_vinculo)
 VALUES(bill,org,vendor,'Prueba Asia',cat,'TEST-101','EX-123','2026-10-03','2026-11-30','USD',100,0,100,'Vigente','aprobada',20,'Operación histórica antes del arranque de embarques');
 PERFORM public.invoice_documentar(bill,'{"pais":"CHN","identificacion":"TEST","beneficiario":"Empresa","transporte":"BL-900","fin_servicio":"2026-10-11","comprobante":"POD-1","remesa":"Swift de noviembre"}');
 result:=public.lp_source(org,'purchase',bill::text,'2026-10-01');
 IF result#>>'{invoiceReview,serviceEnd}' IS DISTINCT FROM '2026-10-11'
    OR result#>>'{invoiceReview,documentState}' IS DISTINCT FROM 'pending'
    OR result::text LIKE '%BL-900%' OR result::text LIKE '%Swift de noviembre%'
 THEN RAISE EXCEPTION 'El evento de compra no conserva el corte o expone referencias privadas'; END IF;
 IF public.invoice_documentar(bill)->>'fin_servicio' IS DISTINCT FROM '2026-10-11' THEN RAISE EXCEPTION 'Fecha de servicio incorrecta'; END IF;
 PERFORM set_config('request.jwt.claims','{}',true);
 BEGIN
  PERFORM public.banco_operar(account,'revisar',dates);RAISE EXCEPTION 'Sin sesión';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
