-- 104 cierres evaluables con evidencia contable y 3 expedientes de control.
BEGIN;
\i supabase/tests/rls/_helpers.sql

CREATE TEMP TABLE casos_alerta(
  n integer PRIMARY KEY,
  embarque uuid NOT NULL DEFAULT gen_random_uuid(),
  factura uuid NOT NULL DEFAULT gen_random_uuid(),
  compra uuid NOT NULL DEFAULT gen_random_uuid(),
  costo uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TEMP TABLE contexto_alerta(acceso public.mcp_accesos);
INSERT INTO casos_alerta(n) SELECT generate_series(1,107);

DO $fixture$
DECLARE
  fx record;
  cli uuid := gen_random_uuid();
  prov uuid := gen_random_uuid();
  acceso public.mcp_accesos;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('AUDIT-MCP-PERF');
  INSERT INTO public.clientes(id,organization_id,nombre,rfc,email)
    VALUES (cli,fx.org_a,'QA sin datos reales','AAA010101AAA','mcp-perf@example.test');
  acceso.id := gen_random_uuid();
  acceso.org := fx.org_a;
  acceso.persona := fx.admin_a;
  acceso.perfil := '{"rol":"admin_org"}';
  INSERT INTO contexto_alerta VALUES (acceso);

  -- Semilla de hechos contables históricos, igual que el fixture RLS de FCL.
  SET LOCAL session_replication_role = replica;
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,
      tipo_servicio,tipo_carga,eta,sin_comision)
    SELECT embarque, CASE WHEN n=107 THEN fx.org_b ELSE fx.org_a END,
      cli, 'ELFCL'||lpad(n::text,4,'0'),'Marítimo','Importación',
      CASE n WHEN 105 THEN 'En Tránsito' WHEN 106 THEN 'Cerrado'
        ELSE 'Por liquidar' END::public.estado_embarque,
      'FCL','Carga General',mcp_privado.hoy()+n,true
    FROM casos_alerta;
  INSERT INTO public.embarque_contenedores(organization_id,embarque_id,numero_contenedor,
      peso_kg,volumen_m3,fecha_descarga,fecha_devolucion)
    SELECT fx.org_a,embarque,'LABU'||lpad(n::text,7,'0'),20,2,
      current_date-2,CASE WHEN n<>104 THEN current_date-1 END
    FROM casos_alerta WHERE n<=104;
  INSERT INTO public.documentos_embarque(organization_id,embarque_id,nombre,estado,archivo)
    SELECT fx.org_a,embarque,'Factura comercial','Validado','audit.pdf'
    FROM casos_alerta WHERE n<=104;
  INSERT INTO public.documentos_embarque(organization_id,embarque_id,nombre,estado)
    SELECT fx.org_a,embarque,'Otros','Pendiente' FROM casos_alerta WHERE n=104;
  INSERT INTO public.facturas(id,organization_id,embarque_id,cliente_id,numero,fecha_vencimiento,
      moneda,subtotal,iva,total,estado,metodo_pago)
    SELECT factura,fx.org_a,embarque,cli,'AUDMCP-F-'||n,current_date+10,'MXN',
      100,0,100,'Pagada','PUE' FROM casos_alerta WHERE n<=104;
  INSERT INTO public.proveedor_facturas(id,organization_id,embarque_id,proveedor_id,folio_interno,
      folio_proveedor,categoria_presupuesto_id,subtotal,total,estado)
    SELECT compra,fx.org_a,embarque,prov,'AUDMCP-C-'||n,'AUDMCP-P-'||n,gen_random_uuid(),30,30,'Pagada'
    FROM casos_alerta WHERE n<=104;
  INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,concepto,monto,moneda)
    SELECT costo,fx.org_a,embarque,'Transporte',30,'MXN' FROM casos_alerta WHERE n<=104;
  INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto)
    SELECT fx.org_a,compra,costo,30 FROM casos_alerta WHERE n<=104;
  INSERT INTO public.pagos_proveedor(organization_id,proveedor_factura_id,monto,monto_en_moneda_factura,
      es_anticipo_aplicado,es_ajuste)
    SELECT fx.org_a,compra,30,30,false,false FROM casos_alerta WHERE n<=104;
  SET LOCAL session_replication_role = origin;
  PERFORM pg_temp.as_service_role();
END $fixture$;

-- Ejecutar con psql -v medir_alertas=1 para registrar tiempo y buffers.
\if :{?medir_alertas}
EXPLAIN (ANALYZE, BUFFERS)
SELECT mcp_privado.alertas(acceso,'{"soloAlertas":false}') FROM contexto_alerta;
EXPLAIN (ANALYZE, BUFFERS)
SELECT mcp_privado.alertas(acceso,'{"soloSinBloqueosCierre":true}') FROM contexto_alerta;
\endif

DO $verifica$
DECLARE
  a public.mcp_accesos;
  amplia jsonb;
  primera jsonb;
  segunda jsonb;
  bloqueado uuid;
  no_evaluado uuid;
BEGIN
  SELECT (c.acceso).* INTO STRICT a FROM contexto_alerta c;
  SELECT embarque INTO STRICT bloqueado FROM casos_alerta WHERE n=104;
  SELECT embarque INTO STRICT no_evaluado FROM casos_alerta WHERE n=105;
  amplia := mcp_privado.alertas(a,'{}');
  PERFORM pg_temp.assert(amplia->>'total'='2' AND
    amplia#>>'{resumen,activos}'='105' AND amplia#>>'{resumen,alertas}'='3' AND
    amplia#>>'{filas,0,id}'=bloqueado::text AND
    amplia#>'{filas,0,bloqueos}'='["contenedores_fechas_completas","docs_completos"]'::jsonb AND
    amplia#>'{filas,0,motivos}'='["documentos","cierre"]'::jsonb AND
    amplia#>>'{filas,1,id}'=no_evaluado::text AND
    amplia#>'{filas,1,bloqueos}'='null'::jsonb,
    'Consulta general: totales, motivos y cierre no evaluado. Resultado '||amplia::text);
  primera := mcp_privado.alertas(a,'{"soloSinBloqueosCierre":true}');
  segunda := mcp_privado.alertas(a,
    jsonb_build_object('soloSinBloqueosCierre',true,'cursor',primera->>'siguienteCursor'));
  PERFORM pg_temp.assert(primera->>'total'='103' AND segunda->>'total'='103' AND
    primera#>'{resumen}'='{"expedientes":103,"alertas":0,"activos":103}'::jsonb AND
    primera->'resumen'=segunda->'resumen' AND jsonb_array_length(primera->'filas')=100 AND
    jsonb_array_length(segunda->'filas')=3 AND segunda->>'siguienteCursor' IS NULL AND
    (SELECT bool_and(f.value->>'id'=c.embarque::text AND f.value->'bloqueos'='[]'::jsonb)
      FROM jsonb_array_elements((primera->'filas')||(segunda->'filas')) WITH ORDINALITY f(value,n)
      JOIN casos_alerta AS c ON c.n=f.n),
    'Dos páginas de 103 cierres listos, orden estable y sólo expedientes evaluados');
END $verifica$;

ROLLBACK;
