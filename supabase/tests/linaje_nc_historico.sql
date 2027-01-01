-- Sólo en PostgreSQL desechable. Ejemplo sintético de una nota del 3% con dos tratamientos de IVA.
BEGIN;
SET LOCAL statement_timeout = '45s';

CREATE FUNCTION pg_temp.documentos_nc(p_org uuid, p_cli uuid, p_emb uuid, p_segundo uuid,
  p_fac uuid, p_nc uuid, p_timbre uuid, p_dia date, p_duplicado boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  lineas jsonb := '[{"descripcion":"[Exp. ELIMP00373 · BL/M: QA-M-373 · BL/H: QA-H-373] Flete Maritimo","cantidad":1,"precio_unitario":251.10,
    "clave_sat":"78101702","clave_unidad":"E48","tipo_iva":"exento","tasa_iva":0},
    {"descripcion":"Cargos Destino","cantidad":1,"precio_unitario":3.75,
    "clave_sat":"81141601","clave_unidad":"E48","tipo_iva":"gravado_16","tasa_iva":0.16}]';
BEGIN
  INSERT INTO public.facturas (id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,
    fecha_emision,fecha_vencimiento,moneda,tipo_cambio,estado,metodo_pago,ambiente)
  VALUES (p_fac,p_org,p_cli,'Cliente QA','F1053',p_emb,p_dia,p_dia+30,'USD',16.956,'Borrador','PPD','sandbox');
  -- Orden de la factura inverso al de la nota. No vale enlazar por posición.
  INSERT INTO public.conceptos_factura (factura_id,organization_id,embarque_id,descripcion,cantidad,
    precio_unitario,total,moneda,clave_sat,clave_unidad,tipo_iva,tasa_iva_aplicada)
  VALUES (p_fac,p_org,p_segundo,'Cargos Destino',1,125,125,'USD','81141601','E48','gravado_16',0.16),
         (p_fac,p_org,p_emb,'Flete Maritimo',1,8370,8370,'USD','78101702','E48','exento',0);
  IF p_duplicado THEN
    INSERT INTO public.conceptos_factura (factura_id,organization_id,embarque_id,descripcion,cantidad,
      precio_unitario,total,moneda,clave_sat,clave_unidad,tipo_iva,tasa_iva_aplicada)
    VALUES (p_fac,p_org,p_emb,'Flete Maritimo',1,8370,8370,'USD','78101702','E48','exento',0);
  END IF;
  UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text,factura_xml_url='qa/factura.xml'
    WHERE id=p_fac;
  INSERT INTO public.factura_notas_credito (id,organization_id,factura_id,folio,fecha_emision,motivo,
    estado,moneda,tipo_cambio,monto,conceptos,uuid_fiscal,ambiente,xml_url)
  VALUES (p_nc,p_org,p_fac,'NC25',p_dia,'Descuento','Timbrada','USD',16.956,
    CASE WHEN p_emb=p_segundo THEN 255.45 ELSE 251.10 END,
    CASE WHEN p_emb=p_segundo THEN lineas ELSE lineas-1 END,p_timbre::text,'sandbox','qa/nota.xml');
END $$;

CREATE FUNCTION pg_temp.huella_nc(p_org uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(
    (SELECT jsonb_agg(f ORDER BY id) FROM public.facturas f WHERE organization_id=p_org),
    (SELECT jsonb_agg(c ORDER BY id) FROM public.conceptos_factura c WHERE organization_id=p_org),
    (SELECT jsonb_agg(n ORDER BY id) FROM public.factura_notas_credito n WHERE organization_id=p_org),
    (SELECT jsonb_agg(p ORDER BY id) FROM public.pagos_factura p WHERE organization_id=p_org),
    (SELECT jsonb_agg(m ORDER BY id) FROM public.bbva_movimientos m WHERE organization_id=p_org),
    (SELECT jsonb_agg(o ORDER BY id) FROM public.lp_outbox o WHERE org=p_org)
  );
$$;

DO $caso$
DECLARE
  empresa uuid:=gen_random_uuid(); otra uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid(); ajeno uuid:=gen_random_uuid(); operador uuid:=gen_random_uuid();
  emb uuid:=gen_random_uuid(); otro_emb uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid();
  categoria uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); fac uuid:=gen_random_uuid();
  nc uuid:=gen_random_uuid(); timbre uuid:=gen_random_uuid(); acceso uuid:=gen_random_uuid();
  dia date:=public.fecha_negocio_mx()-5;
  sesion text:=jsonb_build_object('role','authenticated','sub',actor)::text;
  huella text:=encode(sha256(convert_to(acceso::text,'UTF8')),'hex');
  motivo text:='Cotejo de la factura, nota y complemento de prueba.';
  pedido jsonb:=jsonb_build_object('factura',fac,'nota',timbre);
  antes jsonb; vista jsonb; ficha jsonb; respuesta jsonb; decision jsonb; permisos jsonb;
  p jsonb; resumen jsonb; sujeto uuid;
