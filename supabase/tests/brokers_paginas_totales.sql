-- RC-003/004. Datos sintéticos para probar las tres páginas sin tocar los RPC históricos.
BEGIN;
DO $$
DECLARE
  tenant uuid:='c1234500-0000-4000-8000-000000000001';
  actor uuid:='c1234500-0000-4000-8000-000000000002';
  bkr uuid:='c1234500-0000-4000-8000-000000000003';
  cli uuid; factura uuid; payment uuid; commission uuid; i int;
BEGIN
  INSERT INTO organizations(id,nombre) VALUES(tenant,'Broker solo local');
  INSERT INTO auth.users(id,email) VALUES(actor,'solo-broker@example.invalid');
  INSERT INTO user_roles(user_id,role) VALUES(actor,'broker') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO crm_brokers(id,organization_id,user_id,nombre,email,comision_pct) VALUES(bkr,tenant,actor,'Broker QA','solo-broker@example.invalid',10);
  INSERT INTO crm_empresas(organization_id,nombre,broker_id)
    SELECT tenant,'Asignada '||lpad(i1::text,3,'0'),bkr FROM generate_series(1,501) i1;
  INSERT INTO crm_empresas(organization_id,nombre)
    SELECT tenant,'Peticion '||lpad(i1::text,3,'0') FROM generate_series(1,101) i1;
  INSERT INTO crm_broker_solicitudes(organization_id,broker_id,empresa_id,rol_contacto,relacion,tiempo_cierre,created_at)
    SELECT tenant,bkr,e.id,'Director','Contacto','Dos meses',now() - (right(e.nombre,3)::int)*interval '1 hour' FROM crm_empresas e WHERE e.organization_id=tenant AND e.broker_id IS NULL;
  INSERT INTO clientes(organization_id,nombre,email) VALUES(tenant,'Cliente local','solo-cliente@example.invalid') RETURNING id INTO cli;
  WITH etapa AS (
    INSERT INTO crm_etapas_pipeline(organization_id,nombre,orden) VALUES(tenant,'Etapa QA local',987) RETURNING id
  ), oportunidades AS (
    INSERT INTO crm_oportunidades(organization_id,nombre,cliente_id,etapa_id)
    SELECT tenant,'Venta '||n,cli,etapa.id FROM etapa,generate_series(1,2) n RETURNING id
  )
  INSERT INTO crm_oportunidad_empresa(organization_id,oportunidad_id,empresa_id)
    SELECT tenant,op.id,e.id FROM oportunidades op,crm_empresas e
      WHERE e.organization_id=tenant AND e.nombre='Asignada 501';
  INSERT INTO facturas(organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,moneda,tipo_cambio,subtotal,iva,total,estado)
    VALUES(tenant,cli,'Cliente local','LC-QA-1',fecha_negocio_mx(),fecha_negocio_mx()+30,'MXN',1,60000,0,60000,'Emitida') RETURNING id INTO factura;
  FOR i IN 1..501 LOOP
    INSERT INTO pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,referencia)
      VALUES(tenant,factura,fecha_negocio_mx(),100,'MXN',1,100,'Transferencia','LOCAL-'||i) RETURNING id INTO payment;
    SELECT id INTO commission FROM comisiones_devengadas WHERE pago_factura_id=payment;
    IF commission IS NULL THEN
      INSERT INTO comisiones_devengadas(organization_id,pago_factura_id,factura_id,estado) VALUES(tenant,payment,factura,'Devengada') RETURNING id INTO commission;
    END IF;
    INSERT INTO comisiones_broker(organization_id,comision_devengada_id,pago_factura_id,factura_id,broker_id,utilidad_prorrateada_mxn,porcentaje_aplicado,comision_mxn,created_at)
      VALUES(tenant,commission,payment,factura,bkr,100,10,10,now());
  END LOOP;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','c1234500-0000-4000-8000-000000000002'::text,'role','authenticated')::text,true);
DO $prueba$
DECLARE
  n integer;
  hoja jsonb;
  encontrada boolean;
