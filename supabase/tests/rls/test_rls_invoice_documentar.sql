-- 0222 delega la autorización de lectura y escritura a invoice_documentar_previo.
-- Ambas organizaciones tienen conciliación habilitada y el mismo rol financiero.
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $$
DECLARE
  fx record;
  proveedor uuid := gen_random_uuid();
  factura uuid := gen_random_uuid();
  categoria uuid := gen_random_uuid();
  datos jsonb := '{"pais":"chn","identificacion":"QA","beneficiario":"Proveedor",
                   "transporte":"Guía","fin_servicio":"2025-01-01","comprobante":"Prueba"}';
  expediente jsonb;
  intento jsonb;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('invoice-scope', 'contador');
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES
    (fx.org_a,'AAA010101AAA','2025-01-01','paused',true),
    (fx.org_b,'BBB010101BBB','2025-01-01','paused',true);
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
    VALUES(proveedor,fx.org_a,'Proveedor de prueba','Logistico','Naviera','Extranjero');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre)
    VALUES(categoria,fx.org_a,'Flete de prueba');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,
    folio_proveedor,moneda,tipo_cambio_usd,subtotal,iva,total,estado,fecha_emision)
    VALUES(factura,fx.org_a,proveedor,categoria,'QA-INVOICE','USD',20,40,0,40,'Vigente','2025-01-02');

  PERFORM pg_temp.as_user(fx.admin_a);
  expediente := public.invoice_documentar(factura,datos);
  PERFORM pg_temp.assert((expediente->>'pais' = 'CHN') IS TRUE
    AND public.invoice_documentar(factura) IS NOT DISTINCT FROM expediente,
    'Contabilidad puede documentar y consultar una factura de su empresa');
  PERFORM pg_temp.as_postgres();

  PERFORM pg_temp.as_user(fx.admin_b);
  FOREACH intento IN ARRAY ARRAY[NULL::jsonb, datos] LOOP
    BEGIN
      PERFORM public.invoice_documentar(factura,intento);
      RAISE EXCEPTION 'Otra organización pudo consultar o documentar la factura';
    EXCEPTION WHEN no_data_found THEN
      NULL; -- El SELECT INTO STRICT trata la factura ajena como inexistente.
    END;
  END LOOP;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.assert((SELECT count(*) = 1 AND bool_and(to_jsonb(i) - 'autor' = expediente
      AND i.autor = fx.admin_a) FROM public.invoice_expediente i WHERE i.factura_id = factura) IS TRUE,
    'El expediente conserva una sola versión y su autor original');
END;
$$;

ROLLBACK;
