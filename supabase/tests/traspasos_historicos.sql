-- Pruebas de negocio sobre una base vacía aislada. Toda la preparación se revierte.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); quien uuid:=gen_random_uuid(); usd uuid:=gen_random_uuid(); mxn uuid:=gen_random_uuid();
 salida uuid:=gen_random_uuid(); entrada uuid:=gen_random_uuid(); intento uuid:=gen_random_uuid();
 dia date:=public.fecha_negocio_mx()-20; datos jsonb; consulta jsonb; vista jsonb; resultado jsonb; aux jsonb;
 id_traspaso uuid; id_vinculo uuid; justificacion text:='Operación bancaria histórica verificada en dos estados de prueba';
 paso text; s record; codigo text; ref text:='0007321.0177.01';
BEGIN
 IF EXISTS (SELECT FROM pg_proc p CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) rol
   WHERE p.pronamespace='public'::regnamespace AND left(p.proname,4)='_fx_'
   AND has_function_privilege(rol,p.oid,'EXECUTE')) OR EXISTS (
   SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) rol
   WHERE has_table_privilege(rol,'public.fx_traspasos','SELECT,INSERT,UPDATE,DELETE'))
 THEN RAISE EXCEPTION 'No deben existir accesos directos a las escrituras ni a sus acuses'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Operadora sintética');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
 VALUES(empresa,'AAA010101AAA',dia-10,'paused',true);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(quien,quien||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,quien,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(quien,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(usd,empresa,'Divisas de prueba','BBVA','USD',0,dia),(mxn,empresa,'Pesos de prueba','BBVA','MXN',0,dia);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',quien,'role','authenticated')::text,true);
 FOR s IN SELECT * FROM (VALUES
   (usd,salida,'USD',-57996.56,'E62 TRASPASO ENTRE CUENTAS'),(mxn,entrada,'MXN',1000000,'E57 TRASPASO ENTRE CUENTAS')
 ) z(cuenta,linea,moneda,importe,concepto) LOOP
   INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(s.cuenta,s.linea::text,convert_to('PDF simulado','UTF8'),'prueba.pdf',quien);
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(s.linea,empresa,s.cuenta,s.moneda,dia,ref,s.concepto,s.importe,greatest(0,s.importe),
     'prueba.pdf',s.linea::text,1,quien,s.linea::text);
   INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
   VALUES(s.linea,empresa,s.cuenta,s.linea::text,s.moneda,dia,dia,'prueba','AAA010101AAA',
     sha256(convert_to(s.linea::text,'UTF8')),1,1);
   INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(s.linea,1,'manual','verified',jsonb_build_object('opening',greatest(0,-s.importe),'closing',greatest(0,s.importe),
     'credits',greatest(0,s.importe),'debits',greatest(0,-s.importe),'creditCount',(s.importe>0)::int,'debitCount',(s.importe<0)::int,
     'lines',jsonb_build_array(jsonb_build_object('id',s.linea,'date',dia,'amount',s.importe,'reference',ref,'description',s.concepto))),quien,now());
 END LOOP;
 datos:=jsonb_build_object('cuenta',mxn,'linea',entrada,'contraparte',salida,'motivo',justificacion);
 consulta:=jsonb_build_object('cuenta',mxn,'inicio',dia,'fin',dia,'linea',entrada);
 vista:=public._fx_vista(empresa,datos);
 IF public._fx_pares(empresa,consulta)#>>'{pares,0,estado}' IS DISTINCT FROM 'disponible'
   OR vista#>>'{origen,linea}' IS DISTINCT FROM salida::text OR vista#>>'{destino,linea}' IS DISTINCT FROM entrada::text
   OR (vista->>'tipoCambio')::numeric IS DISTINCT FROM 17.24240196
   OR (vista#>>'{origen,proyectado}')::numeric IS DISTINCT FROM -57996.56
   OR vista->>'aviso' IS NULL OR (vista->>'version') !~ '^[a-f0-9]{64}$'
   OR public._fx_vista(empresa,datos||jsonb_build_object('clave',intento,'accion','traspaso_historico'))<>vista
 THEN RAISE EXCEPTION 'La vista debe normalizar el sentido, avisar del déficit y reproducir los centavos'; END IF;
 BEGIN
   PERFORM public.registrar_traspaso_bancario(usd,mxn,dia,57996.56,17.24240196);
   RAISE EXCEPTION 'La vía ordinaria no debe permitir el déficit';
 EXCEPTION WHEN OTHERS THEN IF split_part(SQLERRM,':',1)<>'LC_TRASPASO_SALDO_INSUFICIENTE' THEN RAISE; END IF; END;
 -- Cada escenario cambia una sola precondición. Al fallar se restaura la
 -- transacción interna, incluida cualquier escritura parcial del intento.
 FOREACH paso IN ARRAY ARRAY['empresa','rol','fecha','versión','retirado','monto','referencia','texto',
   'signo','abono ajeno','saldo inicial','cierre','sin pausa','cuenta inactiva','motivo','otros apuntes',
   'ignorado','referencia lejana','par contiguo','traspaso anterior','orientación','cambió saldo','metadatos'] LOOP
   BEGIN
     codigo:='LC_FX_REVISAR';
     CASE paso
       WHEN 'empresa' THEN
         codigo:='LC_FX_ACCESO'; PERFORM public._fx_aplicar(gen_random_uuid(),datos,vista->>'version',intento);
       WHEN 'rol' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.organization_members SET role='operador' WHERE user_id=quien;
       WHEN 'fecha' THEN
         codigo:='LC_FX_AMBIGUA'; UPDATE public.banco_evidencias SET fecha=dia-1 WHERE id=salida;
       WHEN 'versión' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.banco_versiones SET estado='review' WHERE estado_id=entrada;
       WHEN 'retirado' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.banco_estados SET motivo_retiro=justificacion WHERE id=entrada;
       WHEN 'monto' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.banco_versiones SET lectura=jsonb_set(lectura,'{lines,0,amount}','999999.89')
         WHERE estado_id=entrada;
       WHEN 'referencia' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.banco_versiones SET lectura=jsonb_set(lectura,'{lines,0,reference}','"9999.0177.01"')
         WHERE estado_id=entrada;
       WHEN 'texto' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.banco_evidencias SET concepto='INGRESO DE TERCEROS' WHERE id=entrada;
         IF public._fx_pares(empresa,consulta)->'pares'<>'[]' THEN RAISE EXCEPTION 'No corresponde a una divisa'; END IF;
       WHEN 'signo' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.banco_evidencias SET importe=-importe WHERE id=entrada;
       WHEN 'abono ajeno' THEN
         codigo:='LC_FX_AMBIGUA'; PERFORM public._fx_vista(empresa,datos||jsonb_build_object('contraparte',gen_random_uuid()));
       WHEN 'saldo inicial' THEN
         codigo:='LC_FX_PERIODO'; UPDATE public.cuentas_bancarias SET fecha_saldo_inicial=dia+1 WHERE id=usd;
       WHEN 'cierre' THEN
         codigo:='LC_FX_PERIODO'; INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
         VALUES(empresa,'contabilidad','cierre_periodo_fecha',to_jsonb(dia::text))
         ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
       WHEN 'sin pausa' THEN
         codigo:='LC_FX_PERIODO'; UPDATE public.lp_connections SET conciliacion_2027=false WHERE org=empresa;
       WHEN 'cuenta inactiva' THEN
         codigo:='LC_FX_ACCESO'; UPDATE public.cuentas_bancarias SET activa=false WHERE id=mxn;
       WHEN 'motivo' THEN
         codigo:='LC_FX_DATOS'; PERFORM public._fx_aplicar(empresa,datos||'{"motivo":"  corto  "}'::jsonb,vista->>'version',intento);
       WHEN 'otros apuntes' THEN
         codigo:='LC_FX_AMBIGUA';
         INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo,abono)
         VALUES(empresa,usd,dia,gen_random_uuid()::text,'Pago de tercero','Ajeno',57996.56,0),
           (empresa,mxn,dia+4,gen_random_uuid()::text,'Depósito de tercero','Distinto',0,1000000);
         aux:=public._fx_pares(empresa,consulta)#>'{pares,0}';
         IF aux->>'estado'<>'ambiguo' OR aux->>'traspaso' IS NOT NULL THEN RAISE EXCEPTION 'Dos pagos no son un traspaso'; END IF;
       WHEN 'ignorado' THEN
         codigo:='LC_FX_EXISTENTE';
         INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo,estado_conciliacion)
         VALUES(empresa,usd,dia+4,gen_random_uuid()::text,'Ignorado de prueba','X',57996.56,'Ignorado');
       WHEN 'referencia lejana' THEN
         codigo:='LC_FX_EXISTENTE';
         INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,abono)
         VALUES(empresa,mxn,dia+10,gen_random_uuid()::text,'Ingreso de prueba',ref,123);
       WHEN 'par contiguo' THEN
         -- Misma transferencia, sin referencia y con un día de diferencia.
         codigo:='LC_FX_EXISTENTE';
         UPDATE public.cuentas_bancarias SET fecha_saldo_inicial=dia-1,saldo_inicial=70000 WHERE id IN(usd,mxn);
         id_traspaso:=public.registrar_traspaso_bancario(usd,mxn,dia-1,57996.56,17.24240196);
         aux:=public._fx_pares(empresa,consulta)#>'{pares,0}';
         IF aux->>'estado' IS DISTINCT FROM 'existente' OR aux->>'folio' IS NULL
           OR aux->>'traspaso' IS DISTINCT FROM id_traspaso::text
         THEN RAISE EXCEPTION 'Falta identificar el traspaso de la víspera'; END IF;
       WHEN 'traspaso anterior' THEN
         codigo:='LC_FX_AMBIGUA'; INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
         VALUES(salida,'Traspaso','Por revisar',true,justificacion,quien);
       WHEN 'orientación' THEN
         codigo:='LC_FX_ACCESO'; PERFORM public._fx_vista(empresa,datos||jsonb_build_object('cuenta',usd));
       WHEN 'cambió saldo' THEN
         UPDATE public.cuentas_bancarias SET saldo_inicial=99 WHERE id=usd;
       WHEN 'metadatos' THEN
         UPDATE public.banco_estados SET version=2 WHERE id=entrada;
         INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
         SELECT estado_id,2,origen,estado,lectura,autor,acuse FROM public.banco_versiones WHERE estado_id=entrada;
     END CASE;
     PERFORM public._fx_aplicar(empresa,datos,vista->>'version',intento);
     RAISE EXCEPTION 'Se permitió %',paso;
   EXCEPTION WHEN OTHERS THEN
     IF SQLERRM<>codigo THEN RAISE EXCEPTION 'Caso % esperado %, recibido %',paso,codigo,SQLERRM; END IF;
   END;
 END LOOP;
 IF EXISTS(SELECT FROM public.fx_traspasos WHERE organization_id=empresa) OR
   EXISTS(SELECT FROM public.bbva_movimientos WHERE organization_id=empresa) THEN RAISE EXCEPTION 'Quedaron escrituras parciales'; END IF;
 resultado:=public._fx_aplicar(empresa,datos,vista->>'version',intento);
 id_traspaso:=(resultado->>'traspaso')::uuid;
 IF resultado->>'estado' IS DISTINCT FROM 'registrado' OR id_traspaso IS NULL
   OR resultado->>'linea' IS DISTINCT FROM salida::text OR resultado->>'aviso' IS NOT NULL
   OR (resultado#>>'{origen,pendiente}')::numeric<>0 OR (resultado#>>'{destino,pendiente}')::numeric<>0
   OR public.saldo_cuenta_bancaria(usd)<>-57996.56 OR public.saldo_cuenta_bancaria(mxn)<>1000000
   OR public._fx_aplicar(empresa,datos,vista->>'version',intento)<>resultado
   OR public._fx_pares(empresa,consulta)#>>'{pares,0,traspaso}' IS DISTINCT FROM id_traspaso::text
   OR (SELECT count(*) FROM public.bbva_movimientos WHERE traspaso_id=id_traspaso AND deleted_at IS NULL)<>2
   OR (SELECT count(*) FROM public.banco_aplicaciones WHERE solicitud=intento AND reverso IS NULL)<>2
   OR (SELECT count(*) FROM public.banco_revision WHERE evidencia_id IN(salida,entrada)
       AND contraparte IN(salida,entrada) AND tipo_cambio=17.24240196)<>2
 THEN RAISE EXCEPTION 'El alta debe dejar una sola salida y entrada con relación, vínculos y acuse'; END IF;
 SELECT id INTO STRICT id_vinculo FROM public.banco_aplicaciones WHERE evidencia_id=salida;
 FOREACH paso IN ARRAY ARRAY['reintento','duplicado','cancelación','baja','reverso','separar','versión','consumido'] LOOP
   BEGIN
     CASE paso
       WHEN 'reintento' THEN PERFORM public._fx_aplicar(empresa,datos||jsonb_build_object('motivo',justificacion||' cambio'),vista->>'version',intento);
       WHEN 'duplicado' THEN PERFORM public._fx_aplicar(empresa,datos,vista->>'version',gen_random_uuid());
       WHEN 'cancelación' THEN PERFORM public.cancelar_traspaso_bancario(id_traspaso,justificacion);
       WHEN 'baja' THEN UPDATE public.bbva_movimientos SET deleted_at=now() WHERE traspaso_id=id_traspaso;
       WHEN 'reverso' THEN PERFORM public.banco_operar(usd,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),
         'partidas',jsonb_build_array(jsonb_build_object('vinculo',id_vinculo,'motivo',justificacion))));
       WHEN 'separar' THEN PERFORM public.banco_operar(usd,'separar',jsonb_build_object('linea',salida,'contraparte',entrada,
         'detalle',justificacion,'versionLinea',(SELECT public.banco_version_linea(e) FROM public.banco_evidencias e WHERE e.id=salida)));
       WHEN 'versión' THEN PERFORM public._fx_revertir(empresa,id_traspaso,vista->>'version',justificacion);
       WHEN 'consumido' THEN
         INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo)
         VALUES(empresa,mxn,dia,gen_random_uuid()::text,'Uso posterior','simulado',1);
         aux:=public._fx_detalle(empresa,id_traspaso);
         IF aux->>'aviso' IS NULL THEN RAISE EXCEPTION 'Sin aviso de saldo insuficiente'; END IF;
         PERFORM public._fx_revertir(empresa,id_traspaso,aux->>'version',justificacion);
     END CASE;
     RAISE EXCEPTION 'Se permitió %',paso;
   EXCEPTION WHEN OTHERS THEN
     IF SQLERRM<>(CASE WHEN paso='duplicado' THEN 'LC_FX_EXISTENTE' ELSE 'LC_FX_REVISAR' END) THEN RAISE; END IF;
   END;
 END LOOP;
 aux:=public._fx_revertir(empresa,id_traspaso,resultado->>'version',justificacion);
 IF aux->>'estado' IS DISTINCT FROM 'revertido' OR public.saldo_cuenta_bancaria(usd)<>0 OR public.saldo_cuenta_bancaria(mxn)<>0
   OR public._fx_pares(empresa,consulta)#>>'{pares,0,estado}' IS DISTINCT FROM 'revertido'
   OR EXISTS(SELECT FROM public.bbva_movimientos WHERE traspaso_id=id_traspaso AND deleted_at IS NULL)
   OR (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id IN(salida,entrada) AND reverso IS NOT NULL)<>2
   OR (SELECT count(*) FROM public.bitacora_actividad WHERE entidad_id=id_traspaso
       AND accion IN ('registrar_traspaso_historico','revertir_traspaso_historico'))<>2
 THEN RAISE EXCEPTION 'Faltó la reversión conjunta con historial'; END IF;
