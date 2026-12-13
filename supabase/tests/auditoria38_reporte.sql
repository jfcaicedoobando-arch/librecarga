BEGIN;
\i supabase/tests/rls/_helpers.sql
DO $probe$
DECLARE
  fx record; cli uuid := gen_random_uuid(); embar uuid; prov uuid := gen_random_uuid();
  pf uuid; k integer; mon public.moneda; reporte jsonb;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('AUD-154');
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES (cli,fx.org_a,'Empresa control','test@example.invalid');
  INSERT INTO proveedores(id,organization_id,nombre,categoria,subtipo_gasto) VALUES (prov,fx.org_a,'Proveedor control','GastoOperativo','Otros');
  FOR k IN 1..6 LOOP
    embar:=gen_random_uuid(); pf:=gen_random_uuid();
    INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_servicio,tipo_carga,tipo_cambio_usd,fecha_llegada_real)
      VALUES(embar,fx.org_a,cli,'ELTQA00'||k,'Marítimo','Importación','Entregado','FCL',CASE WHEN k=1 THEN 'Carga General' ELSE 'FCL' END,CASE WHEN k<>6 THEN 20 END,CURRENT_DATE-3);
    IF k IN (1,2) THEN
      INSERT INTO embarque_contenedores(organization_id,embarque_id,numero_contenedor) VALUES (fx.org_a,embar,'MSCU123456'||k);
      INSERT INTO conceptos_costo(organization_id,embarque_id,proveedor_id,concepto,monto,moneda) SELECT fx.org_a,embar,prov,'Maniobra',300000,'MXN' FROM generate_series(1,2);
      INSERT INTO conceptos_venta(organization_id,embarque_id,descripcion,precio_unitario,total,moneda) VALUES (fx.org_a,embar,'Flete',100000,100000,'MXN');
    ELSE
      mon:=CASE WHEN k IN (3,6) THEN 'USD'::public.moneda ELSE 'MXN'::public.moneda END;
      INSERT INTO proformas(id,organization_id,embarque_id,cliente_id,numero,cliente_nombre,expediente,subtotal_mxn,total_mxn,subtotal_usd,total_usd,created_at,fecha_emision,estado_proforma,estado_aprobacion)
       VALUES(pf,fx.org_a,embar,cli,'PF-AUD-'||k,'Control','ELTQA00'||k, CASE WHEN k IN (3,6) THEN 0 ELSE 100 END,CASE WHEN k IN (3,6) THEN 0 ELSE 100 END,CASE WHEN k IN (3,6) THEN 100 ELSE 0 END,CASE WHEN k IN (3,6) THEN 100 ELSE 0 END,now()-make_interval(days=>CASE WHEN k=5 THEN 0 ELSE 80 END), CURRENT_DATE-CASE WHEN k=5 THEN 0 ELSE 80 END,'pendiente','aprobada');
      INSERT INTO conceptos_venta(organization_id,embarque_id,descripcion,precio_unitario,total,moneda,proforma_id) VALUES (fx.org_a,embar,'Flete',100,100,mon,pf);
    END IF;
  END LOOP;
  PERFORM pg_temp.as_user(fx.admin_a);
  reporte:=public.auditoria_embarques_org();
  IF (SELECT count(*) FROM jsonb_array_elements(reporte->'hallazgos') h
        WHERE h->>'regla' = 'costos_repetidos') <> 2 THEN
    RAISE EXCEPTION 'AUD-03: faltan los costos repetidos';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(reporte->'hallazgos') h
        WHERE h->>'regla' = 'contenedor_datos_incompletos') <> 2 THEN
    RAISE EXCEPTION 'AUD-04: el tipo de carga ocultó un contenedor FCL';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(reporte->'hallazgos') h
        WHERE h->>'regla' = 'proforma_vencida' AND (h->>'monto_mxn')::numeric =
          CASE h->>'expediente' WHEN 'ELTQA003' THEN 2000 WHEN 'ELTQA004' THEN 100 END) <> 2
     OR (SELECT count(*) FROM jsonb_array_elements(reporte->'hallazgos') h
           WHERE h->>'regla' = 'proforma_vencida') <> 3
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(reporte->'hallazgos') h
         WHERE h->>'regla' = 'proforma_vencida' AND h->>'expediente' = 'ELTQA006'
           AND h->>'monto_mxn' IS NULL AND h->>'detalle' LIKE '%Falta tipo de cambio%') THEN
    RAISE EXCEPTION 'AUD-02: proformas vencidas o sus importes incorrectos';
  END IF;
  PERFORM pg_temp.as_user(fx.admin_b);
  IF (public.auditoria_embarques_org()->>'total_hallazgos')::int <> 0 THEN
    RAISE EXCEPTION 'El control de organización no coincide';
  END IF;
END;
$probe$;
ROLLBACK;
