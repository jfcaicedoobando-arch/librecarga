-- OP116-005. Un solo lote de un cliente, con dos etiquetas históricas iguales.
BEGIN;
\i supabase/tests/rls/_helpers.sql
DO $portal$
DECLARE
  fx record; u uuid := gen_random_uuid(); cli uuid; fac uuid; liquidada uuid; r record;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('OP116-PORTAL');
  PERFORM pg_temp.seed_auth_user(u);
  INSERT INTO public.user_roles(user_id, role) VALUES(u,'cliente');
  INSERT INTO public.clientes(organization_id,nombre,email)
    VALUES(fx.org_a,'Cliente de prueba','op116-portal@test.invalid') RETURNING id INTO cli;
  INSERT INTO public.client_users(cliente_id,user_id,organization_id) VALUES(cli,u,fx.org_a);
  INSERT INTO public.facturas(organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,
    moneda,tipo_cambio,subtotal,iva,total,estado,uuid_fiscal,timbrado_en)
    VALUES(fx.org_a,cli,'Cliente de prueba','OP116-ANTERIOR',public.fecha_negocio_mx(),public.fecha_negocio_mx()+30,
      'MXN',1,1000,0,1000,'Pagada',gen_random_uuid()::text,now()) RETURNING id INTO fac;
  INSERT INTO public.facturas(organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,
    moneda,tipo_cambio,subtotal,iva,total,estado,uuid_fiscal,timbrado_en)
    VALUES(fx.org_a,cli,'Cliente de prueba','OP116-CURRENT',public.fecha_negocio_mx(),public.fecha_negocio_mx()+30,
      'MXN',1,1000,0,1000,'Emitida',gen_random_uuid()::text,now()) RETURNING id INTO liquidada;
  INSERT INTO public.pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,referencia)
    VALUES(fx.org_a,liquidada,public.fecha_negocio_mx(),1000,'MXN',1,1000,'03','OP116-CURRENT');
  PERFORM pg_temp.as_user(u);
  SELECT count(*) AS n, count(*) FILTER (WHERE factura_id=fac AND saldo=1000 AND pagado=0) AS abiertas,
    count(*) FILTER (WHERE factura_id=liquidada AND saldo=0 AND pagado=1000) AS cerradas
    INTO r FROM public.portal_saldos_facturas_pagadas(ARRAY[fac,liquidada,fac]);
  PERFORM pg_temp.assert(r.n=2 AND r.abiertas=1 AND r.cerradas=1,'OP116-005: lista y saldo individual');
  BEGIN
    PERFORM public.portal_saldos_facturas_pagadas(array_fill(fac,ARRAY[201]));
    RAISE EXCEPTION 'Faltó el límite del lote';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM NOT LIKE 'LC_PORTAL_LOTE_EXCEDIDO:%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'RESULTADO OP116-005 cliente autorizado: saldo histórico 1000 y saldo pagado 0, sin duplicados';
END $portal$;
ROLLBACK;
