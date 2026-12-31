-- Cinco cobros de prueba con fechas fijas y distintos escenarios de extracto.
-- La tolerancia se mide por REP frente al depósito, nunca entre dos REP.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
DECLARE
  empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
  cuenta uuid:=gen_random_uuid(); centro date:=public.fecha_negocio_mx()-7;
  factura uuid; pago uuid; monto numeric; total numeric:=0; pagos_originales jsonb;
  caso record; documento uuid; linea uuid; pdf bytea; huella_pdf text;
  partidas jsonb; anexo jsonb; solicitud jsonb; vista jsonb; acuse jsonb;
BEGIN
  IF EXISTS (SELECT FROM pg_proc p WHERE p.oid='public._ag09_extracto_rep(public.banco_evidencias,jsonb,jsonb)'::regprocedure
    AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE')
       OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
  THEN RAISE EXCEPTION 'El auxiliar de cotejo debe permanecer privado'; END IF;
  INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Laboratorio de remesas');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'contador');
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,empresa,'Prueba','qa@example.test');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
    VALUES(cuenta,empresa,'Prueba','BBVA','MXN',0,centro-30,true);
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
    VALUES(empresa,'AAA010101AAA',centro-15,'paused',true,'prueba','clave-sintetica');
  FOR i IN -2..2 LOOP
    factura:=gen_random_uuid(); pago:=gen_random_uuid(); monto:=(i+3)*100+0.01; total:=total+monto;
    INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
      metodo_pago,fecha_emision,fecha_vencimiento,estado)
      VALUES(factura,empresa,cliente,'Prueba','QA-'||(i+3),monto,0,monto,'MXN','PPD',centro-4,centro+30,'Borrador');
    INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
      VALUES(factura,empresa,'Prueba',1,monto,monto,'MXN');
    UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=factura;
    INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
      monto_aplicado_factura,forma_pago,cuenta_bancaria_id,referencia)
      VALUES(pago,empresa,factura,centro+i,monto,'MXN',1,monto,'03',cuenta,'QA');
    INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,
      referencia,abono,pago_factura_id,origen)
      VALUES(empresa,cuenta,centro+i,'qa-'||pago,'Cobro de prueba','QA',monto,pago,'sistema');
    UPDATE public.pagos_factura SET estado_rep='Timbrado',serie_rep='P',folio_rep=i+3,uuid_rep=gen_random_uuid()::text,
      timbrado_rep_en=now() WHERE id=pago;
  END LOOP;
  SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) INTO pagos_originales FROM public.pagos_factura p WHERE p.organization_id=empresa;

  FOR caso IN SELECT * FROM (VALUES
      (1,'REP a +3 días',centro-1,total,true,false),
      (2,'REP a -3 días',centro+1,total,true,false),
      (3,'Falta un centavo',centro,total-0.01,true,false),
      (4,'Aviso convencional',centro,total,false,false),
      (5,'Extracto exacto',centro,total,true,true)
    ) AS escenarios(orden,titulo,dia,importe,extracto,permitido) ORDER BY orden
  LOOP
    -- Revertir cada escenario antes de probar otro extracto sobre las mismas fechas.
    BEGIN
      documento:=gen_random_uuid(); linea:=gen_random_uuid();
      pdf:=convert_to('%PDF-1.7 extracto sintético '||documento||' %%EOF','UTF8');
      huella_pdf:=encode(sha256(pdf),'hex');
      INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
        VALUES(cuenta,huella_pdf,pdf,'qa.pdf',actor);
      INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
        VALUES(documento,empresa,cuenta,huella_pdf,'MXN',caso.dia,caso.dia,'prueba','AAA010101AAA',
          sha256(convert_to('clave-sintetica','UTF8')),1,1);
      INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
        archivo,huella,ocurrencia,autor,origen)
        VALUES(linea,empresa,cuenta,'MXN',caso.dia,'QA','Abono',caso.importe,'qa.pdf',linea::text,1,actor,huella_pdf);
      INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
        VALUES(documento,1,'manual','verified',jsonb_build_object('opening',0,'closing',caso.importe,'credits',caso.importe,
          'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(jsonb_build_object(
          'id',linea,'date',caso.dia,'amount',caso.importe))),actor,now());
      -- Aunque se recorte una partida para cuadrar la suma, debe exigirse el monto íntegro del REP.
      SELECT jsonb_agg(jsonb_build_object('linea',linea,'movimiento',m.id,
          'importe',m.abono+CASE WHEN m.fecha=centro THEN caso.importe-total ELSE 0 END,
          'motivo','Cotejo de laboratorio','version',m.xmin::text,'versionLinea',public.banco_version_linea(e),
          'versionSaldo',public.banco_version_saldo(m,0)) ORDER BY m.fecha)
        INTO partidas FROM public.bbva_movimientos m JOIN public.banco_evidencias e ON e.id=linea
        WHERE m.cuenta_bancaria_id=cuenta;
      anexo:=jsonb_build_object('versionLinea',partidas#>>'{0,versionLinea}','version',1,
        'motivo',CASE WHEN caso.extracto THEN '[Extracto bancario + REP] ' ELSE '' END||caso.titulo,
        'archivo',encode(pdf,'base64'),'partidas',partidas);
      solicitud:=jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),'partidas',partidas);
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
      SET LOCAL ROLE authenticated;
      IF caso.extracto AND NOT caso.permitido THEN
        BEGIN
          PERFORM public.banco_expediente_cobro(linea,'guardar',anexo);
          RAISE EXCEPTION 'Se guardó un extracto inválido: %',caso.titulo;
        EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF; END;
      ELSE
        PERFORM public.banco_expediente_cobro(linea,'guardar',anexo);
        vista:=public.banco_expediente_cobro(linea,'consultar','{}');
        IF vista#>>'{historial,0,id}' IS NULL THEN RAISE EXCEPTION 'Falta expediente'; END IF;
        solicitud:=solicitud||jsonb_build_object('avisoId',vista#>>'{historial,0,id}');
        IF NOT caso.permitido THEN
          BEGIN
            PERFORM public.banco_operar(cuenta,'confirmar',solicitud);
            RAISE EXCEPTION 'La vía genérica aceptó %',caso.titulo;
          EXCEPTION WHEN raise_exception THEN
            IF SQLERRM NOT IN ('LC_BANCO_AVISO','LC_BANCO_REVISAR') THEN RAISE; END IF;
          END;
          BEGIN
            PERFORM public.banco_expediente_cobro(linea,'confirmar',solicitud);
            RAISE EXCEPTION 'El expediente aceptó %',caso.titulo;
          EXCEPTION WHEN raise_exception THEN
            IF SQLERRM NOT IN ('LC_BANCO_AVISO','LC_BANCO_REVISAR') THEN RAISE; END IF;
          END;
        ELSE
          -- Simular un cambio entre guardar y confirmar. La excepción revierte la cancelación de prueba.
          BEGIN
            SET LOCAL ROLE postgres;
            UPDATE public.pagos_factura SET rep_cancellation_status='pending' WHERE id=pago;
            SET LOCAL ROLE authenticated;
            PERFORM public.banco_expediente_cobro(linea,'confirmar',solicitud);
            RAISE EXCEPTION 'Se aplicó un REP en proceso de cancelación';
          EXCEPTION WHEN raise_exception THEN
            IF SQLERRM NOT IN ('LC_BANCO_AVISO','LC_BANCO_REVISAR') THEN RAISE; END IF;
          END;
          acuse:=public.banco_expediente_cobro(linea,'confirmar',solicitud);
          IF acuse->>'ok' IS DISTINCT FROM 'true' OR acuse IS DISTINCT FROM public.banco_expediente_cobro(linea,'confirmar',solicitud)
            THEN RAISE EXCEPTION 'El reintento cambió el acuse'; END IF;
        END IF;
      END IF;
      SET LOCAL ROLE postgres;
      PERFORM set_config('request.jwt.claims','{}',true);
      IF (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=linea)<>(CASE WHEN caso.permitido THEN 5 ELSE 0 END)
        OR (caso.permitido AND (SELECT sum(a.importe) FROM public.banco_aplicaciones a WHERE a.evidencia_id=linea)<>total)
        OR pagos_originales IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.pagos_factura p WHERE p.organization_id=empresa)
        OR EXISTS(SELECT FROM public.lp_connections c WHERE c.org=empresa AND c.state<>'paused')
        THEN RAISE EXCEPTION 'Aplicaciones, pagos originales o pausa incorrectos en %',caso.titulo; END IF;
      RAISE SQLSTATE 'ZX009';
    EXCEPTION WHEN SQLSTATE 'ZX009' THEN
      RAISE NOTICE 'Escenario verificado: %',caso.titulo;
    END;
  END LOOP;
END $prueba$;
ROLLBACK;