END $prueba$;
DO $diciembre$
DECLARE
 empresa uuid:=gen_random_uuid(); quien uuid:=gen_random_uuid();
 usd uuid:=gen_random_uuid(); mxn uuid:=gen_random_uuid(); base uuid:=gen_random_uuid();
 salida15 uuid:=gen_random_uuid(); entrada15 uuid:=gen_random_uuid();
 salida24 uuid:=gen_random_uuid(); entrada24 uuid:=gen_random_uuid();
 salida_base uuid:=gen_random_uuid(); entrada_base uuid:=gen_random_uuid();
 ref15 text:='2539283.0177.01'; ref24 text:='2695623.0177.01';
 ref_spid text:='0004704567'; ref_base text:='1509050134567';
 dia date:=public.fecha_negocio_mx()-20; p record; s record; datos jsonb; vista jsonb; resultado jsonb; reverso jsonb;
 id_traspaso uuid; apunte uuid; intento uuid; previo uuid:=gen_random_uuid();
 motivo text:='Cotejo de ambos importes en extractos verificados de prueba';
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Operadora sintética de diciembre');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
 VALUES(empresa,'AAA010101AAA',dia-10,'paused',true);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(quien,quien||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,quien,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(quien,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(usd,empresa,'Divisas de prueba','BBVA','USD',50000,dia),
   (mxn,empresa,'Pesos de prueba','BBVA','MXN',0,dia),
   (base,empresa,'BASE de prueba','BASE','USD',1417.42,dia);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',quien,'role','authenticated')::text,true);
 FOR s IN SELECT * FROM (VALUES
   (usd,salida15,'USD',dia,-18617.88,ref15,'TRASPASO ENTRE CUENTAS / '||ref15||' FOLIO: 0070616024 353024.84MXP'),
   (mxn,entrada15,'MXN',dia,353024.84,ref15,'TRASPASO ENTRE CUENTAS / '||ref15||' FOLIO: 0070616024 18617.88USD'),
   (usd,salida24,'USD',dia+2,-9305.03,ref24,'TRASPASO ENTRE CUENTAS / '||ref24||' FOLIO: 0052386026 176320.00MXP'),
   (mxn,entrada24,'MXN',dia+2,176320.00,ref24,'TRASPASO ENTRE CUENTAS / '||ref24||' FOLIO: 0052386026 9305.03USD'),
   (usd,salida_base,'USD',dia+1,-4865.00,ref_spid,'SPID ENVIADO BBASE / 0004704567 145 0231226TRASPASOENTRECUENTA'),
   (base,entrada_base,'USD',dia+1,4865.00,ref_base,'SPID RECIBIDO ELOGISTIX SHIPPING')
 ) z(cuenta,linea,moneda,fecha,importe,referencia,concepto) LOOP
   INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(s.cuenta,s.linea::text,convert_to('PDF simulado','UTF8'),'diciembre.pdf',quien);
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(s.linea,empresa,s.cuenta,s.moneda,s.fecha,s.referencia,s.concepto,s.importe,greatest(0,s.importe),
     'diciembre.pdf',s.linea::text,1,quien,s.linea::text);
   INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
   VALUES(s.linea,empresa,s.cuenta,s.linea::text,s.moneda,s.fecha,s.fecha,'prueba','AAA010101AAA',
     sha256(convert_to(s.linea::text,'UTF8')),3,3);
   INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(s.linea,3,'manual',CASE WHEN s.linea=entrada_base THEN 'review' ELSE 'verified' END,
     jsonb_build_object('opening',greatest(0,-s.importe),'closing',greatest(0,s.importe),
     'credits',greatest(0,s.importe),'debits',greatest(0,-s.importe),'creditCount',(s.importe>0)::int,'debitCount',(s.importe<0)::int,
     'lines',jsonb_build_array(jsonb_build_object('id',s.linea,'date',s.fecha,'amount',s.importe,
       'reference',s.referencia,'description',s.concepto))),quien,now());
 END LOOP;
 -- Cada texto coincide con su PDF, pero el folio distinto debe impedir el par.
 BEGIN
   UPDATE public.banco_evidencias SET concepto=replace(concepto,'0070616024','0070616025') WHERE id=entrada15;
   UPDATE public.banco_versiones SET lectura=jsonb_set(lectura,'{lines,0,description}',
     to_jsonb((SELECT b.concepto FROM public.banco_evidencias b WHERE b.id=entrada15))) WHERE estado_id=entrada15;
   datos:=jsonb_build_object('cuenta',mxn,'linea',entrada15,'contraparte',salida15,'motivo',motivo);
   PERFORM public._fx_vista(empresa,datos);
   RAISE EXCEPTION 'Dos folios distintos no acreditan el mismo traspaso';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_FX_AMBIGUA' THEN RAISE; END IF; END;
 FOR p IN SELECT * FROM (VALUES
   (salida15,entrada15,dia,18617.88,353024.84,18.96160250),
   (salida24,entrada24,dia+2,9305.03,176320.00,18.94889108)
 ) z(salida,entrada,fecha,cargo,abono,tc) LOOP
   datos:=jsonb_build_object('cuenta',mxn,'linea',p.entrada,'contraparte',p.salida,'motivo',motivo);
   intento:=gen_random_uuid();
   vista:=public._fx_vista(empresa,datos);
   IF vista->>'estado' IS DISTINCT FROM 'disponible'
      OR (vista->>'tipoCambio')::numeric IS DISTINCT FROM p.tc
      OR (vista#>>'{origen,importe}')::numeric IS DISTINCT FROM p.cargo
      OR (vista#>>'{destino,importe}')::numeric IS DISTINCT FROM p.abono
      OR (vista#>>'{destino,version}')::int IS DISTINCT FROM 3
   THEN RAISE EXCEPTION 'El par BBVA debe reproducir el cargo y abono al centavo'; END IF;
   resultado:=public._fx_aplicar(empresa,datos,vista->>'version',intento);
   id_traspaso:=(resultado->>'traspaso')::uuid;
   IF resultado->>'estado' IS DISTINCT FROM 'registrado'
      OR (resultado#>>'{origen,pendiente}')::numeric IS DISTINCT FROM 0
      OR (resultado#>>'{destino,pendiente}')::numeric IS DISTINCT FROM 0
      OR public._fx_aplicar(empresa,datos,vista->>'version',intento) IS DISTINCT FROM resultado
      OR (SELECT count(*) FROM public.bbva_movimientos b WHERE b.traspaso_id=id_traspaso
          AND b.deleted_at IS NULL AND num_nonnulls(b.pago_factura_id,b.pago_proveedor_id,
             b.pago_factura_lote_id,b.pago_proveedor_lote_id,b.anticipo_proveedor_id)=0)<>2
      OR (SELECT count(*) FROM public.banco_aplicaciones a WHERE a.solicitud=intento AND a.reverso IS NULL)<>2
      OR NOT EXISTS (SELECT FROM public.traspasos_bancarios t WHERE t.id=id_traspaso AND t.fecha=p.fecha
            AND t.monto_origen=p.cargo AND t.monto_destino=p.abono AND t.tipo_cambio=p.tc)
   THEN RAISE EXCEPTION 'Faltó el folio único con importes exactos, aplicaciones y acuse idempotente'; END IF;
   BEGIN
     PERFORM public._fx_aplicar(empresa,datos,vista->>'version',gen_random_uuid());
     RAISE EXCEPTION 'Se volvió a registrar el mismo par';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_FX_EXISTENTE' THEN RAISE; END IF; END;
 END LOOP;
 -- El folio a BASE ya existe. El primer vínculo corresponde al cargo BBVA.
 id_traspaso:=public.registrar_traspaso_bancario(usd,base,dia+1,4865,1,0,'Traspaso de prueba',ref_spid);
 SELECT id INTO STRICT apunte FROM public.bbva_movimientos m WHERE m.traspaso_id=id_traspaso AND m.cuenta_bancaria_id=usd;
 PERFORM public.banco_operar(usd,'confirmar',jsonb_build_object('solicitud',previo,'partidas',jsonb_build_array(
   jsonb_build_object('linea',salida_base,'movimiento',apunte,'importe',4865,'motivo',motivo,
      'version',(SELECT b.xmin::text FROM public.bbva_movimientos b WHERE b.id=apunte)))));
 datos:=jsonb_build_object('cuenta',base,'linea',entrada_base,'contraparte',salida_base,'motivo',motivo);
 BEGIN
   PERFORM public._fx_vista(empresa,datos);
   RAISE EXCEPTION 'El saldo y el folio no sustituyen la evidencia de BASE';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_FX_ACCESO' THEN RAISE; END IF; END;
 UPDATE public.banco_versiones SET estado='verified' WHERE estado_id=entrada_base;
 IF public._fx_pares(empresa,jsonb_build_object('cuenta',base,'inicio',dia,'fin',dia+2))->'pares' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'Dos importes iguales en bancos distintos no prueban una contraparte'; END IF;
 PERFORM public.banco_operar(usd,'traspasar',jsonb_build_object('linea',salida_base,'contraparte',entrada_base,'detalle',motivo,
   'versionLinea',(SELECT public.banco_version_linea(x) FROM public.banco_evidencias x WHERE x.id=salida_base),
   'versionOtra',(SELECT public.banco_version_linea(x) FROM public.banco_evidencias x WHERE x.id=entrada_base)));
 vista:=public._fx_vista(empresa,datos);
 IF vista->>'recuperado' IS DISTINCT FROM 'true' OR vista->>'traspaso' IS DISTINCT FROM id_traspaso::text
   OR (vista#>>'{origen,pendiente}')::numeric IS DISTINCT FROM 0
   OR (vista#>>'{destino,pendiente}')::numeric IS DISTINCT FROM 4865
   OR (vista->>'tipoCambio')::numeric IS DISTINCT FROM 1
   OR public._fx_publicar(vista)->>'referenciaCoincide' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'Faltó recuperar el traspaso existente y distinguir referencias distintas'; END IF;
 intento:=gen_random_uuid();
 resultado:=public._fx_aplicar(empresa,datos,vista->>'version',intento);
 IF resultado->>'estado' IS DISTINCT FROM 'registrado' OR resultado->>'traspaso' IS DISTINCT FROM id_traspaso::text
   OR (resultado#>>'{origen,pendiente}')::numeric IS DISTINCT FROM 0
   OR (resultado#>>'{destino,pendiente}')::numeric IS DISTINCT FROM 0
   OR (SELECT count(*) FROM public.banco_aplicaciones a WHERE a.solicitud=intento AND a.reverso IS NULL)<>1
   OR (SELECT count(*) FROM public.banco_aplicaciones a WHERE a.evidencia_id=salida_base)<>1
   OR (SELECT count(*) FROM public.bbva_movimientos b WHERE b.traspaso_id=id_traspaso AND b.deleted_at IS NULL)<>2
   OR (SELECT count(*) FROM public.traspasos_bancarios t WHERE t.organization_id=empresa AND t.deleted_at IS NULL)<>3
   OR public._fx_aplicar(empresa,datos,vista->>'version',intento) IS DISTINCT FROM resultado
 THEN RAISE EXCEPTION 'El cargo de BASE debe conservar el folio y completar sólo la aplicación faltante'; END IF;
 reverso:=public._fx_revertir(empresa,id_traspaso,resultado->>'version',motivo);
 IF reverso->>'estado' IS DISTINCT FROM 'revertido'
   OR (reverso#>>'{origen,pendiente}')::numeric IS DISTINCT FROM 0
   OR (reverso#>>'{destino,pendiente}')::numeric IS DISTINCT FROM 4865
   OR public._fx_contraparte_previa(salida_base) IS DISTINCT FROM entrada_base
   OR (SELECT count(*) FROM public.bbva_movimientos b WHERE b.traspaso_id=id_traspaso AND b.deleted_at IS NULL)<>2
   OR NOT EXISTS(SELECT FROM public.traspasos_bancarios t WHERE t.id=id_traspaso AND t.estado='Registrado' AND t.deleted_at IS NULL)
   OR EXISTS(SELECT FROM public.pagos_factura WHERE organization_id=empresa)
   OR EXISTS(SELECT FROM public.pagos_proveedor WHERE organization_id=empresa)
   OR EXISTS(SELECT FROM public.rep_agrupados WHERE organization_id=empresa)
 THEN RAISE EXCEPTION 'El reverso debe afectar únicamente el vínculo nuevo y conservar ambos apuntes'; END IF;
END $diciembre$;

ROLLBACK;
