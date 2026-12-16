BEGIN;
\i supabase/tests/rls/_helpers.sql
SET LOCAL plpgsql.check_asserts = on;
DO $case$
DECLARE
 ctx record; bank uuid:=gen_random_uuid(); alt uuid:=gen_random_uuid(); prv uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); d date:=public.fecha_negocio_mx(); a public.anticipos_proveedor; ap public.anticipos_aplicaciones; j jsonb; k jsonb; rid uuid:=gen_random_uuid(); m uuid; f2 uuid:=gen_random_uuid(); l uuid; segundo uuid;
BEGIN
 select * into strict ctx from pg_temp.seed_org_pair('T185');
 insert into public.proveedores(id,organization_id,nombre,categoria,subtipo_gasto) values(prv,ctx.org_a,'Mensajeria Norte Demo','GastoOperativo','Otros');
 insert into public.presupuesto_categorias(id,organization_id,nombre) values(cat,ctx.org_a,'Servicios ficticios');
 insert into public.cuentas_bancarias(id,organization_id,alias,moneda,saldo_inicial,fecha_saldo_inicial) values(bank,ctx.org_a,'Banco Uno','MXN',1000,d-10),(alt,ctx.org_a,'Banco Dos','MXN',200,d-2);
 insert into public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,fecha_emision,moneda,subtotal,total,estado,estado_aprobacion,fecha_programada_pago)
 values(f,ctx.org_a,prv,cat,'G-DEMO',d-20,'MXN',100,100,'Vigente','aprobada',d-1);
 insert into public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,fecha_emision,moneda,subtotal,total,estado,estado_aprobacion)
 values(f2,ctx.org_a,prv,cat,'G-DEMO-2',d-20,'MXN',200,200,'Vigente','aprobada');
 perform pg_temp.as_user(ctx.admin_a);
  BEGIN
    -- FIN-01. El remanente devuelto no admite una reversión huérfana.
    a := public.registrar_anticipo_proveedor(prv,80,'MXN',d-3,null,'Transferencia','ANT',bank);
    ap := public.aplicar_anticipo_a_factura(a.id,f,25,d-2,gen_random_uuid());
    a := public.devolver_anticipo_proveedor(a.id,55,d,bank,'DEV','Devolución remanente');
    BEGIN
      PERFORM public.eliminar_pago_proveedor(ap.pago_proveedor_id,'Reversa de prueba');
      RAISE EXCEPTION 'Se esperaba LC_ANTICIPO_DEVOLUCION_REGISTRADA';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_ANTICIPO_DEVOLUCION_REGISTRADA:%' THEN RAISE; END IF;
    END;
    ASSERT public.saldo_cuenta_bancaria(bank) = 975;
    ASSERT (public.saldo_factura_proveedor(f)->>'saldo')::numeric = 75;
    RAISE EXCEPTION 'deshacer escenario' USING ERRCODE = 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
  BEGIN
    -- TES-01. Revertir el abono sólo si los fondos siguen disponibles.
    m := public.registrar_traspaso_bancario(bank,alt,d,300,1,0,'QA','',gen_random_uuid());
    segundo := public.registrar_traspaso_bancario(alt,bank,d,400,1,0,'QA','',gen_random_uuid());
    BEGIN
      PERFORM public.cancelar_traspaso_bancario(m,'Sin saldo suficiente');
      RAISE EXCEPTION 'Se esperaba LC_CUENTA_SALDO_INSUFICIENTE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%' THEN RAISE; END IF;
    END;
    ASSERT public.saldo_cuenta_bancaria(alt) = 100 AND public.saldo_cuenta_bancaria(bank) = 1100;
    PERFORM public.cancelar_traspaso_bancario(segundo,'Reversión en orden');
    PERFORM public.cancelar_traspaso_bancario(m,'Reversión en orden');
    ASSERT public.saldo_cuenta_bancaria(alt) = 200 AND public.saldo_cuenta_bancaria(bank) = 1000;
    RAISE EXCEPTION 'deshacer escenario' USING ERRCODE = 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
  BEGIN
    -- CXP-01 y TES2-01. Validar el contenido y el cambio neto al editar.
    j := public.registrar_pago_proveedor_atomico(f,d-1,40,'MXN','Transferencia','OP',bank,'',null,null,rid);
    m := (j->>'pago_id')::uuid;
    k := public.registrar_pago_proveedor_atomico(f,d-1,40,'MXN','Transferencia','OP',bank,'',null,null,rid);
    ASSERT k->>'pago_id' = m::text AND (k->>'reintento')::boolean;
    BEGIN
      PERFORM public.registrar_pago_proveedor_atomico(f2,d-1,40,'MXN','Transferencia','OP',bank,'',null,null,rid);
      RAISE EXCEPTION 'Se esperaba LC_PAGO_INTENTO_DISTINTO';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_PAGO_INTENTO_DISTINTO:%' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.registrar_pago_proveedor_atomico(f,d-1,41,'MXN','Transferencia','OP',bank,'',null,null,rid);
      RAISE EXCEPTION 'Se esperaba LC_PAGO_INTENTO_DISTINTO';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_PAGO_INTENTO_DISTINTO:%' THEN RAISE; END IF;
    END;
    PERFORM public.registrar_anticipo_proveedor(prv,950,'MXN',d-1,null,'Transferencia','ACT',bank);
    PERFORM public.registrar_anticipo_proveedor(prv,180,'MXN',d-1,null,'Transferencia','ACT',alt);
    BEGIN
      PERFORM public.actualizar_pago_proveedor_atomico(m,d,90,'MXN',1,'Transferencia','EDITADO',bank,'',null,(select updated_at from pagos_proveedor where id=m));
      RAISE EXCEPTION 'Se esperaba LC_CUENTA_SALDO_INSUFICIENTE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.actualizar_pago_proveedor_atomico(m,d,90,'MXN',1,'Transferencia','EDITADO',alt,'',null,(select updated_at from pagos_proveedor where id=m));
      RAISE EXCEPTION 'Se esperaba LC_CUENTA_SALDO_INSUFICIENTE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%' THEN RAISE; END IF;
    END;
    ASSERT public.saldo_cuenta_bancaria(bank) = 10 AND public.saldo_cuenta_bancaria(alt) = 20;
    PERFORM public.actualizar_pago_proveedor_atomico(m,d,50,'MXN',1,'Transferencia','EDITADO',bank,'',null,(select updated_at from pagos_proveedor where id=m));
    ASSERT public.saldo_cuenta_bancaria(bank) = 0;
    RAISE EXCEPTION 'deshacer escenario' USING ERRCODE = 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
  BEGIN
    -- El lote debe validar el reparto y la cuenta, incluso si el total coincide.
    j := jsonb_build_object('proveedor_id',prv,'fecha_pago',d-1,'moneda','MXN','importe_recibido',230,
      'cuenta_bancaria_id',alt,'request_id',rid,'metodo_pago','Transferencia','referencia','PRUEBA',
      'renglones',jsonb_build_array(jsonb_build_object('factura_id',f,'monto',80),
                                    jsonb_build_object('factura_id',f2,'monto',150)));
    BEGIN
      PERFORM public.registrar_pago_proveedor_lote(j);
      RAISE EXCEPTION 'Se esperaba LC_CUENTA_SALDO_INSUFICIENTE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%' THEN RAISE; END IF;
    END;
    ASSERT public.saldo_cuenta_bancaria(alt) = 200;
    j := jsonb_set(jsonb_set(j,'{importe_recibido}','120'),'{renglones,1,monto}','40');
    l := public.registrar_pago_proveedor_lote(j);
    ASSERT l = public.registrar_pago_proveedor_lote(j);
    k := jsonb_set(jsonb_set(j,'{renglones,0,monto}','40'),'{renglones,1,monto}','80');
    BEGIN
      PERFORM public.registrar_pago_proveedor_lote(k);
      RAISE EXCEPTION 'Se esperaba LC_PAGO_INTENTO_DISTINTO';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_PAGO_INTENTO_DISTINTO:%' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.registrar_pago_proveedor_lote(jsonb_set(j,'{cuenta_bancaria_id}',to_jsonb(bank)));
      RAISE EXCEPTION 'Se esperaba LC_PAGO_INTENTO_DISTINTO';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_PAGO_INTENTO_DISTINTO:%' THEN RAISE; END IF;
    END;
    ASSERT public.saldo_cuenta_bancaria(alt) = 80;
    RAISE EXCEPTION 'deshacer escenario' USING ERRCODE = 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
  BEGIN
    -- TES2-02. La fecha anterior al corte no consume el saldo de hoy.
    PERFORM public.registrar_anticipo_proveedor(prv,950,'MXN',d-4,null,'Transferencia','ACT',bank);
    BEGIN
      PERFORM public.registrar_anticipo_proveedor(prv,85,'MXN',d-1,null,'Transferencia','ANT',bank);
      RAISE EXCEPTION 'Se esperaba LC_CUENTA_SALDO_INSUFICIENTE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.ejecutar_pago_programado_revisado(f,bank,d,85,'Transferencia','PG',rid,1,'MXN');
      RAISE EXCEPTION 'Se esperaba LC_CUENTA_SALDO_INSUFICIENTE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'LC_CUENTA_SALDO_INSUFICIENTE:%' THEN RAISE; END IF;
    END;
    j := public.ejecutar_pago_programado_revisado(f,bank,d-11,85,'Transferencia','PG',rid,1,'MXN');
    ASSERT (j->>'saldo_cuenta_restante')::numeric = 50 AND public.saldo_cuenta_bancaria(bank) = 50;
    ASSERT (public.saldo_factura_proveedor(f)->>'saldo')::numeric = 15;
    RAISE EXCEPTION 'deshacer escenario' USING ERRCODE = 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
  BEGIN
    -- TES2-03. Conservar el centavo contable sin incluirlo en el vencido.
    j := public.ejecutar_pago_programado_revisado(f,bank,d,99.99,'Transferencia','PG',rid,1,'MXN');
    ASSERT (j->>'saldo_cuenta_restante')::numeric = 900.01;
    ASSERT (SELECT estado = 'Pagada' FROM public.proveedor_facturas WHERE id=f);
    ASSERT (SELECT saldo_total FROM public.cxp_aging_proveedores(ctx.org_a,d) WHERE proveedor_id=prv) = 200;
    ASSERT (public.saldo_factura_proveedor(f)->>'saldo')::numeric = 0.01;
    RAISE EXCEPTION 'deshacer escenario' USING ERRCODE = 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
END $case$;
ROLLBACK;