BEGIN
  FOR n IN 0..10 LOOP
    hoja := public.broker_mis_comisiones_pagina(n);
    IF (hoja->>'total')::int <> 501 OR (hoja#>>'{totales,pendiente}')::numeric <> 5010
      OR jsonb_array_length(hoja->'filas') <> least(50,501-50*n) THEN
      RAISE EXCEPTION 'Comisiones incorrectas en la página %',n;
    END IF;
    hoja := public.broker_mis_empresas_pagina(n);
    IF (hoja->>'total')::int <> 501 OR jsonb_array_length(hoja->'filas') <> least(50,501-50*n)
      OR (hoja#>>'{filas,0,nombre}') IS DISTINCT FROM ('Asignada '||lpad((n*50+1)::text,3,'0')) THEN
      RAISE EXCEPTION 'Empresas incorrectas en la página %',n;
    END IF;
  END LOOP;
  IF jsonb_array_length(hoja#>'{filas,0,oportunidades}') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'La empresa 501 debe conservar las dos oportunidades en la misma página';
  END IF;
  SELECT count(DISTINCT fila->>'id') = 501 INTO encontrada
    FROM generate_series(0,10) pagina CROSS JOIN LATERAL jsonb_array_elements(public.broker_mis_comisiones_pagina(pagina)->'filas') fila;
  IF NOT encontrada THEN RAISE EXCEPTION 'Hay comisiones repetidas o ausentes'; END IF;
  hoja := public.broker_mis_solicitudes_pagina(2);
  IF hoja->>'total' IS DISTINCT FROM '101' OR hoja#>>'{filas,0,empresa}' IS DISTINCT FROM 'Peticion 101'
    OR jsonb_array_length(hoja->'filas') <> 1 THEN RAISE EXCEPTION 'Falta la solicitud pendiente 101'; END IF;
  IF public.broker_mis_comisiones_pagina(11)->'filas' IS DISTINCT FROM '[]'::jsonb
    OR public.broker_mis_empresas_pagina(11)->>'total' IS DISTINCT FROM '501'
    OR public.broker_mis_solicitudes_pagina(3)->>'total' IS DISTINCT FROM '101'
    THEN RAISE EXCEPTION 'La página vacía debe conservar el total'; END IF;
END $prueba$;
RESET ROLE;
DO $mezcla$
DECLARE
  tenant uuid:='c1234500-0000-4000-8000-000000000001';
  bkr uuid:='c1234500-0000-4000-8000-000000000003';
  pagada uuid;
  pendiente uuid;
BEGIN
  INSERT INTO public.liquidaciones_broker(organization_id,broker_id,periodo,total_mxn,estado)
    VALUES(tenant,bkr,'2026-10',10.03,'Pagado') RETURNING id INTO pagada;
  INSERT INTO public.liquidaciones_broker(organization_id,broker_id,periodo,total_mxn)
    VALUES(tenant,bkr,'2026-11',10.07) RETURNING id INTO pendiente;
  UPDATE public.comisiones_broker c SET
    estado=CASE WHEN p.referencia='LOCAL-3' THEN 'Cancelada' ELSE 'Liquidada' END::public.estado_comision,
    comision_mxn=CASE p.referencia WHEN 'LOCAL-1' THEN 10.03 WHEN 'LOCAL-2' THEN 10.07 ELSE 10 END,
    liquidacion_id=CASE p.referencia WHEN 'LOCAL-1' THEN pagada WHEN 'LOCAL-2' THEN pendiente END
  FROM public.pagos_factura p WHERE c.pago_factura_id=p.id AND c.broker_id=bkr AND p.referencia IN ('LOCAL-1','LOCAL-2','LOCAL-3');
END $mezcla$;
SET LOCAL ROLE authenticated;
DO $mezcla$
BEGIN
  IF public.broker_mis_comisiones_pagina(10)->'totales' IS DISTINCT FROM
    '{"pendiente":4980,"liquidado":10.07,"pagado":10.03}'::jsonb THEN RAISE EXCEPTION 'Totales o centavos incorrectos'; END IF;
END $mezcla$;
SELECT set_config('request.jwt.claims','{"sub":"c1234500-0000-4000-8000-000000000009","role":"authenticated"}',true);
DO $prueba$
BEGIN
  IF public.broker_mis_comisiones_pagina(0)#>>'{totales,pendiente}' IS DISTINCT FROM '0'
    OR public.broker_mis_empresas_pagina(0)->>'total' IS DISTINCT FROM '0'
    OR public.broker_mis_solicitudes_pagina(0)->>'total' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'No se deben compartir registros entre brokers'; END IF;
END $prueba$;
ROLLBACK;
