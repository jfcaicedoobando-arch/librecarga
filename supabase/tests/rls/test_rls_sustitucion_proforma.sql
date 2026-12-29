-- Sustitución de una conversión de proforma. Sólo datos sintéticos.
BEGIN;
-- Los cobros usan la fecha de negocio de México, incluso cuando en UTC ya es mañana.
SET LOCAL TIME ZONE 'America/Mexico_City';
\ir _helpers.sql

CREATE FUNCTION pg_temp.rechazar_cobro(factura uuid, divisa public.moneda) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.registrar_pago_factura_atomico(factura,CURRENT_DATE,10,divisa::text,
    CASE WHEN divisa='USD' THEN 18 ELSE 1 END,10,'03','COBRO BLOQUEADO',p_client_request_id=>gen_random_uuid());
  RAISE EXCEPTION 'Se cobró la factura original durante la sustitución';
EXCEPTION WHEN check_violation THEN
  IF SQLERRM NOT LIKE 'LC_PAGO_FACTURA_EN_SUSTITUCION:%' THEN RAISE; END IF;
END;
$$;

CREATE FUNCTION pg_temp.probar_sustitucion(secundaria boolean) RETURNS void
LANGUAGE plpgsql AS $regression$
DECLARE
  fx record;
  cliente uuid := gen_random_uuid();
  embarque uuid := gen_random_uuid();
  pf uuid := gen_random_uuid();
  original uuid := gen_random_uuid();
  otra uuid := gen_random_uuid();
  lector uuid := gen_random_uuid();
  borrador uuid;
  nueva uuid;
  moneda_original public.moneda := (CASE WHEN secundaria THEN 'USD' ELSE 'MXN' END)::public.moneda;
  pago uuid;
  destino uuid := gen_random_uuid();
  caso uuid;
  reasignado uuid;
  solicitud uuid := gen_random_uuid();
  indice text;
  respuesta jsonb;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('SUST214');
  INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,eur_mxn,origen)
    VALUES(CURRENT_DATE,18,20,'manual') ON CONFLICT(fecha) DO UPDATE SET usd_mxn=18;
  INSERT INTO auth.users(id,email) VALUES(lector,'sust214-viewer@test.local');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(fx.org_a,lector,'gerente_visor');
  INSERT INTO public.user_roles(user_id,role) VALUES(lector,'gerente_visor') ON CONFLICT (user_id) DO UPDATE SET role='gerente_visor';
  INSERT INTO public.clientes(id,organization_id,nombre,rfc,email)
    VALUES(cliente,fx.org_a,'Cliente 214','XAXX010101000','cliente214@test.local');
  INSERT INTO public.embarques(id,organization_id,cliente_id,cliente_nombre,expediente,modo,tipo,estado)
    VALUES(embarque,fx.org_a,cliente,'Cliente 214','ELIMP99214','Marítimo','Importación','En Tránsito');
  INSERT INTO public.proformas(id,organization_id,embarque_id,cliente_id,cliente_nombre,expediente,numero,
                               estado_proforma,estado_cliente,subtotal_mxn,iva_mxn,total_mxn)
    VALUES(pf,fx.org_a,embarque,cliente,'Cliente 214','ELIMP99214','PRO-214','facturada','aceptada',100,16,116);
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,embarque_id,proforma_id,numero,
                              expediente,fecha_vencimiento,moneda,tipo_cambio,estado,origen)
    VALUES(original,fx.org_a,cliente,'Cliente 214',embarque,pf,'FAC-214','ELIMP99214',CURRENT_DATE+30,
           moneda_original,1,'Borrador','conversion_proforma'),
          (otra,fx.org_a,cliente,'Cliente 214',embarque,NULL,'AJENA-214','ELIMP99214',CURRENT_DATE+30,
           'MXN',1,'Borrador','manual');
  -- Una línea moderna y una anterior al linaje por concepto.
  INSERT INTO public.conceptos_factura(organization_id,factura_id,descripcion,cantidad,precio_unitario,
                                        moneda,total,embarque_id,proforma_id_origen)
    VALUES(fx.org_a,original,'Concepto con origen',1,60,moneda_original,60,embarque,pf),
          (fx.org_a,original,'Histórico',1,40,moneda_original,40,embarque,NULL);
  INSERT INTO public.factura_embarques(organization_id,factura_id,embarque_id,activa)
    VALUES(fx.org_a,original,embarque,true);
  PERFORM pg_temp.as_service_role();
  UPDATE public.facturas SET estado='Emitida', uuid_fiscal=gen_random_uuid()::text WHERE id=original;
  PERFORM pg_temp.as_postgres();
  IF secundaria THEN
    UPDATE public.facturas SET proforma_id=pf,origen='conversion_proforma' WHERE id=otra;
    INSERT INTO public.conceptos_factura(organization_id,factura_id,descripcion,cantidad,precio_unitario,
                                          moneda,total,embarque_id,proforma_id_origen)
      VALUES(fx.org_a,otra,'Primaria MXN',1,50,'MXN',50,embarque,pf);
    PERFORM pg_temp.as_service_role();
    UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=otra;
    PERFORM pg_temp.as_postgres();
    UPDATE public.proformas SET factura_id=otra,factura_secundaria_id=original,
      subtotal_mxn=50,iva_mxn=8,total_mxn=58,subtotal_usd=100,iva_usd=16,total_usd=116 WHERE id=pf;
  END IF;

  -- Dar un sustituye_a arbitrario no puede eximir de la unicidad original.
  BEGIN
    INSERT INTO public.facturas(organization_id,cliente_id,cliente_nombre,numero,fecha_vencimiento,
                                moneda,proforma_id,sustituye_a)
      VALUES(fx.org_a,cliente,'Cliente 214','FALSA-214',CURRENT_DATE+30,moneda_original,pf,otra);
    RAISE EXCEPTION 'Duplicado de conversión aceptado';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS indice = CONSTRAINT_NAME;
    PERFORM pg_temp.assert(indice='uq_facturas_proforma_moneda_viva','Índice de conversión intacto');
  END;
  PERFORM pg_temp.as_user(fx.admin_b);
  BEGIN
    PERFORM public.duplicar_factura_para_sustitucion(original);
    RAISE EXCEPTION 'Acceso entre organizaciones';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(lector);
  BEGIN
    PERFORM public.duplicar_factura_para_sustitucion(original);
    RAISE EXCEPTION 'Un lector pudo sustituir una factura';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_a);
  pago := (public.registrar_pago_factura_atomico(original,CURRENT_DATE,CASE WHEN secundaria THEN 180 ELSE 10 END,
    'MXN',CASE WHEN secundaria THEN 18 ELSE 1 END,10,'03','COBRO ORIGINAL',p_client_request_id=>gen_random_uuid())->>'pago_id')::uuid;
  BEGIN
    PERFORM public.duplicar_factura_para_sustitucion(original);
    RAISE EXCEPTION 'La sustitución directa dejó atrás el cobro';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_FAC_SUSTITUCION_CON_PAGOS:%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.cerrar_cancelacion_factura_facturapi(original,otra,'01');
    RAISE EXCEPTION 'Se cerró una sustitución con cobros sin un caso de refacturación';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_FAC_SUSTITUCION_CON_PAGOS:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.assert((SELECT saldo=106 AND pagado=10 FROM public.cobranza_listado(cliente,moneda_original::text)
    WHERE id=original) AND (SELECT CASE WHEN secundaria THEN factura_secundaria_id=original AND factura_id=otra
    ELSE factura_id=original END FROM public.proformas WHERE id=pf),'El cobro conserva el saldo y ambas asociaciones');
  IF NOT secundaria THEN
    -- El asistente reasigna explícitamente el pago después del cierre. Probarlo
    -- en una subtransacción para continuar con el mismo original sin duplicarlo.
    BEGIN
      PERFORM pg_temp.as_postgres();
      INSERT INTO public.clientes(id,organization_id,nombre,rfc,regimen_fiscal,codigo_postal,email)
        VALUES(destino,fx.org_a,'Destino QA','AIMA780113AB7','612','01010','destino215@test.local');
      PERFORM pg_temp.as_user(fx.admin_a);
      caso := public.abrir_caso_refacturacion(original,destino,'01','Reasignar el cobro al receptor correcto');
      nueva := public.duplicar_factura_para_refacturacion(caso);
      PERFORM pg_temp.as_postgres();
      PERFORM pg_temp.as_service_role();
      UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=nueva;
      PERFORM public.cerrar_cancelacion_factura_facturapi(original,nueva,'01');
      PERFORM pg_temp.assert((SELECT factura_id=original AND deleted_at IS NULL FROM public.pagos_factura WHERE id=pago)
        AND (SELECT factura_id=nueva FROM public.proformas WHERE id=pf),'El cierre no mueve dinero automáticamente');
      PERFORM pg_temp.as_postgres();
      PERFORM pg_temp.as_user(fx.admin_a);
      reasignado := public.reasignar_pago_factura(pago,nueva,caso,'Cliente 214');
      PERFORM pg_temp.assert((SELECT count(*)=1 AND bool_and(id=reasignado AND factura_id=nueva AND monto_aplicado_factura=10)
        FROM public.pagos_factura WHERE factura_id IN (original,nueva) AND deleted_at IS NULL)
        AND public.saldo_factura(nueva)=106,'Una sola aplicación de la misma cantidad en el nuevo receptor');
      RAISE EXCEPTION 'Fin del caso de refacturación' USING ERRCODE='LT215';
    EXCEPTION WHEN SQLSTATE 'LT215' THEN NULL;
    END;
  END IF;
  PERFORM public.eliminar_pago_cliente(pago,'Reversión del cobro original sintético');
  PERFORM pg_temp.assert(public.saldo_factura(original)=116,'La baja lógica habilita la sustitución sin perder saldo');
  borrador := public.duplicar_factura_para_sustitucion(original);
  PERFORM pg_temp.rechazar_cobro(original,moneda_original);
  PERFORM pg_temp.assert((SELECT (CASE WHEN secundaria THEN factura_secundaria_id ELSE factura_id END)=original
    AND estado_proforma='facturada'
    FROM public.proformas WHERE id=pf),'El borrador no ocupa el lugar de la original');
  BEGIN
    PERFORM public.duplicar_factura_para_sustitucion(original);
    RAISE EXCEPTION 'Segundo borrador aceptado';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'factura_ya_sustituida' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.cerrar_cancelacion_factura_facturapi(original,borrador,'01');
    RAISE EXCEPTION 'Un borrador sin timbre no sustituye el CFDI';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'LC_SUSTITUCION_CFDI_NO_VIGENTE' THEN RAISE; END IF;
  END;
  PERFORM public.eliminar_factura_borrador(borrador);
  nueva := public.duplicar_factura_para_sustitucion(original);
  PERFORM pg_temp.assert(nueva<>borrador AND (SELECT estado='Borrador' AND proforma_id IS NULL
    AND sustituye_a=original AND uuid_fiscal IS NULL AND moneda=moneda_original AND total=116
    FROM public.facturas WHERE id=nueva),'Reintento sin duplicar cabecera ni copiar UUID');
  PERFORM pg_temp.assert((SELECT count(*)=2 AND count(*) FILTER (WHERE proforma_id_origen=pf)=2
    AND sum(total)=100 FROM public.conceptos_factura WHERE factura_id=nueva),'Importes y origen por concepto');
  PERFORM pg_temp.as_postgres();
  BEGIN
    INSERT INTO public.facturas(organization_id,cliente_id,cliente_nombre,numero,fecha_vencimiento,moneda,sustituye_a)
      VALUES(fx.org_a,cliente,'Cliente 214','SEGUNDA-214',CURRENT_DATE+30,'MXN',original);
    RAISE EXCEPTION 'Segunda sustituta aceptada';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS indice = CONSTRAINT_NAME;
    PERFORM pg_temp.assert(indice='uq_facturas_sustituye_a_viva','Índice de sustitución intacto');
  END;
  PERFORM pg_temp.as_service_role();
  UPDATE public.facturas SET estado='Emitida', uuid_fiscal=gen_random_uuid()::text WHERE id=nueva;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_a);
  PERFORM pg_temp.rechazar_cobro(original,moneda_original);
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_service_role();
  BEGIN
    PERFORM public.cerrar_cancelacion_factura_facturapi(original,otra,'01');
    RAISE EXCEPTION 'CFDI ajeno aceptado';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'LC_SUSTITUCION_CFDI_NO_VIGENTE' THEN RAISE; END IF;
  END;
  respuesta := public.cerrar_cancelacion_factura_facturapi(original,nueva,'01');
  PERFORM pg_temp.assert(respuesta->>'estado'='Sustituida' AND (SELECT
    (CASE WHEN secundaria THEN factura_secundaria_id=nueva AND factura_id=otra ELSE factura_id=nueva END)
    AND estado_proforma='facturada' FROM public.proformas WHERE id=pf),'El cierre transfiere el vínculo');
  PERFORM pg_temp.assert((SELECT proforma_id=pf AND sustituida_por=nueva AND estado='Sustituida'
    FROM public.facturas WHERE id=original),'Origen histórico intacto');
  PERFORM pg_temp.assert((SELECT count(*)=1 AND bool_and(factura_id=nueva)
    FROM public.factura_embarques WHERE embarque_id=embarque AND activa),'Sólo queda el vínculo operativo nuevo');
  respuesta := public.cerrar_cancelacion_factura_facturapi(original,nueva,'01');
  PERFORM pg_temp.assert((respuesta->>'ya_cerrada')::boolean,'Acuse repetido idempotente');
  PERFORM pg_temp.assert((SELECT sum(venta_doc)=100 AND sum(venta_mxn)=CASE WHEN secundaria THEN 1800 ELSE 100 END
    FROM public._venta_facturada_por_embarque(fx.org_a)
    WHERE embarque_id=embarque AND moneda=moneda_original::text),'Venta única en la moneda de origen y en pesos');
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_a);
  PERFORM pg_temp.assert((SELECT count(*)=1 AND bool_and(id=nueva AND total=116 AND saldo=116)
    FROM public.cobranza_listado(cliente,moneda_original::text)),'Sólo entra la sustituta a cartera');
  IF secundaria THEN
    pago := (public.registrar_pago_factura_atomico(nueva,CURRENT_DATE,180,'MXN',18,10,'03',
      'COBRO-214',p_client_request_id=>solicitud)->>'pago_id')::uuid;
    PERFORM pg_temp.assert((public.registrar_pago_factura_atomico(nueva,CURRENT_DATE,180,'MXN',18,10,'03',
      'COBRO-214',p_client_request_id=>solicitud)->>'pago_id')::uuid=pago,'El reintento conserva el pago');
    PERFORM pg_temp.assert((SELECT count(*)=1 AND bool_and(id=nueva AND total=116 AND pagado=10 AND saldo=106)
      FROM public.cobranza_listado(cliente,'USD')),'El cobro se aplica en USD');
    PERFORM pg_temp.assert((SELECT count(*)=1 AND bool_and(id=otra AND total=58 AND pagado=0 AND saldo=58)
      FROM public.cobranza_listado(cliente,'MXN')),'La factura en pesos conserva su saldo');
    PERFORM public.eliminar_pago_cliente(pago,'Reversión de cobro sintético 214');
    PERFORM pg_temp.assert(public.saldo_factura(nueva)=116,'La reversión conserva la moneda de la sustituta');
  END IF;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_service_role();
  PERFORM public.cerrar_cancelacion_factura_facturapi(nueva,NULL,'02');
  PERFORM pg_temp.assert((SELECT CASE WHEN secundaria THEN factura_id=otra AND factura_secundaria_id IS NULL
    AND estado_proforma='facturada' ELSE factura_id IS NULL AND estado_proforma='pendiente' END
    FROM public.proformas WHERE id=pf),'Sólo se libera la proforma cuando no queda otra moneda activa');
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.as_user(fx.admin_a);
  BEGIN
    PERFORM public.duplicar_factura_para_sustitucion(original);
    RAISE EXCEPTION 'Se reabrió la original sustituida';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'factura_no_sustituible' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
END;
$regression$;
SAVEPOINT escenario;
SELECT pg_temp.probar_sustitucion(false);
ROLLBACK TO SAVEPOINT escenario;
SELECT pg_temp.probar_sustitucion(true);
ROLLBACK;
