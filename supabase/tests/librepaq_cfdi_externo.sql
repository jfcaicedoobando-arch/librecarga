BEGIN;
-- Prueba transaccional de comprobantes externos con XML sintético sin transmisión.
SET LOCAL ROLE postgres;
DO $setup$
DECLARE org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid(); fac uuid:=gen_random_uuid(); f public.facturas; lector uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES (org,'Elogistix');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,'erp-externo@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(lector,'lector-xml@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,lector,'tesorero');
 INSERT INTO public.clientes(id,organization_id,nombre,email,rfc) VALUES(cliente,org,'Cliente QA','qa@example.test','BBB010101BBB');
 INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(org,'empresa','rfc','"AAA010101AAA"')
   ON CONFLICT (organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA',public.fecha_negocio_mx()-20,'paused',true);
 -- Reproduce una importación anterior al control DOF, sin alterar la factura al cotejar.
 ALTER TABLE public.facturas DISABLE TRIGGER trg_factura_tc_dof_obligatorio;
 INSERT INTO public.facturas(id,organization_id,cliente_id,metodo_pago,numero,subtotal,total,moneda,tipo_cambio,fecha_emision,fecha_vencimiento,estado)
  VALUES (fac,org,cliente,'PPD','949',100.50,100.50,'USD',1,public.fecha_negocio_mx()-2,public.fecha_negocio_mx()+10,'Borrador');
 ALTER TABLE public.facturas ENABLE TRIGGER trg_factura_tc_dof_obligatorio;
 INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva,tasa_iva_aplicada)
  VALUES(fac,org,'Prueba de saldo',1,100.50,100.50,'USD','no_objeto',null);
 UPDATE public.facturas SET estado='Emitida' WHERE id=fac;
 ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_pagos_factura_monto_convertido;
 INSERT INTO public.pagos_factura(factura_id,organization_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,estado_rep)
   VALUES(fac,org,public.fecha_negocio_mx()-1,100,'USD',18.15,100,'03','NoAplica');
 ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_pagos_factura_monto_convertido;
 PERFORM set_config('test.factura',fac::text,true);
 PERFORM set_config('test.tc',coalesce((SELECT tipo_cambio::text FROM public.facturas WHERE id=fac),'nulo'),true);
 SELECT * INTO f FROM public.facturas WHERE id=fac;
 f.numero:='950';
 IF public._ag09_emisor(f,org) IS NOT NULL THEN RAISE EXCEPTION 'Incluyó 950'; END IF;
 f.numero:='949'; f.serie:='A';
 IF public._ag09_emisor(f,org) IS NOT NULL THEN RAISE EXCEPTION 'Incluyó otra serie'; END IF;
 f.serie:=NULL;
 IF public._ag09_emisor(f,gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'Incluyó otra empresa'; END IF;
 IF has_table_privilege('authenticated','public.cxc_cfdi_externo','SELECT')
   OR has_function_privilege('authenticated','public._ag09_factura_cotejada(uuid)','EXECUTE')
   OR has_function_privilege('anon','public.ag09_fiscal(uuid,text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Privilegios fuera de ámbito'; END IF;
 PERFORM set_config('test.lector',lector::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
END $setup$;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
 hoy date:=public.fecha_negocio_mx(); fac uuid:=current_setting('test.factura')::uuid;
 timbre uuid:=gen_random_uuid();
 original text:=format($xml$<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="I" Fecha="%sT14:00:00"
   Folio="949" Total="100.50" MetodoPago="PPD" TipoCambio="18.15" Moneda="USD" Sello="demo" FormaPago="99">
 <cfdi:Emisor Rfc="AAA010101AAA"/><cfdi:Receptor Rfc="BBB010101BBB" UsoCFDI="G03"/>
 <cfdi:Conceptos><cfdi:Concepto ObjetoImp="01" Importe="100.50" Descripcion="Prueba"/></cfdi:Conceptos>
 <cfdi:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="%s" SelloSAT="ejemplo" SelloCFD="demo" FechaTimbrado="%sT14:00:01"/></cfdi:Complemento>
 </cfdi:Comprobante>$xml$,hoy-2,timbre,hoy-2);
 pago_externo uuid; rep text; egreso text; vista jsonb; datos jsonb; vinculo jsonb; lectura jsonb;
BEGIN
 lectura:=public.ag09_fiscal(fac,'leer','{}');
 IF lectura->>'editable' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'No autorizado %',lectura; END IF;
 datos:=jsonb_build_object('xml',original,'fuente','Bóveda de LibrePaq','corte',hoy,'vigente',true,'completo',true,'pendientes',false,'soporte','Cotejo de pruebas');
 BEGIN
  PERFORM public.ag09_fiscal(fac,'vista',datos||jsonb_build_object('xml',replace(original,'BBB010101BBB','CCC010101CCC')));
  RAISE EXCEPTION 'Permitió otro receptor';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_IDENTIDAD' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.ag09_fiscal(fac,'vista',datos||jsonb_build_object('xml',replace(original,'18.15','1')));
  RAISE EXCEPTION 'Permitió un TC por defecto';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_ORIGINAL' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.ag09_fiscal(fac,'vista',datos||jsonb_build_object('xml',replace(original,'<cfdi:Emisor','<cfdi:CfdiRelacionados TipoRelacion="04"/><cfdi:Emisor')));
  RAISE EXCEPTION 'Admitió una sustitución';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_ORIGINAL' THEN RAISE; END IF; END;
 vista:=public.ag09_fiscal(fac,'vista',datos);
 IF public.ag09_fiscal(fac,'leer','{}') IS DISTINCT FROM lectura THEN RAISE EXCEPTION 'La vista escribió'; END IF;
 BEGIN
  PERFORM public.ag09_fiscal(fac,'vincular',datos);
  RAISE EXCEPTION 'Permitió vincular sin revisión';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_REVISION' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.ag09_fiscal(fac,'vincular',datos||jsonb_build_object('revision',vista->>'revision','completo',false));
  RAISE EXCEPTION 'Aceptó cobertura parcial';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_REVISION' THEN RAISE; END IF; END;
 PERFORM public.ag09_fiscal(fac,'vincular',datos||jsonb_build_object('revision',vista->>'revision','pendientes',true));
 SET LOCAL ROLE postgres;
 IF public._ag09_factura_cotejada(fac) THEN RAISE EXCEPTION 'Aceptó pendientes'; END IF;
 SET LOCAL ROLE authenticated;
 vista:=public.ag09_fiscal(fac,'vista',datos);
 PERFORM public.ag09_fiscal(fac,'vincular',datos||jsonb_build_object('revision',vista->>'revision'));
 SET LOCAL ROLE postgres;
 IF NOT public._ag09_factura_cotejada(fac) THEN RAISE EXCEPTION 'No identificó el cotejo'; END IF;
 SET LOCAL ROLE authenticated;
 rep:=format($rep$<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="P" Fecha="%sT14:00:00"
  Total="0" Moneda="XXX" Sello="p">
  <c:Emisor Rfc="AAA010101AAA"/><c:Receptor Rfc="BBB010101BBB" UsoCFDI="CP01"/>
  <c:Complemento><p:Pagos xmlns:p="http://www.sat.gob.mx/Pagos20" Version="2.0">
   <p:Pago FechaPago="%sT12:00:00" MonedaP="USD" Monto="100">
   <p:DoctoRelacionado IdDocumento="%s" MonedaDR="USD" NumParcialidad="1" ImpPagado="100" ImpSaldoAnt="100.50" ImpSaldoInsoluto="0.50"/>
   </p:Pago></p:Pagos>
   <t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="%s" SelloSAT="ejemplo"
     SelloCFD="p" FechaTimbrado="%sT14:00:01"/></c:Complemento>
  </c:Comprobante>$rep$,hoy-1,hoy-1,timbre,gen_random_uuid(),hoy-1);
 datos:=datos||jsonb_build_object('xml',rep);
 BEGIN
   PERFORM public.ag09_fiscal(fac,'vista',datos||jsonb_build_object('xml',replace(rep,'NumParcialidad="1"','NumParcialidad="2"')));
   RAISE EXCEPTION 'Aceptó segunda parcialidad sin la primera';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_REP' THEN RAISE; END IF; END;
 vista:=public.ag09_fiscal(fac,'vista',datos);
 vinculo:=public.ag09_fiscal(fac,'vincular',datos||jsonb_build_object('revision',vista->>'revision'));
 SET LOCAL ROLE postgres;
 IF public._ag09_factura_cotejada(fac) OR NOT EXISTS (SELECT FROM public.cxc_cfdi_externo d JOIN public.pagos_factura p ON p.id=d.pago_id
     WHERE d.factura_id=fac AND d.tipo='P' AND p.uuid_rep IS NULL AND d.resumen#>>'{aplicacion,parcialidad}'='1')
 THEN RAISE EXCEPTION 'No vinculó REP parcial o permitió cambiar su aplicación'; END IF;
 SELECT pago_id INTO STRICT pago_externo FROM public.cxc_cfdi_externo WHERE factura_id=fac AND tipo='P';
 BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM public.eliminar_pago_cliente(pago_externo,'Operación de laboratorio');
  RAISE EXCEPTION 'Eliminó un pago con REP externo vigente';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'CXCE_REP' THEN RAISE; END IF; END;
 SET LOCAL ROLE authenticated;
 IF public.saldo_factura_bruto(fac)<>0.50 THEN RAISE EXCEPTION 'Se alteró el saldo'; END IF;
 egreso:=replace(replace(replace(replace(replace(replace(original,'TipoDeComprobante="I"','TipoDeComprobante="E"'),
    'PPD','PUE'),'G03','G02'),timbre::text,gen_random_uuid()::text),'Folio="949"','Folio="17"'),
    '<cfdi:Emisor',format('<cfdi:CfdiRelacionados TipoRelacion="01"><cfdi:CfdiRelacionado UUID="%s"/></cfdi:CfdiRelacionados><cfdi:Emisor',timbre));
 egreso:=replace(egreso,'100.50','0.50');
 datos:=datos||jsonb_build_object('xml',egreso);
 vista:=public.ag09_fiscal(fac,'vista',datos);
 vinculo:=public.ag09_fiscal(fac,'vincular',datos||jsonb_build_object('revision',vista->>'revision'));
 IF public.saldo_factura_bruto(fac)<>0.50 THEN RAISE EXCEPTION 'Se aplicó automáticamente'; END IF;
 lectura:=public.ag09_fiscal(fac,'leer','{}');
 datos:=jsonb_build_object('id',vinculo->>'documento','linea',1,'revision',lectura->>'revision','autorizar',true,'soporte','Bonificación autorizada de prueba');
 PERFORM public.ag09_fiscal(fac,'aplicar',datos);
 SET LOCAL ROLE postgres;
 IF NOT EXISTS(SELECT FROM public.factura_notas_credito n WHERE n.factura_id=fac AND n.tipo_cambio=18.15)
    OR NOT EXISTS(SELECT FROM public.facturas f WHERE f.id=fac AND coalesce(f.tipo_cambio::text,'nulo')=current_setting('test.tc') AND coalesce(f.tipo_cambio,1)=1 AND f.uuid_fiscal IS NULL)
 THEN RAISE EXCEPTION 'No conservó la moneda o el XML'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.saldo_factura_bruto(fac)<>0 THEN RAISE EXCEPTION 'No aplicó la NC'; END IF;
 BEGIN
  PERFORM public.ag09_fiscal(fac,'aplicar',datos);
  RAISE EXCEPTION 'Permitió una segunda aplicación';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CXCE_REVISION' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.lector'),'role','authenticated')::text,true);
 lectura:=public.ag09_fiscal(fac,'leer','{}');
 IF lectura->>'editable' IS DISTINCT FROM 'false' OR lectura::text LIKE '%SelloSAT%' THEN RAISE EXCEPTION 'Lectura insegura'; END IF;
 BEGIN
  PERFORM public.ag09_fiscal(fac,'vincular',datos);
  RAISE EXCEPTION 'Permitió autorizar a Tesorería';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;


ROLLBACK;
