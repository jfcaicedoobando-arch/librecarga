BEGIN;
-- Dos ventas migradas y un folio omitido. No hay archivos reales ni envío al SAT.
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 fac uuid; doc uuid; timbre uuid; ajuste uuid; n int; monto numeric; iva numeric; migrado numeric;
 xml_entrada text; hoy date:=public.fecha_negocio_mx(); fila jsonb; guardada jsonb; expediente jsonb;
 antes jsonb; despues jsonb; total numeric:=0;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Elogistix');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,'ag19-contador@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.clientes(id,organization_id,nombre,email,rfc) VALUES(cliente,org,'Cliente QA','ag19@example.test','BBB010101BBB');
 INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(org,'empresa','rfc','"AAA010101AAA"')
   ON CONFLICT (organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA',hoy-20,'paused',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 IF has_table_privilege('authenticated','public.ag19_facturas','SELECT')
   OR has_function_privilege('authenticated','public._ag19_guardar_factura(uuid,uuid,uuid,uuid,text,text,text)','EXECUTE')
   OR has_function_privilege('service_role','public._ag19_factura(uuid,uuid,uuid,text)','EXECUTE')
   OR has_function_privilege('anon','public.ag19_consultar_facturas(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Privilegios fuera de ámbito'; END IF;
 FOR n,monto,iva,migrado IN VALUES (937,5450,20,5450),(939,26000,100,NULL::numeric),(940,6300,20,6320) LOOP
   doc:=gen_random_uuid(); timbre:=gen_random_uuid(); fac:=NULL; ajuste:=NULL;
   xml_entrada:=format($xml$<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="I" Fecha="%sT12:00:00"
      Folio="%s" SubTotal="%s" Total="%s" MetodoPago="PPD" TipoCambio="18.15" Moneda="USD" Sello="demo" FormaPago="99">
    <c:Emisor Rfc="AAA010101AAA"/><c:Receptor Rfc="BBB010101BBB" UsoCFDI="G03"/>
    <c:Conceptos><c:Concepto ObjetoImp="02" Importe="%s" Descripcion="Prueba">
      <c:Impuestos><c:Traslados><c:Traslado Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="%s"/></c:Traslados></c:Impuestos>
    </c:Concepto><c:Concepto ObjetoImp="01" Importe="%s" Descripcion="Flete de laboratorio"/></c:Conceptos>
    <c:Impuestos TotalImpuestosTrasladados="%s"><c:Traslados><c:Traslado Impuesto="002" Importe="%s"/></c:Traslados></c:Impuestos>
    <c:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital"
     Version="1.1" UUID="%s" SelloSAT="ejemplo" SelloCFD="demo" FechaTimbrado="%sT12:00:01"/></c:Complemento>
    </c:Comprobante>$xml$,hoy-2,n,monto,monto+iva,round(iva/0.16,2),iva,monto-round(iva/0.16,2),iva,iva,timbre,hoy-2);
   INSERT INTO public.cliente_documentos(id,organization_id,cliente_id,tipo,nombre,archivo,tamano_bytes)
    VALUES(doc,org,cliente,'Otro',n||'.xml','clientes/'||cliente||'/'||n||'.xml',octet_length(xml_entrada));
   IF migrado IS NOT NULL THEN
     fac:=gen_random_uuid(); ajuste:=gen_random_uuid();
     ALTER TABLE public.facturas DISABLE TRIGGER trg_factura_tc_dof_obligatorio;
     INSERT INTO public.facturas(id,organization_id,cliente_id,metodo_pago,numero,subtotal,total,moneda,tipo_cambio,fecha_emision,fecha_vencimiento,estado)
      VALUES(fac,org,cliente,'PPD',n::text,migrado,migrado,'USD',1,hoy-2,hoy+10,'Borrador');
     ALTER TABLE public.facturas ENABLE TRIGGER trg_factura_tc_dof_obligatorio;
     INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva,tasa_iva_aplicada)
      VALUES(fac,org,'Prueba de saldo',1,migrado,migrado,'USD','no_objeto',null);
     UPDATE public.facturas SET estado='Emitida' WHERE id=fac;
     ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_pagos_factura_monto_convertido;
     INSERT INTO public.pagos_factura(id,factura_id,organization_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,estado_rep,referencia)
      VALUES(ajuste,fac,org,hoy-2,migrado,'USD',18.15,migrado,'03','NoAplica','AJUSTE-LEGACY');
     ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_pagos_factura_monto_convertido;
   END IF;
   SELECT jsonb_build_array(to_jsonb(f),to_jsonb(p)) INTO antes FROM public.facturas f JOIN public.pagos_factura p ON p.factura_id=f.id WHERE f.id=fac;
   fila:=public._ag19_factura(org,cliente,doc,xml_entrada);
   IF fila->>'bloqueo' IS NOT NULL OR (fila->>'total')::numeric IS DISTINCT FROM monto+iva
     OR (fila->>'ajuste')::uuid IS DISTINCT FROM ajuste OR (fila->>'diferencia')::numeric IS DISTINCT FROM monto+iva-migrado
     OR fila->>'estado' IS DISTINCT FROM (CASE n WHEN 937 THEN 'incompleta' WHEN 939 THEN 'ausente' ELSE 'coincide' END)
     OR EXISTS(SELECT FROM public.ag19_facturas WHERE documento_id=doc)
   THEN RAISE EXCEPTION 'Comparación incorrecta %',fila; END IF;
   BEGIN
     PERFORM public._ag19_factura(org,gen_random_uuid(),doc,xml_entrada);
     RAISE EXCEPTION 'Permitió otro cliente';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_IDENTIDAD' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public._ag19_factura(org,cliente,doc,replace(xml_entrada,'BBB010101BBB','CCC010101CCC'));
     RAISE EXCEPTION 'Permitió otro RFC';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_IDENTIDAD' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public._ag19_guardar_factura(org,actor,cliente,doc,xml_entrada,'anterior','Soporte documental de prueba');
     RAISE EXCEPTION 'Permitió revisión caducada';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_REVISION' THEN RAISE; END IF; END;
   IF n=937 THEN
     BEGIN
       UPDATE public.pagos_factura SET referencia='TRANSFERENCIA' WHERE id=ajuste;
       IF public._ag19_factura(org,cliente,doc,xml_entrada)->>'bloqueo' IS NULL THEN RAISE EXCEPTION 'Aceptó un pago ordinario'; END IF;
       RAISE EXCEPTION 'Revertir prueba';
     EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Revertir prueba' THEN RAISE; END IF; END;
   END IF;
   guardada:=public._ag19_guardar_factura(org,actor,cliente,doc,xml_entrada,fila->>'revision','Soporte documental de prueba');
   total:=total+(guardada->>'total')::numeric;
   IF guardada->>'id' IS NULL OR public._ag19_factura(org,cliente,doc,xml_entrada)->>'bloqueo' IS NULL
   THEN RAISE EXCEPTION 'Falta protección frente a reintentos'; END IF;
   BEGIN
     PERFORM public._ag19_guardar_factura(org,actor,cliente,doc,xml_entrada,fila->>'revision','Soporte documental de prueba');
     RAISE EXCEPTION 'Duplicó una ficha';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_REVISION' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public._ag19_factura(org,cliente,doc,replace(xml_entrada,'18.15','18.16'));
     RAISE EXCEPTION 'Aceptó una huella distinta';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_DUPLICADO' THEN RAISE; END IF; END;
   SELECT jsonb_build_array(to_jsonb(f),to_jsonb(p)) INTO despues FROM public.facturas f JOIN public.pagos_factura p ON p.factura_id=f.id WHERE f.id=fac;
   IF antes IS DISTINCT FROM despues THEN RAISE EXCEPTION 'Alteró cartera o pago'; END IF;
 END LOOP;
 IF total<>37890 OR (SELECT count(*) FROM public.facturas WHERE organization_id=org)<>2
 OR (SELECT count(*) FROM public.pagos_factura WHERE organization_id=org)<>2
 OR EXISTS(SELECT FROM public.cxc_cfdi_externo WHERE organization_id=org)
 THEN RAISE EXCEPTION 'Efecto financiero o fiscal inesperado'; END IF;
 SET LOCAL ROLE authenticated;
 expediente:=public.ag19_consultar_facturas(cliente);
 IF jsonb_array_length(expediente)<>3 OR expediente#>>'{0,revision}' IS NOT NULL
 OR expediente#>>'{1,folio}'<>'939' OR public.ag19_consultar_facturas(gen_random_uuid())<>'[]'::jsonb
 THEN RAISE EXCEPTION 'Consulta de documentos inválida'; END IF;
END $test$;
ROLLBACK;
