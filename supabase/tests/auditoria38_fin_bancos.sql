-- FIN-01, FIN-02 y FIN-08: confirmación de extractos, conciliación y baja de REP.
BEGIN;
\i supabase/tests/rls/_helpers.sql
\i supabase/tests/_audit40_importacion_fixture.sql
DO $test$
DECLARE
  orgs record;
  cuenta uuid := gen_random_uuid();
  cliente uuid;
  proveedor uuid;
  lote_c uuid;
  lote_p uuid;
  pago uuid;
  mov_vacio uuid;
  fila_vacia jsonb;
  mov uuid;
  fila jsonb;
  respuesta jsonb;
  antes numeric;
  ref_banco text;
  historica boolean;
BEGIN
  SELECT * INTO STRICT orgs FROM pg_temp.seed_org_pair('audit38-f');
  INSERT INTO public.cuentas_bancarias(id, organization_id, alias, moneda, saldo_inicial, fecha_saldo_inicial)
    VALUES(cuenta, orgs.org_a, 'Banco FIN', 'MXN', 0, public.fecha_negocio_mx()-10);
  INSERT INTO public.clientes(organization_id,nombre,email) VALUES(orgs.org_a,'Cliente FIN','cliente@fin.invalid') RETURNING id INTO cliente;
  INSERT INTO public.proveedores(organization_id,nombre,categoria,subtipo_gasto)
    VALUES(orgs.org_a,'Proveedor FIN','GastoOperativo','Otros') RETURNING id INTO proveedor;
  INSERT INTO public.pagos_factura_lote(organization_id,cliente_id,moneda,monto_total,referencia,cuenta_bancaria_id)
    VALUES(orgs.org_a,cliente,'MXN',300,'LOTE-C',cuenta) RETURNING id INTO lote_c;
  INSERT INTO public.pagos_proveedor_lote(organization_id,proveedor_id,moneda,monto_total,referencia,cuenta_bancaria_id)
    VALUES(orgs.org_a,proveedor,'MXN',250,'LOTE-P',cuenta) RETURNING id INTO lote_p;
  INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,cargo,abono,hash_dedupe,pago_factura_lote_id,referencia,estado_conciliacion)
    VALUES(orgs.org_a,cuenta,public.fecha_negocio_mx(),0,300,'cobro-lote-'||lote_c,lote_c,'LOTE-C','Conciliado') RETURNING id INTO mov;
  PERFORM pg_temp.as_user(orgs.admin_a);
  fila := pg_temp.audit40_fila(mov,'extracto-lote-C');
  fila := fila || jsonb_build_object('referencia','LOTE-C','espejo_revisado_huella',(fila->'espejo_revisado_huella')||
    jsonb_build_object('pago_factura_lote_id',lote_c,'referencia','LOTE-C'));
  respuesta := public.absorber_espejos_importacion(cuenta,jsonb_build_array(fila));
  PERFORM pg_temp.assert((respuesta->>'absorbidos')::int=1 AND EXISTS(SELECT 1 FROM public.bbva_movimientos WHERE id=mov
    AND origen='estado_cuenta' AND pago_factura_lote_id=lote_c AND abono=300),'FIN-01: falta absorción del lote cliente');
  respuesta := public.absorber_espejos_importacion(cuenta,jsonb_build_array(fila));
  PERFORM pg_temp.assert((respuesta->>'absorbidos')::int=0,'FIN-01: el reintento del extracto consumió otro movimiento');

  PERFORM pg_temp.as_postgres();
  INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,cargo,abono,hash_dedupe,pago_proveedor_lote_id,referencia,estado_conciliacion)
    VALUES(orgs.org_a,cuenta,public.fecha_negocio_mx(),250,0,'lote-'||lote_p,lote_p,'LOTE-P','Conciliado') RETURNING id INTO mov;
  PERFORM pg_temp.as_user(orgs.admin_a);
  fila := pg_temp.audit40_fila(mov,'extracto-lote-P');
  fila := fila || jsonb_build_object('referencia','LOTE-P','espejo_revisado_huella',(fila->'espejo_revisado_huella')||
    jsonb_build_object('pago_proveedor_lote_id',lote_p,'estado_conciliacion','Conciliado','referencia','LOTE-P'));
  FOR i IN 1..2 LOOP
    respuesta := public.absorber_espejos_importacion(cuenta,jsonb_build_array(fila));
    PERFORM pg_temp.assert(respuesta->'egresos_duplicados'='["extracto-lote-P"]'::jsonb,'FIN-01: se insertaría un segundo cargo');
  END LOOP;
  PERFORM pg_temp.assert(public.saldo_cuenta_bancaria(cuenta)=50,'FIN-01: un cargo y un abono deben sumar 50');
  FOREACH historica IN ARRAY ARRAY[false,true] LOOP
    ref_banco := CASE WHEN historica THEN 'SPEI-HIST' ELSE 'SPEI-NUEVA' END;
    mov := pg_temp.audit40_espejo(orgs.org_a,cuenta,100,public.fecha_negocio_mx());
    UPDATE public.bbva_movimientos SET referencia=ref_banco WHERE id=mov;
    SELECT pago_factura_id INTO STRICT pago FROM public.bbva_movimientos WHERE id=mov;
    fila := pg_temp.audit40_fila(mov,'extracto-'||ref_banco);
    fila := fila || jsonb_build_object('referencia',ref_banco,'espejo_revisado_huella',(fila->'espejo_revisado_huella')||jsonb_build_object('referencia',ref_banco));
    respuesta := public.absorber_espejos_importacion(cuenta,jsonb_build_array(
      jsonb_set(fila-'espejo_revisado_huella','{referencia}','"OTRA"') || jsonb_build_object('hash_dedupe','otro-'||ref_banco,'espejo_revisado_id',null),fila));
    PERFORM pg_temp.assert((respuesta->>'absorbidos')::int=1 AND EXISTS(SELECT 1 FROM public.bbva_movimientos m
      WHERE m.id=mov AND m.hash_dedupe=fila->>'hash_dedupe' AND m.origen='estado_cuenta'),'FIN-02: la referencia exacta perdió el vínculo');
    IF historica THEN
      PERFORM pg_temp.as_postgres();
      UPDATE public.bbva_movimientos SET origen='sistema' WHERE id=mov;
      PERFORM pg_temp.as_user(orgs.admin_a);
    END IF;
    antes := public.saldo_cuenta_bancaria(cuenta);
    UPDATE public.pagos_factura SET estado_rep='Cancelado',rep_cancelado_en=now() WHERE id=pago;
    PERFORM pg_temp.assert(public.saldo_cuenta_bancaria(cuenta)=antes AND EXISTS(SELECT 1 FROM public.bbva_movimientos
      WHERE id=mov AND deleted_at IS NULL AND estado_conciliacion='Pendiente' AND pago_factura_id IS NULL AND origen='estado_cuenta'),
      'FIN-08: cancelar el REP debe conservar el depósito del extracto');
  END LOOP;
  mov_vacio := pg_temp.audit40_espejo(orgs.org_a,cuenta,333,public.fecha_negocio_mx());
  mov := pg_temp.audit40_espejo(orgs.org_a,cuenta,333,public.fecha_negocio_mx());
  UPDATE public.bbva_movimientos SET referencia='SPEI-CONOCIDA' WHERE id=mov;
  fila_vacia := pg_temp.audit40_fila(mov_vacio,'extracto-sin-ref') || jsonb_build_object('referencia','');
  fila := pg_temp.audit40_fila(mov,'extracto-con-ref') || jsonb_build_object('referencia','SPEI-CONOCIDA');
  respuesta := public.absorber_espejos_importacion(cuenta,jsonb_build_array(fila_vacia,fila));
  PERFORM pg_temp.assert((respuesta->>'absorbidos')::int=2 AND EXISTS(SELECT 1 FROM public.bbva_movimientos
    WHERE id=mov AND hash_dedupe='extracto-con-ref'),'FIN-02: un depósito sin referencia consumió la coincidencia exacta');
  mov := pg_temp.audit40_espejo(orgs.org_a,cuenta,202,public.fecha_negocio_mx());
  SELECT pago_factura_id INTO STRICT pago FROM public.bbva_movimientos WHERE id=mov;
  UPDATE public.pagos_factura SET estado_rep='Cancelado',rep_cancelado_en=now() WHERE id=pago;
  PERFORM pg_temp.assert(NOT EXISTS(SELECT 1 FROM public.bbva_movimientos WHERE id=mov AND deleted_at IS NULL),'FIN-08: un espejo puro sí se retira');
  PERFORM pg_temp.as_postgres();
END
$test$;
ROLLBACK;
