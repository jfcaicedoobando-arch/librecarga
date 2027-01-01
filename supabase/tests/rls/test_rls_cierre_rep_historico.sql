-- Comprobar el cierre y los dos lectores MCP con los mismos datos ficticios.
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $pruebas$
DECLARE
  fx record; caso record; acceso public.mcp_accesos;
  cli uuid:=gen_random_uuid(); emb uuid:=gen_random_uuid(); fac uuid:=gen_random_uuid();
  cont uuid:=gen_random_uuid(); historico uuid:=gen_random_uuid(); cobro uuid:=gen_random_uuid();
  otra_factura uuid:=gen_random_uuid(); nota uuid:=gen_random_uuid(); compra uuid:=gen_random_uuid();
  antes jsonb; resultado jsonb; rep jsonb; alertas jsonb; vista jsonb; bloqueos jsonb;
  esperados uuid[];
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('CIERRE-REP');
  acceso.id:=gen_random_uuid(); acceso.org:=fx.org_a; acceso.persona:=fx.admin_a;
  acceso.perfil:='{"rol":"admin_org"}';
  INSERT INTO public.clientes(id,organization_id,nombre,rfc,email)
    VALUES(cli,fx.org_a,'Cliente ficticio','AAA010101AAA','cierre-rep@example.test');

  -- Sembrar estados históricos sin disparar ni recalcular operaciones reales.
  SET LOCAL session_replication_role=replica;
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_servicio,sin_comision)
    VALUES(emb,fx.org_a,cli,'ELREP0101','Marítimo','Importación','Por liquidar','FCL',true);
  INSERT INTO public.embarque_contenedores(id,organization_id,embarque_id,numero_contenedor,peso_kg,
    volumen_m3,fecha_descarga,fecha_devolucion)
    VALUES(cont,fx.org_a,emb,'LABU0000777',5,2,current_date-2,current_date-1);
  INSERT INTO public.documentos_embarque(organization_id,embarque_id,nombre,estado,archivo)
    VALUES(fx.org_a,emb,'Bill of Lading (BL Master)','No aplica',NULL),
          (fx.org_a,emb,'Bill of Lading (BL House)','No aplica',NULL),
          (fx.org_a,emb,'Factura comercial','Validado','documento-qa.pdf');
  INSERT INTO public.proveedor_facturas(id,organization_id,embarque_id,proveedor_id,folio_interno,folio_proveedor,
    categoria_presupuesto_id,subtotal,total,estado,estado_aprobacion)
    VALUES(compra,fx.org_a,emb,gen_random_uuid(),'QA-COMPRA','QA-PROV',gen_random_uuid(),30,30,'Pagada','aprobada');
  INSERT INTO public.pagos_proveedor(organization_id,proveedor_factura_id,monto,monto_en_moneda_factura)
    VALUES(fx.org_a,compra,30,30);
  INSERT INTO public.facturas(id,organization_id,embarque_id,cliente_id,numero,fecha_vencimiento,
    moneda,tipo_cambio,subtotal,iva,total,estado,metodo_pago)
    VALUES(fac,fx.org_a,emb,cli,'QA-PPD',current_date+10,'USD',20,5720,0,5720,'Pagada','PPD'),
          (otra_factura,fx.org_a,NULL,cli,'QA-OTRA',current_date+10,'USD',20,5720,0,5720,'Pagada','PPD');
  INSERT INTO public.factura_notas_credito(id,organization_id,factura_id,folio,monto,moneda,tipo_cambio,estado,uuid_fiscal)
    VALUES(nota,fx.org_a,fac,'QA-NC',171.60,'USD',20,'Aplicada',gen_random_uuid()::text);
  INSERT INTO public.pagos_factura(id,factura_id,organization_id,fecha_pago,monto,moneda,tipo_cambio,
    monto_aplicado_factura,estado_rep,rep_cancellation_status,rep_cancelado_en,uuid_rep)
    VALUES(historico,fac,fx.org_a,current_date,5720,'USD',20,5720,'Cancelado','accepted',now(),gen_random_uuid()::text),
          (cobro,fac,fx.org_a,current_date,5548.40,'USD',20,5548.40,'Timbrado','none',NULL,gen_random_uuid()::text);

  FOR caso IN SELECT * FROM (VALUES
    -- nombre, importe vigente, estado REP, trámite vigente, bloquear histórico, bloquear vigente
    ('cubierto',           5548.40,'Timbrado', 'none',     false,false),
    ('pendiente',          5548.40,'Pendiente','none',     false,true),
    ('pendiente parcial',  5500.00,'Pendiente','none',     true, true),
    ('error',              5548.40,'Error',    'none',     false,true),
    ('falta un centavo',   5548.39,'Timbrado', 'none',     true, false),
    ('sólo histórico',        NULL,'Timbrado', 'none',     true, false),
    ('NC cubre todo',         NULL,'Timbrado', 'none',     false,false),
    ('NC cancelada',       5548.40,'Timbrado', 'none',     true, false),
    ('NC otra factura',    5548.40,'Timbrado', 'none',     true, false),
    ('NC otra empresa',    5548.40,'Timbrado', 'none',     true, false),
    ('pago otra empresa',  5548.40,'Timbrado', 'none',     true, false),
    ('cancelación abierta',5548.40,'Timbrado', 'pending',  true, false),
    ('en verificación',    5548.40,'Timbrado', 'verifying',true, false),
    ('sin histórico',      5548.40,'Timbrado', 'pending',  false,false),
    ('baja en trámite',    5548.40,'Timbrado', 'none',     true, false),
    ('baja sin aceptar',   5548.40,'Timbrado', 'none',     true, false),
    ('baja sin fecha',     5548.40,'Timbrado', 'none',     true, false),
    ('sin fecha',          5548.40,'Timbrado', 'none',     false,false),
    ('sin factura costo',  5548.40,'Timbrado', 'none',     false,false)
  ) AS t(nombre,importe,estado,tramite,bloquea_historico,bloquea_cobro) LOOP
    SET LOCAL session_replication_role=replica;
    UPDATE public.pagos_factura SET
      estado_rep=caso.estado, rep_cancellation_status=caso.tramite,
      monto=coalesce(caso.importe,5548.40), monto_aplicado_factura=coalesce(caso.importe,5548.40),
      deleted_at=CASE WHEN caso.importe IS NULL THEN now() END,
      organization_id=CASE WHEN caso.nombre='pago otra empresa' THEN fx.org_b ELSE fx.org_a END
    WHERE id=cobro;
    UPDATE public.pagos_factura SET
      deleted_at=CASE WHEN caso.nombre='sin histórico' THEN now() END,
      rep_cancellation_status=CASE caso.nombre
        WHEN 'baja en trámite' THEN 'pending' WHEN 'baja sin aceptar' THEN 'none' ELSE 'accepted' END,
      rep_cancelado_en=CASE WHEN caso.nombre<>'baja sin fecha' THEN now() END
    WHERE id=historico;
    UPDATE public.factura_notas_credito SET
      estado=CASE WHEN caso.nombre='NC cancelada' THEN 'Cancelada' ELSE 'Aplicada' END::public.estado_nota_credito,
      monto=CASE WHEN caso.nombre='NC cubre todo' THEN 5720 ELSE 171.60 END,
      factura_id=CASE WHEN caso.nombre='NC otra factura' THEN otra_factura ELSE fac END,
      organization_id=CASE WHEN caso.nombre='NC otra empresa' THEN fx.org_b ELSE fx.org_a END
    WHERE id=nota;
    UPDATE public.embarque_contenedores SET fecha_devolucion=CASE WHEN caso.nombre<>'sin fecha' THEN current_date-1 END
    WHERE id=cont;
    IF caso.nombre='sin factura costo' THEN
      INSERT INTO public.conceptos_costo(organization_id,embarque_id,concepto,monto)
        VALUES(fx.org_a,emb,'Costo sin soporte',10);
    END IF;
    SET LOCAL session_replication_role=origin;

    SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) INTO antes FROM public.pagos_factura p WHERE p.factura_id=fac;
    PERFORM pg_temp.as_user(fx.admin_a);
    resultado:=public.validar_cierre_embarque(emb);
    PERFORM pg_temp.as_postgres();
    PERFORM pg_temp.as_service_role();
    SELECT x INTO STRICT rep FROM jsonb_array_elements(resultado->'checks') x WHERE x->>'regla'='rep_timbrados';
    esperados:=array_remove(ARRAY[CASE WHEN caso.bloquea_historico THEN historico END,
                                  CASE WHEN caso.bloquea_cobro THEN cobro END],NULL);
    PERFORM pg_temp.assert((rep->'ok'=to_jsonb(cardinality(esperados)=0)
      AND rep#>'{detalle,pendientes}'=to_jsonb(cardinality(esperados))
      AND rep#>'{detalle,ids}' @> to_jsonb(esperados)
      AND jsonb_array_length(rep#>'{detalle,ids}')=cardinality(esperados)) IS TRUE,
      caso.nombre||' · pendientes REP incorrectos '||rep::text);
    SELECT coalesce(jsonb_agg(x->>'regla' ORDER BY x->>'regla'),'[]') INTO bloqueos
      FROM jsonb_array_elements(resultado->'checks') x WHERE x->>'ok' IS DISTINCT FROM 'true';
    alertas:=mcp_privado.alertas(acceso,jsonb_build_object('embarque',emb,'soloAlertas',false));
    SELECT mcp_privado.vista_cierre(e) INTO STRICT vista FROM public.embarques e WHERE e.id=emb;
    PERFORM pg_temp.assert((alertas#>'{filas,0,bloqueos}'=bloqueos AND vista->'bloqueos'=bloqueos) IS TRUE,
      caso.nombre||' · diferencias entre validación, alertas y vista previa '||bloqueos::text);
    alertas:=mcp_privado.alertas(acceso,'{"soloSinBloqueosCierre":true}');
    PERFORM pg_temp.assert(((alertas->'filas' @> jsonb_build_array(jsonb_build_object('id',emb)))
      = (bloqueos='[]'::jsonb)) IS TRUE,
      caso.nombre||' · el filtro de expedientes sin bloqueos difiere del detalle');
    IF caso.nombre IN ('cubierto','sin histórico') THEN
      PERFORM pg_temp.assert((resultado->>'puede_cerrar'='true' AND bloqueos='[]'::jsonb
        AND vista#>'{saldos,cxc_cobrada}' @> '[{"moneda":"USD","saldo":0,"pagado":5548.40,"notas_credito":171.60}]') IS TRUE,
        'El pago vigente y la nota cubren la factura '||resultado::text);
    ELSIF caso.nombre='sin fecha' THEN
      PERFORM pg_temp.assert(bloqueos ? 'contenedores_fechas_completas','No omitir fechas del contenedor');
    ELSIF caso.nombre='sin factura costo' THEN
      PERFORM pg_temp.assert(bloqueos ? 'costo_conceptos_con_factura','No omitir costo sin factura');
    ELSIF cardinality(esperados)>0 THEN
      PERFORM pg_temp.assert((resultado->>'puede_cerrar'='false') IS TRUE,caso.nombre||' · se permitió cerrar');
    END IF;
    PERFORM pg_temp.assert((antes=(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id)
      FROM public.pagos_factura p WHERE p.factura_id=fac)) IS TRUE,caso.nombre||' · se alteró el historial');
    PERFORM pg_temp.as_postgres();
  END LOOP;
END $pruebas$;
ROLLBACK;