BEGIN
  INSERT INTO public.organizations(id,nombre,rfc) VALUES
    (empresa,'Prueba NC histórica','AAA010101AAA'),(otra,'Otra empresa QA','BBB010101BBB');
  INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT u,u||'@nc.example.test','{"skip_auto_org":true}'::jsonb FROM unnest(ARRAY[actor,ajeno,operador]) u;
  INSERT INTO public.organization_members(organization_id,user_id,role)
    VALUES (empresa,actor,'admin_org'),(otra,ajeno,'admin_org'),(empresa,operador,'gerente_operaciones');
  INSERT INTO public.user_roles(user_id,role) VALUES
    (actor,'admin_org'),(ajeno,'admin_org'),(operador,'gerente_operaciones')
    ON CONFLICT (user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
    VALUES (empresa,'AAA010101AAA',dia-15,'paused',true,empresa::text,'local-sintetico',false,false);
  INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES (dia,16.956,dia-1) ON CONFLICT DO NOTHING;
  PERFORM set_config('request.jwt.claims',sesion,true);
  INSERT INTO public.clientes(id,organization_id,nombre,email,sin_comision)
    VALUES (cliente,empresa,'Cliente QA','cliente@nc.example.test',true);
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd) VALUES
    (emb,empresa,cliente,'ELIMP00373','Marítimo','Importación','Por liquidar',18),
    (otro_emb,empresa,cliente,'ELIMP00374','Marítimo','Importación','Por liquidar',18);
  UPDATE public.embarques SET bl_master='QA-M-373',bl_house='QA-H-373' WHERE id=emb;
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo)
    VALUES (proveedor,empresa,'Proveedor QA','Logistico','Naviera');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES (categoria,empresa,'Prueba NC');
  INSERT INTO public.proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,
    embarque_id,folio_proveedor,fecha_emision,moneda,subtotal,iva,total,estado)
    VALUES (empresa,proveedor,categoria,emb,'NCH-COSTO',dia,'MXN',138611.95,0,138611.95,'Vigente');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES (cuenta,empresa,'Banco QA','BBVA','USD',1000,dia-10);

  IF has_function_privilege('anon','public.revisar_vinculos_nc(uuid,uuid)','execute')
    OR has_table_privilege('authenticated','mcp_privado.atribuciones_nc','INSERT')
    OR has_table_privilege('service_role','mcp_privado.atribuciones_nc','UPDATE')
    OR has_function_privilege('anon','public.confirmar_vinculos_nc(uuid,uuid,text,text)','execute')
    OR NOT has_function_privilege('authenticated','public.confirmar_vinculos_nc(uuid,uuid,text,text)','execute')
    OR has_function_privilege('authenticated','public.mcp_operacion_embarque(text,uuid,text,jsonb)','execute')
  THEN RAISE EXCEPTION 'Permisos de entrada incorrectos'; END IF;

  -- Las subtransacciones revierten cada escenario antes de probar el siguiente.
  BEGIN
    PERFORM pg_temp.documentos_nc(empresa,cliente,emb,emb,fac,nc,timbre,dia,true);
    vista:=public.revisar_vinculos_nc(fac,nc);
    IF vista->>'estado' IS DISTINCT FROM 'bloqueada' OR (vista->'bloqueos' ? 'ambiguo') IS NOT TRUE
    THEN RAISE EXCEPTION 'Se eligió entre dos fletes indistinguibles: %',vista; END IF;
    BEGIN
      PERFORM public.confirmar_vinculos_nc(fac,nc,vista->>'revision',motivo);
      RAISE EXCEPTION 'Se confirmó una propuesta ambigua';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_BLOQUEO' THEN RAISE; END IF;
    END;
    RAISE SQLSTATE 'QA001';
  EXCEPTION WHEN SQLSTATE 'QA001' THEN NULL;
  END;

  -- La descripción de un envío sin BL House omite el segmento completo.
  BEGIN
    UPDATE public.embarques SET bl_house=NULL WHERE id=emb;
    PERFORM pg_temp.documentos_nc(empresa,cliente,emb,emb,fac,nc,timbre,dia);
    IF public.revisar_vinculos_nc(fac,nc)->>'estado' IS DISTINCT FROM 'bloqueada'
    THEN RAISE EXCEPTION 'Se ignoró una referencia distinta en la nota'; END IF;
    UPDATE public.factura_notas_credito SET conceptos=replace(conceptos::text,' · BL/H: QA-H-373','')::jsonb WHERE id=nc;
    IF public.revisar_vinculos_nc(fac,nc)->>'estado' IS DISTINCT FROM 'disponible'
    THEN RAISE EXCEPTION 'No se reconoció el encabezado con sólo Master'; END IF;
    RAISE SQLSTATE 'QA001';
  EXCEPTION WHEN SQLSTATE 'QA001' THEN NULL;
  END;

  -- Web. Sólo se acredita el flete. La otra venta debe recuperar su base completa.
  BEGIN
    PERFORM pg_temp.documentos_nc(empresa,cliente,emb,otro_emb,fac,nc,timbre,dia);
    IF (SELECT round(v.venta_doc,2) FROM public._venta_facturada_por_embarque(empresa) v WHERE v.embarque_id=otro_emb)
       IS DISTINCT FROM 121.31 THEN RAISE EXCEPTION 'No se reprodujo el prorrateo previo'; END IF;
    vista:=public.revisar_vinculos_nc(fac,nc);
    IF vista->>'estado' IS DISTINCT FROM 'disponible' THEN RAISE EXCEPTION 'Web sin propuesta: %',vista; END IF;
    BEGIN
      PERFORM public.confirmar_vinculos_nc(fac,nc,repeat('0',64),motivo);
      RAISE EXCEPTION 'Se aceptó una revisión ajena';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.confirmar_vinculos_nc(fac,nc,vista->>'revision','corto');
      RAISE EXCEPTION 'Se aceptó una justificación incompleta';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_DATOS' THEN RAISE; END IF;
    END;
    antes:=pg_temp.huella_nc(empresa);
    respuesta:=public.confirmar_vinculos_nc(fac,nc,vista->>'revision',motivo);
    IF respuesta->>'estado' IS DISTINCT FROM 'vinculada' OR respuesta->>'acuse' IS NULL
       OR (public.confirmar_vinculos_nc(fac,nc,vista->>'revision',motivo)->>'acuse') IS DISTINCT FROM respuesta->>'acuse'
       OR (SELECT round(v.venta_doc,2) FROM public._venta_facturada_por_embarque(empresa) v WHERE v.embarque_id=otro_emb)
          IS DISTINCT FROM 125
       OR (SELECT round(v.venta_doc,2) FROM public._venta_facturada_por_embarque(empresa) v WHERE v.embarque_id=emb)
          IS DISTINCT FROM 8118.90
       OR (public.pnl_financiero_embarque(otro_emb)#>>'{venta,real_mxn}')::numeric IS DISTINCT FROM 2119.50
       OR (public.pnl_financiero_embarque(emb)#>>'{venta,real_mxn}')::numeric IS DISTINCT FROM 137664.0684
       OR pg_temp.huella_nc(empresa) IS DISTINCT FROM antes
    THEN RAISE EXCEPTION 'Web no atribuyó exactamente la NC al embarque del flete: %',respuesta; END IF;
    -- 8,120 caben en el saldo de la factura, pero superan el flete neto de 8,118.90.
    BEGIN
      INSERT INTO public.factura_notas_credito (organization_id,factura_id,folio,fecha_emision,
        motivo,estado,moneda,tipo_cambio,monto,conceptos)
      SELECT empresa,fac,'NC26',dia,'Descuento','Borrador','USD',16.956,8120,
        jsonb_build_array(jsonb_build_object('concepto_factura_id',id,'cantidad',1,'precio_unitario',8120))
      FROM public.conceptos_factura WHERE factura_id=fac AND clave_sat='78101702';
      RAISE EXCEPTION 'El crédito histórico no se descontó del cupo del flete';
    EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE 'LC_NC_EXCEDE_CONCEPTO%' THEN RAISE; END IF;
    END;
    RAISE SQLSTATE 'QA001';
  EXCEPTION WHEN SQLSTATE 'QA001' THEN NULL;
  END;

  PERFORM pg_temp.documentos_nc(empresa,cliente,emb,emb,fac,nc,timbre,dia);
  INSERT INTO public.pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
    monto_aplicado_factura,cuenta_bancaria_id)
    VALUES (empresa,fac,dia,8259.55,'USD',16.956,8259.55,cuenta);
  PERFORM public.asegurar_movimiento_cobro_factura((SELECT id FROM public.pagos_factura WHERE factura_id=fac));
  INSERT INTO public.mcp_accesos(id,org,persona,perfil,preparar,huella,vence)
    VALUES (acceso,empresa,actor,public._mcp_perfil(empresa,actor),true,huella,clock_timestamp()+interval '1 hour');
  antes:=pg_temp.huella_nc(empresa);
  p:=public.pnl_financiero_embarque(emb);
  SELECT mcp_privado.rentabilidad(e,9) INTO STRICT resumen FROM public.embarques e WHERE id=emb;
  IF (p#>>'{venta,real_mxn}')::numeric IS DISTINCT FROM 139719.9834
    OR (p#>>'{venta,pdte_cobro_mxn}')::numeric IS DISTINCT FROM 0
    OR (p#>>'{ingresos_documentacion,repartos_provisionales}')::int IS DISTINCT FROM 1
    OR p->>'utilidad_mxn' IS NOT NULL OR resumen->>'utilidadMxn' IS NOT NULL
    OR (resumen->'motivos' ? 'reparto_provisional') IS NOT TRUE
    OR (SELECT count(*) FROM public.bbva_movimientos WHERE organization_id=empresa)<>1
  THEN RAISE EXCEPTION 'Se esperaba venta provisional con cobro único: %',resumen; END IF;

  vista:=public.revisar_vinculos_nc(fac,nc);
  IF vista->>'estado' IS DISTINCT FROM 'disponible' OR vista->>'acuse' IS NOT NULL
     OR (vista#>>'{renglones,0,base}')::numeric IS DISTINCT FROM 251.10
     OR (vista#>>'{renglones,1,base}')::numeric IS DISTINCT FROM 3.75
     OR jsonb_array_length(vista->'renglones')<>2
     OR EXISTS (SELECT FROM jsonb_array_elements(vista->'renglones') r
       WHERE NOT EXISTS (SELECT FROM public.conceptos_factura c
         WHERE c.id=(r->>'concepto')::uuid AND c.factura_id=fac AND c.clave_sat=r->>'clave'
           AND c.precio_unitario*0.03=(r->>'base')::numeric))
  THEN RAISE EXCEPTION 'Correspondencia de conceptos incorrecta: %',vista; END IF;
  -- Una confirmación antes válida no puede revivir una nota cancelada entre pasos.
  BEGIN
    UPDATE public.factura_notas_credito SET estado='Cancelada' WHERE id=nc;
    PERFORM public.confirmar_vinculos_nc(fac,nc,vista->>'revision',motivo);
    RAISE EXCEPTION 'Se aplicó la revisión anterior a una cancelación';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT IN ('MCP_VERSION','MCP_BLOQUEO') THEN RAISE; END IF;
  END;
  FOREACH sujeto IN ARRAY ARRAY[ajeno,operador] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',sujeto,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.revisar_vinculos_nc(fac,nc);
      RAISE EXCEPTION 'Se expuso una nota a otra empresa o a un rol operativo';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM public.confirmar_vinculos_nc(fac,nc,vista->>'revision',motivo);
      RAISE EXCEPTION 'Se permitió la confirmación a un usuario sin atribuciones';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;

  -- MCP. El permiso de vincular compras no permite decidir ni consultar la atribución de ventas.
  PERFORM set_config('request.jwt.claims',sesion,true);
  permisos:=public.configurar_operaciones_mcp(acceso,ARRAY['vincular']);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  BEGIN
    PERFORM public.mcp_operacion_embarque(huella,NULL,'revisar_nc',pedido);
    RAISE EXCEPTION 'El permiso de Compras expuso una NC de Ventas';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims',sesion,true);
  PERFORM public.configurar_operaciones_mcp(acceso,ARRAY['atribuir_nc'],(permisos->>'revision')::uuid);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  ficha:=public.mcp_operacion_embarque(huella,NULL,'revisar_nc',pedido);
  IF ficha->>'estado' IS DISTINCT FROM 'disponible' OR (ficha->>'nota')::uuid IS DISTINCT FROM nc
    OR ficha->'renglones' IS DISTINCT FROM vista->'renglones'
    OR ficha->>'revision' IS NULL OR pg_temp.huella_nc(empresa) IS DISTINCT FROM antes
  THEN RAISE EXCEPTION 'La vista previa por UUID fiscal difiere de la web: %',ficha; END IF;
  decision:=pedido||jsonb_build_object('revision',ficha->'revision','motivo',motivo,
    'autorizacion','VINCULAR NOTA DE CREDITO');
  BEGIN
    PERFORM public.mcp_operacion_embarque(huella,NULL,'atribuir_nc',
      decision||jsonb_build_object('revision',vista->'revision'));
    RAISE EXCEPTION 'MCP aceptó la versión de la revisión web';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.mcp_operacion_embarque(huella,NULL,'atribuir_nc',decision||'{"autorizacion":"VINCULAR COSTO"}');
    RAISE EXCEPTION 'Se aceptó la confirmación de otra operación';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT IN ('MCP_DATOS','MCP_VERSION') THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.mcp_accesos SET revocado=clock_timestamp() WHERE id=acceso;
    PERFORM public.mcp_operacion_embarque(huella,NULL,'atribuir_nc',decision);
    RAISE EXCEPTION 'Se aceptó una conexión revocada';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  respuesta:=public.mcp_operacion_embarque(huella,NULL,'atribuir_nc',decision);
  IF respuesta->>'estado' IS DISTINCT FROM 'vinculada' OR respuesta->>'acuse' IS NULL
    OR (public.mcp_operacion_embarque(huella,NULL,'atribuir_nc',decision)->>'acuse') IS DISTINCT FROM respuesta->>'acuse'
    OR (public.mcp_operacion_embarque(huella,NULL,'revisar_nc',pedido)->>'acuse') IS DISTINCT FROM respuesta->>'acuse'
  THEN RAISE EXCEPTION 'MCP no recuperó el mismo acuse: %',respuesta; END IF;

  PERFORM set_config('request.jwt.claims',sesion,true);
  -- Si ambos revisaron y MCP ya confirmó, el intento web recupera el único acuse.
  ficha:=public.confirmar_vinculos_nc(fac,nc,vista->>'revision',motivo);
  IF (public.revisar_vinculos_nc(fac,nc)->>'acuse') IS DISTINCT FROM respuesta->>'acuse'
     OR ficha->>'acuse' IS DISTINCT FROM respuesta->>'acuse'
     OR (SELECT count(*) FROM public.bitacora_actividad b WHERE b.entidad_id=nc
           AND b.accion='vincular_conceptos_nc')<>1
     OR NOT EXISTS (SELECT FROM public.bitacora_actividad b WHERE b.entidad_id=nc
           AND b.accion='vincular_conceptos_nc' AND b.usuario_id=actor AND b.organization_id=empresa
           AND b.detalles->>'canal'='mcp' AND b.detalles->>'acuse'=respuesta->>'acuse')
     OR pg_temp.huella_nc(empresa) IS DISTINCT FROM antes
     OR (SELECT state FROM public.lp_connections WHERE org=empresa) IS DISTINCT FROM 'paused'
  THEN RAISE EXCEPTION 'Cambió el acuse, el CFDI, la venta, el banco o la cola contable'; END IF;
  p:=public.pnl_financiero_embarque(emb);
  SELECT mcp_privado.rentabilidad(e,9) INTO STRICT resumen FROM public.embarques e WHERE id=emb;
  IF (p#>>'{ingresos_documentacion,repartos_provisionales}')::int IS DISTINCT FROM 0
     OR (p#>>'{venta,real_mxn}')::numeric IS DISTINCT FROM 139719.9834
     OR (p#>>'{venta,pdte_cobro_mxn}')::numeric IS DISTINCT FROM 0
     OR (p->>'utilidad_mxn')::numeric IS DISTINCT FROM 1108.03
     OR (resumen->>'utilidadMxn')::numeric IS DISTINCT FROM 1108.03
     OR (resumen->>'margenPct')::numeric IS DISTINCT FROM 0.7930
     OR resumen->>'debajoDelMinimo' IS DISTINCT FROM 'true'
     OR (SELECT v.venta_doc FROM public._venta_facturada_por_embarque(empresa) v WHERE v.embarque_id=emb)
        IS DISTINCT FROM 8240.15
     OR NOT (p->'por_concepto' @> '[{"concepto":"flete maritimo","real_mxn":137664.0684},
                                    {"concepto":"cargos destino","real_mxn":2055.915}]'::jsonb)
  THEN RAISE EXCEPTION 'Utilidad o reparto incorrecto: % / %',p,resumen; END IF;
END $caso$;
ROLLBACK;
