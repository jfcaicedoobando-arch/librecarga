-- Cierre mensual en una sola lectura por conjunto de documentos.
-- No se escriben movimientos, cortes, acuses ni estados de sincronización.
-- Partir solamente del contrato vigente en la revisión del cierre.
DO $previa$
DECLARE
  distinta text;
BEGIN
  SELECT p.proname INTO distinta FROM (VALUES
    ('public.invoice_cobertura(uuid,uuid,date)'::regprocedure,'88e9e39b1dfbb28c1635694c8455d6405c06655c313e09f4fc1d5484978344bd',false),
    ('public.lp_accrual(uuid,text,uuid,date,jsonb)'::regprocedure,'b7b360da42238462001093a3805199dd9aac93b69aa610dc4a4df201ba1c63f4',false),
    ('public.lp_applications(uuid,text,uuid,boolean)'::regprocedure,'f158047739cbfa6dd9fc3050c39353188b3a058c9c6cef643bd0d29b5805be3e',false),
    ('public.lp_balances(uuid,date)'::regprocedure,'e337b55f97012e86da35e0171ac8e40bdbda452772486fb5ded12943cd6b5a36',true),
    ('public.lp_closing_coverage(uuid,date,date)'::regprocedure,'36afa96ddc5a25c3ba8d8bd81d29f53378bfbf6fe10b964a89f9fd98b6903c3e',false),
    ('public.lp_document_split(uuid,text,uuid,numeric)'::regprocedure,'6daa781860c7bfa3eba0e0423caa902057767abe76b031aa49a7d54bf6162c57',false),
    ('public.lp_document_split_gross(uuid,text,uuid,numeric)'::regprocedure,'e74921bda95c121c12c65ca3a42dde23bd11016a2d475ce7f4a16af3471b4c0b',false),
    ('public.lp_enrich_fx_before_0170(uuid,text,text,date,jsonb)'::regprocedure,'1406319e44ccc9d8c9f4dfd23952407c9fa98c873f06857eedc688f34cd46ebc',false),
    ('public.lp_history_action(text,bytea,jsonb,jsonb)'::regprocedure,'6c55724e6ee23b083d89f65b6f22f6f3503e4cd344e9f1b39475a962b6c589ae',false),
    ('public.lp_open_at(uuid,text,uuid,date)'::regprocedure,'aa13d1852520579b290694b30e852a0978d7be4e42a281f573e0a953db61465e',false),
    ('public.lp_sale_coverage(uuid,uuid)'::regprocedure,'5231c1b679fc576b0636e2ce0c8fc2fc2060ea0a89dbcc2e2d6aec08d09d93f1',false),
    ('public.lp_source(uuid,text,text,date)'::regprocedure,'8704e87451ff4dedfa27dd7abe62dbe9609e38d0ac86745ef48258e6499e235a',true)
  ) AS origen(funcion,huella,definidor)
  JOIN pg_catalog.pg_proc p ON p.oid=origen.funcion
  WHERE encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>origen.huella
    OR p.proowner<>'postgres'::regrole OR p.provolatile<>'s' OR p.prosecdef<>origen.definidor
    OR NOT coalesce(p.proconfig @> ARRAY['search_path=""'],false)
  LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'Revisar % antes de cambiar el cierre',distinta; END IF;
END $previa$;
--> statement-breakpoint
-- Los saldos históricos consideran los pagos y las notas que se borraron tras el corte.
-- Los índices parciales de vigentes no cubren esos movimientos.
CREATE INDEX lp_pagos_factura_corte ON public.pagos_factura(factura_id,fecha_pago);
--> statement-breakpoint
CREATE INDEX lp_nc_factura_corte ON public.factura_notas_credito(factura_id,fecha_emision);
--> statement-breakpoint
-- Se agrupa por documento antes de redondear. La consulta individual
-- y el cierre usan las mismas proporciones, linaje de NC y reglas de centavos.
CREATE FUNCTION mcp_privado.lp_repartos(p_org uuid,k text,ids uuid[],importes numeric[])
 RETURNS TABLE(id_doc uuid,posicion bigint,bruto jsonb,neto jsonb)
 LANGUAGE plpgsql STABLE SET search_path='' SET plan_cache_mode='force_generic_plan' AS $sql$
BEGIN
 RETURN QUERY
 WITH docs AS MATERIALIZED (
   SELECT id,face,n FROM unnest(ids,importes) WITH ORDINALITY t(id,face,n)
 ), parent AS (
   SELECT d.n,f.id,f.embarque_id,f.subtotal FROM docs d JOIN public.facturas f
     ON f.id=CASE WHEN k='sale' THEN d.id ELSE (
       SELECT nc.factura_id FROM public.factura_notas_credito nc WHERE nc.organization_id=p_org AND nc.id=d.id
     ) END
   WHERE f.organization_id=p_org AND k IN ('sale','sale_credit')
   UNION ALL
   SELECT d.n,f.id,f.embarque_id,f.subtotal FROM docs d JOIN public.proveedor_facturas f
     ON f.id=CASE WHEN k='purchase' THEN d.id ELSE (
       SELECT nc.proveedor_factura_id FROM public.proveedor_notas_credito nc WHERE nc.organization_id=p_org AND nc.id=d.id
     ) END
   WHERE f.organization_id=p_org AND k IN ('purchase','purchase_credit')
 ), links AS (
   SELECT p.n,coalesce(cf.embarque_id,p.embarque_id) AS ship,cf.total AS w,public.lp_customs_category(cf.descripcion) AS category
   FROM parent p JOIN public.conceptos_factura cf ON cf.factura_id=p.id AND cf.organization_id=p_org
   WHERE k IN ('sale','sale_credit') AND cf.deleted_at IS NULL AND cf.total>0
   UNION ALL
   SELECT p.n,cc.embarque_id,pc.monto*coalesce(nullif(pc.cantidad,0),1),public.lp_customs_category(cc.concepto)
   FROM parent p JOIN public.proveedor_facturas_conceptos pc ON pc.proveedor_factura_id=p.id AND pc.organization_id=p_org
   JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id AND cc.organization_id=p_org
   WHERE k IN ('purchase','purchase_credit') AND cc.deleted_at IS NULL AND cc.origen<>'ajuste_factura_proveedor'
     AND pc.monto>0 AND coalesce(nullif(pc.cantidad,0),1)>0
 ), weights AS (
   SELECT n,ship,w,category FROM links
   UNION ALL
   SELECT p.n,CASE WHEN t.n IS NULL THEN coalesce(p.embarque_id,(
     SELECT (array_agg(fe.embarque_id ORDER BY fe.embarque_id))[1] FROM public.factura_embarques fe
     WHERE fe.organization_id=p_org AND fe.factura_id=p.id AND fe.activa AND k IN ('sale','sale_credit') HAVING count(*)=1))
     END, greatest(0,p.subtotal-coalesce(t.total,0)),NULL::text
   FROM parent p LEFT JOIN (SELECT n,sum(w) AS total FROM links GROUP BY n) t USING (n)
 ), proportions AS (
   SELECT n,ship,category,sum(w)/NULLIF(sum(sum(w)) OVER (PARTITION BY n),0) AS share
   FROM weights WHERE w>0 GROUP BY n,ship,category
 ), nc_lines AS (
   SELECT d.n,cf.embarque_id AS ship,public.lp_customs_category(cf.descripcion) AS category,
     (line->>'cantidad')::numeric*(line->>'precio_unitario')::numeric AS w
   FROM docs d JOIN public.factura_notas_credito nc ON nc.organization_id=p_org AND nc.id=d.id
   CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(nc.conceptos)='array' THEN mcp_privado.conceptos_nc(nc) ELSE '[]'::jsonb END) line
   LEFT JOIN public.conceptos_factura cf ON cf.organization_id=p_org AND cf.factura_id=nc.factura_id
     AND cf.id::text=line->>'concepto_factura_id' AND cf.deleted_at IS NULL
   WHERE k='sale_credit'
 ), final_weights AS (
   SELECT p.n,p.ship,p.category,p.share AS w FROM proportions p WHERE NOT EXISTS(SELECT FROM nc_lines l WHERE l.n=p.n AND l.w>0)
   UNION ALL SELECT l.n,l.ship,l.category,l.w FROM nc_lines l WHERE l.ship IS NOT NULL AND l.w>0
   UNION ALL SELECT p.n,p.ship,p.category,p.share*l.w FROM proportions p JOIN nc_lines l USING (n) WHERE l.ship IS NULL AND l.w>0
 ), grp AS (
   SELECT n,ship,category,sum(w) AS w FROM final_weights WHERE w>0 GROUP BY n,ship,category
 ), running AS (
   SELECT n,ship,w,category,sum(w) OVER (PARTITION BY n ORDER BY ship NULLS LAST,category NULLS FIRST) AS upto,
     sum(w) OVER (PARTITION BY n) AS total FROM grp
 ), amounts AS (
   SELECT d.n,e.id,e.expediente,e.modo,r.category,round(d.face*r.upto/r.total,2)-round(d.face*(r.upto-r.w)/r.total,2) AS amount
   FROM running r JOIN docs d USING(n) JOIN public.embarques e ON e.id=r.ship AND e.organization_id=p_org
 ), parts AS MATERIALIZED (
   SELECT n,id,category,amount,jsonb_strip_nulls(jsonb_build_object('shipmentId',id,'reference',coalesce(expediente,id::text),
     'mode',modo,'category',category,'thirdParty',CASE WHEN category IS NOT NULL THEN true END,'amount',amount)) AS part
   FROM amounts
 )
 SELECT d.id,d.n,coalesce(jsonb_agg(p.part ORDER BY p.id,p.category NULLS FIRST) FILTER(WHERE p.n IS NOT NULL),'[]'::jsonb),
   coalesce(jsonb_agg(p.part ORDER BY p.id,p.category NULLS FIRST) FILTER(WHERE p.n IS NOT NULL AND p.amount IS DISTINCT FROM 0),'[]'::jsonb)
 FROM docs d LEFT JOIN parts p USING(n) GROUP BY d.n,d.id;
END;
$sql$;
--> statement-breakpoint
ALTER FUNCTION mcp_privado.lp_repartos(uuid,text,uuid[],numeric[]) OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mcp_privado.lp_repartos(uuid,text,uuid[],numeric[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_document_split_gross(p_org uuid, k text, doc uuid, face numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
BEGIN
 RETURN (SELECT bruto FROM mcp_privado.lp_repartos(p_org,k,ARRAY[doc],ARRAY[face]));
END;
$function$
;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_document_split(p_org uuid, k text, doc uuid, face numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
BEGIN
 RETURN (SELECT neto FROM mcp_privado.lp_repartos(p_org,k,ARRAY[doc],ARRAY[face]));
END;
$function$
;
--> statement-breakpoint
-- Una fila por documento y fecha. Una baja no fechada no equivale a saldo cero.
CREATE FUNCTION mcp_privado.lp_saldos(p_org uuid,k text,ids uuid[],dias date[])
 RETURNS TABLE(id_doc uuid,fecha date,saldo numeric) LANGUAGE plpgsql STABLE ROWS 300
 SET search_path='' SET plan_cache_mode='force_generic_plan' AS $funcion$
BEGIN
 IF k IS NULL OR k NOT IN ('sale','purchase') THEN
   RAISE EXCEPTION 'Clase de documento no admitida' USING ERRCODE='22023';
 END IF;
 RETURN QUERY
 WITH solicitados AS MATERIALIZED (
  SELECT DISTINCT doc,as_of FROM unnest(ids,dias) AS d(doc,as_of)
 ), documentos AS MATERIALIZED (
  SELECT d.*,f.total,f.moneda::text AS cur,f.tipo_cambio AS fx,
    f.uuid_fiscal IS NOT NULL AND f.estado IN ('Cancelada','Sustituida')
      AND f.cancelado_en IS NULL AND f.deleted_at IS NULL AS sin_fecha,
    f.estado NOT IN ('Borrador','Por timbrar')
      AND (f.deleted_at IS NULL OR public.lp_day(f.deleted_at)>d.as_of)
      AND (f.estado NOT IN ('Cancelada','Sustituida')
        OR public.lp_day(coalesce(f.cancelado_en,f.deleted_at))>d.as_of) AS vigente
  FROM solicitados d LEFT JOIN public.facturas f
    ON f.organization_id=p_org AND f.id=d.doc AND f.fecha_emision<=d.as_of
  WHERE k='sale'
  UNION ALL
  SELECT d.*,f.total,f.moneda::text,f.tipo_cambio_usd,
    f.estado='Cancelada' AND f.fecha_cancelacion IS NULL AND f.deleted_at IS NULL,
    f.estado<>'Borrador' AND f.estado_aprobacion='aprobada'
      AND (f.deleted_at IS NULL OR public.lp_day(f.deleted_at)>d.as_of)
      AND (f.estado<>'Cancelada' OR public.lp_day(coalesce(f.fecha_cancelacion,f.deleted_at))>d.as_of)
  FROM solicitados d LEFT JOIN public.proveedor_facturas f
    ON f.organization_id=p_org AND f.id=d.doc AND f.fecha_emision<=d.as_of
  WHERE k='purchase'
 ), vigentes AS MATERIALIZED (
  SELECT * FROM documentos WHERE vigente
 ), pagos AS (
  SELECT f.doc,f.as_of,sum(p.monto_aplicado_factura) AS monto,false AS incompleto
  FROM vigentes f JOIN public.pagos_factura p ON p.organization_id=p_org AND p.factura_id=f.doc
    AND p.fecha_pago<=f.as_of AND (p.deleted_at IS NULL OR public.lp_day(p.deleted_at)>f.as_of)
    AND (NOT public.pago_rep_anulado(p.estado_rep) OR public.lp_day(p.rep_cancelado_en)>f.as_of)
  WHERE k='sale' GROUP BY f.doc,f.as_of
  UNION ALL
  SELECT f.doc,f.as_of,sum(p.monto_en_moneda_factura),bool_or(p.monto_en_moneda_factura IS NULL)
  FROM vigentes f JOIN public.pagos_proveedor p ON p.organization_id=p_org AND p.proveedor_factura_id=f.doc
    AND p.fecha_pago<=f.as_of AND (p.deleted_at IS NULL OR public.lp_day(p.deleted_at)>f.as_of)
  WHERE k='purchase' GROUP BY f.doc,f.as_of
 ), pendientes AS MATERIALIZED (
  SELECT f.*,coalesce(p.monto,0) AS pagado FROM vigentes f LEFT JOIN pagos p USING(doc,as_of)
  WHERE p.incompleto IS NOT TRUE AND (k<>'purchase' OR NOT EXISTS (
    SELECT FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org AND n.proveedor_factura_id=f.doc
      AND n.fecha<=f.as_of AND n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND n.deleted_at IS NULL
      AND NOT EXISTS (SELECT FROM public.lp_supplier_credit_ends c WHERE c.org=p_org AND c.note_id=n.id)
      AND f.as_of<public.fecha_negocio_mx()
  ))
 ), importes AS MATERIALIZED (
  SELECT f.doc,f.as_of,n.monto*public._nc_factor_moneda_factura(n.moneda::text,n.tipo_cambio,f.cur,f.fx) AS v
  FROM pendientes f JOIN public.factura_notas_credito n ON n.organization_id=p_org AND n.factura_id=f.doc
    AND n.fecha_emision<=f.as_of AND (n.deleted_at IS NULL OR public.lp_day(n.deleted_at)>f.as_of)
  WHERE k='sale' AND (n.estado IN ('Timbrada','Aplicada') OR
    (n.estado='Cancelada' AND n.uuid_fiscal IS NOT NULL AND public.lp_day(n.cancelado_en)>f.as_of))
  UNION ALL
  SELECT f.doc,f.as_of,public.monto_pago_en_moneda_factura(n.monto,n.moneda::text,n.tipo_cambio,f.cur)
  FROM pendientes f JOIN public.proveedor_notas_credito n ON n.organization_id=p_org AND n.proveedor_factura_id=f.doc
    AND n.fecha<=f.as_of AND (n.deleted_at IS NULL OR public.lp_day(n.deleted_at)>f.as_of)
  LEFT JOIN public.lp_supplier_credit_ends c ON c.org=n.organization_id AND c.note_id=n.id
  WHERE k='purchase' AND (n.estado='Aplicada' OR (n.estado='Cancelada' AND (
    (c.was_applied AND c.effective>f.as_of)
    OR (c.note_id IS NULL AND n.uuid_fiscal IS NOT NULL AND public.lp_day(n.deleted_at)>f.as_of)
  )))
 ), creditos AS (
  SELECT doc,as_of,sum(v) AS monto,bool_or(v IS NULL) AS incompleto FROM importes GROUP BY doc,as_of
 )
 SELECT f.doc,f.as_of,
   CASE WHEN f.sin_fecha AND f.as_of<public.fecha_negocio_mx() THEN NULL
     WHEN f.vigente IS NOT TRUE THEN 0
     WHEN p.doc IS NOT NULL AND c.incompleto IS NOT TRUE THEN greatest(0,f.total-p.pagado-coalesce(c.monto,0))
   END AS saldo
 FROM documentos f LEFT JOIN pendientes p USING(doc,as_of) LEFT JOIN creditos c USING(doc,as_of);
END;
$funcion$;
--> statement-breakpoint
ALTER FUNCTION mcp_privado.lp_saldos(uuid,text,uuid[],date[]) OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mcp_privado.lp_saldos(uuid,text,uuid[],date[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_open_at(p_org uuid, k text, doc uuid, as_of date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (SELECT s.saldo FROM mcp_privado.lp_saldos(p_org,k,ARRAY[doc],ARRAY[as_of]) s);
END;
$function$
;
--> statement-breakpoint
-- Cada pago conserva sus aplicaciones en orden de factura y movimiento.
CREATE FUNCTION mcp_privado.lp_aplicaciones(p_org uuid,k text,ids uuid[],is_lot boolean)
 RETURNS TABLE(id_pago uuid,aplicaciones jsonb) LANGUAGE plpgsql STABLE ROWS 300
 SET search_path='' SET plan_cache_mode='force_generic_plan' AS $funcion$
BEGIN
 RETURN QUERY
 WITH lista AS (SELECT DISTINCT id FROM unnest(ids) AS t(id)), applications AS MATERIALIZED (
  SELECT l.id AS origen,p.id AS pid,f.id AS d,f.uuid_fiscal AS u,p.monto AS a,p.monto_aplicado_factura AS ap,f.moneda::text AS c,
         public.lp_rate(f.moneda::text,f.tipo_cambio,f.fecha_emision) AS fx,p.fecha_pago AS day,p.created_at AS entered
  FROM lista l JOIN public.pagos_factura p ON ((is_lot AND p.lote_id=l.id) OR (is_lot IS NOT TRUE AND p.id=l.id)) JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k='receipt'
    AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
  UNION ALL
  SELECT l.id,p.id,f.id,f.uuid_fiscal,p.monto,p.monto_en_moneda_factura,f.moneda::text,
         public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision),p.fecha_pago,p.created_at
  FROM lista l JOIN public.pagos_proveedor p ON ((is_lot AND p.lote_id=l.id) OR (is_lot IS NOT TRUE AND p.id=l.id)) JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k IN ('payment','adjustment') AND p.deleted_at IS NULL
 ), fechas AS (
   SELECT array_agg(d ORDER BY pid) AS documentos,array_agg(day ORDER BY pid) AS dias FROM applications
   WHERE c IN ('USD','EUR') AND k IN ('receipt','payment') HAVING count(*)>0
 ), saldos AS MATERIALIZED (
   SELECT s.* FROM fechas f CROSS JOIN LATERAL mcp_privado.lp_saldos(p_org,
     CASE WHEN k='receipt' THEN 'sale' ELSE 'purchase' END,f.documentos,f.dias) s
 ), balances AS MATERIALIZED (
  -- lp_open_at es el saldo al final del día. Deshacer sólo las aplicaciones
  -- posteriores de esa misma fecha, incluyendo las de otros lotes.
  SELECT x.*, CASE WHEN c IN ('USD','EUR') AND k IN ('receipt','payment') THEN
    CASE WHEN k='receipt' THEN s.saldo+(
      SELECT coalesce(sum(q.monto_aplicado_factura),0) FROM public.pagos_factura q
      WHERE q.organization_id=p_org AND q.factura_id=x.d AND q.fecha_pago=x.day
        AND (q.created_at,q.id)>(x.entered,x.pid)
        AND (q.deleted_at IS NULL OR public.lp_day(q.deleted_at)>x.day)
        AND (NOT public.pago_rep_anulado(q.estado_rep) OR public.lp_day(q.rep_cancelado_en)>x.day))
    ELSE s.saldo+(
      SELECT coalesce(sum(q.monto_en_moneda_factura),0) FROM public.pagos_proveedor q
      WHERE q.organization_id=p_org AND q.proveedor_factura_id=x.d AND q.fecha_pago=x.day
        AND (q.created_at,q.id)>(x.entered,x.pid)
        AND (q.deleted_at IS NULL OR public.lp_day(q.deleted_at)>x.day))
    END
  END AS remaining
  FROM applications x LEFT JOIN saldos s ON s.id_doc=x.d AND s.fecha IS NOT DISTINCT FROM x.day
 ), valued AS (
  SELECT b.*,round((remaining+ap)*fx,2)-round(remaining*fx,2) AS applied_mxn FROM balances b
 ), agrupadas AS (
 SELECT origen,jsonb_agg(jsonb_build_object('id',d,'uuid',u,'amount',a,'applied',ap,'currency',c,'rate',fx) ||
   CASE WHEN c IN ('USD','EUR') AND k IN ('receipt','payment') AND applied_mxn IS DISTINCT FROM round(ap*fx,2)
     THEN jsonb_build_object('appliedMxn',applied_mxn) ELSE '{}'::jsonb END ORDER BY d,pid) AS lineas
 FROM valued GROUP BY origen
 )
 SELECT l.id,coalesce(a.lineas,'[]'::jsonb) FROM lista l LEFT JOIN agrupadas a ON a.origen=l.id;
END;
$funcion$;
--> statement-breakpoint
ALTER FUNCTION mcp_privado.lp_aplicaciones(uuid,text,uuid[],boolean) OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mcp_privado.lp_aplicaciones(uuid,text,uuid[],boolean) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_applications(p_org uuid, k text, source_id uuid, is_lot boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
BEGIN
 RETURN (SELECT a.aplicaciones FROM mcp_privado.lp_aplicaciones(p_org,k,ARRAY[source_id],is_lot) a);
END;
$function$
;
--> statement-breakpoint
-- En divisas se necesita únicamente la paridad del cobro o pago identificado.
-- Acotar el tipo de origen permite descartar el resto de las ramas de la vista.
-- Para los devengos se leen solo las columnas usadas, manteniendo INTO STRICT.
DO $lecturas$
DECLARE
  def text;
BEGIN
  def:=pg_get_functiondef('public.lp_enrich_fx_before_0170(uuid,text,text,date,jsonb)'::regprocedure);
  EXECUTE replace(def,'f.kind=p_kind AND f.id=source_id',
    'f.kind=p_kind AND f.kind IN (''receipt'',''payment'') AND f.variant IN ('''',''lot'') AND f.id=source_id');

  def:=pg_get_functiondef('public.lp_accrual(uuid,text,uuid,date,jsonb)'::regprocedure);
  def:=replace(def,'ship public.embarques;','ship record;');
  def:=replace(def,'c public.conceptos_costo;','c record;');
  def:=replace(def,'SELECT * INTO STRICT ship',
    'SELECT estado,deleted_at,tipo_cambio_usd,tipo_cambio_eur INTO STRICT ship');
  EXECUTE replace(def,'SELECT * INTO STRICT c',
    'SELECT monto,moneda,proveedor_id,origen,autorizacion_estado,deleted_at INTO STRICT c');

  def:=pg_get_functiondef('public.lp_sale_coverage(uuid,uuid)'::regprocedure);
  def:=replace(def,'c public.conceptos_venta;','c record;');
  EXECUTE replace(def,'SELECT * INTO STRICT c',
    'SELECT total,moneda,proforma_id,embarque_id,estado_facturacion INTO STRICT c');
END $lecturas$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_history_action(p_status text, p_digest bytea, p_payload jsonb, p_doc jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
BEGIN
  RETURN (CASE
    WHEN p_status IS NULL OR p_status='superseded' THEN 'new'
    WHEN (p_status IN ('queued','sending','retry','failed') AND p_payload IS NULL)
        OR (p_digest IS NOT NULL AND p_digest=public.lp_source_digest(p_doc))
        OR (p_digest IS NULL AND p_payload=p_doc)
      THEN CASE WHEN p_status IN ('queued','sending','retry','failed') THEN 'queued' ELSE 'unchanged' END
    ELSE 'new' END);
END;
$function$
;
--> statement-breakpoint
-- La revisión de un costo usa exactamente los mismos campos en factura y en cierre.
CREATE FUNCTION mcp_privado.lp_costo_cubierto(id uuid,moneda text,a jsonb)
 RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $funcion$
BEGIN
 RETURN jsonb_build_object('source',id,'currency',moneda,'original',a->'originalAmount',
   'covered',a->'coveredAmount','remaining',a->'amount','review',
   coalesce(a->>'state' NOT IN ('active','cancelled') OR nullif(a->>'issue','') IS NOT NULL
    OR a->>'originalAmount' IS NULL OR a->>'coveredAmount' IS NULL OR a->>'amount' IS NULL,true));
END;
$funcion$;
--> statement-breakpoint
ALTER FUNCTION mcp_privado.lp_costo_cubierto(uuid,text,jsonb) OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mcp_privado.lp_costo_cubierto(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.invoice_cobertura(p_org uuid, p_factura uuid, p_inicio date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
BEGIN
 RETURN (
 WITH costos AS MATERIALIZED (
   SELECT DISTINCT c.id,c.moneda FROM public.proveedor_facturas_conceptos pc
   JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id AND c.organization_id=pc.organization_id
    AND c.origen IS DISTINCT FROM 'ajuste_factura_proveedor'
   WHERE pc.proveedor_factura_id=p_factura AND pc.organization_id=p_org
 ), datos AS MATERIALIZED (
   SELECT id,moneda,public.lp_source_before_cost_coverage(p_org,'accrual_cost',id::text,p_inicio) AS a FROM costos
 )
 SELECT coalesce(jsonb_agg(mcp_privado.lp_costo_cubierto(id,moneda::text,a) ORDER BY id),'[]') FROM datos

 );
END;
$function$
;
--> statement-breakpoint
-- La consulta puntual y el cierre comparten el mismo cuerpo de cada regla.
-- El cierre entrega la fila del mismo corte. Con NULL se usa el buscador
-- por clave original, incluso para documentos desaparecidos o repetidos.
DO $cadena$
DECLARE
  nombre text;
  previo text;
  cuerpo text;
  llamada text;
  args constant text := 'p_org,p_kind,p_source,p_cutoff';
  firma constant text := '(p_org uuid,p_kind text,p_source text,p_cutoff date';
  huella text;
BEGIN
  FOR nombre, huella IN SELECT paso,firma_sha FROM (VALUES
    (1,'lp_source_base','b45770585f12e81daf86afde79d83bea3977e3b964276fa2c9e7b41949f3327c'),
    (2,'lp_source_with_pdf','8e064acf278ad778b979746cb05fa5c824703411ff9aa481a8ee9abb77a3dc72'),
    (3,'lp_source_before_fin19','2df9920058bcd6b45f0309f6647d719f6dfea9d98cc6af5773ff960075701c0e'),
    (4,'lp_source_before_integrity','526e1bbeee5751f4ea5a047414f11a841d535b4a6e74f4dc13ccf0cc106162be'),
    (5,'lp_source_before_recovery','6316be1734fea52143f672b5b383d37d92743f56903ffb536588b177550a5b19'),
    (6,'lp_source_before_accruals','2c631b9c9960bdb0d1382a43e411a1eed6b7a09cd3aa38ba92720512fb5353e9'),
    (7,'lp_source_before_evidence','282cf86d88506ef7e1c5b7a06b4b4ca8b08d6bce57e4db42b4cfd195b8371422'),
    (8,'lp_source_before_cost_coverage','d415f2383dc75ba4e15b3f240529148c6ad2c64824e11a239dcbbecd9e0c511b')
  ) pasos(n,paso,firma_sha) ORDER BY n
  LOOP
    SELECT prosrc INTO STRICT cuerpo FROM pg_catalog.pg_proc
    WHERE oid=format('public.%I(uuid,text,text,date)',nombre)::regprocedure
      AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql') AND proretset IS FALSE AND prorettype='jsonb'::regtype
      AND proowner='postgres'::regrole AND prosecdef AND provolatile='s'
      AND proconfig=ARRAY['search_path=""'];
    IF encode(sha256(convert_to(cuerpo,'UTF8')),'hex')<>huella THEN
      RAISE EXCEPTION 'Revisar la regla de origen %',nombre;
    END IF;
    -- p_parts es el reparto por expediente para las facturas, o las
    -- aplicaciones para cobros, pagos y ajustes. Los casos son disjuntos.
    IF previo IS NULL THEN
      cuerpo:=replace(cuerpo,'public.lp_applications(p_org,p_kind,v_id,v_variant=''lot'')',
        'coalesce(p_parts,public.lp_applications(p_org,p_kind,v_id,v_variant=''lot''))');
      cuerpo:=replace(cuerpo,'alloc:=public.lp_document_split(p_org,p_kind,v_id,rowdata.amount);',
        'alloc:=coalesce(p_parts,public.lp_document_split(p_org,p_kind,v_id,rowdata.amount));');
      cuerpo:=replace(cuerpo,'  CASE p_kind',$sql$  IF p_row.organization_id IS NOT NULL THEN
    IF (p_row.organization_id,p_row.kind,p_row.id,p_row.variant)
       IS DISTINCT FROM (p_org,p_kind,v_id,v_variant) THEN
      RAISE EXCEPTION 'El origen no corresponde a la clave del cierre';
    END IF;
    rowdata:=p_row;
  ELSE
  CASE p_kind$sql$);
      cuerpo:=replace(cuerpo,'  IF rowdata.day IS NULL',$sql$  END IF;
  IF rowdata.day IS NULL$sql$);
    ELSE
      llamada:=format('public.%I(%s)',previo,args);
      IF cardinality(string_to_array(cuerpo,llamada))<>2 THEN
        RAISE EXCEPTION 'Revisar el enlace de % con %',nombre,previo;
      END IF;
      cuerpo:=replace(cuerpo,llamada,format('mcp_privado.%I(%s,p_row,p_parts)',previo,args));
    END IF;

    IF nombre='lp_source_before_recovery' THEN
      cuerpo:=replace(cuerpo,'  SELECT (s.details->>''_base'')::numeric INTO base',
        $sql$  IF p_row.organization_id IS NOT NULL AND p_row.variant='' THEN
    base:=(p_row.details->>'_base')::numeric;
  ELSE
  SELECT (s.details->>'_base')::numeric INTO base$sql$);
      cuerpo:=replace(cuerpo,'AND s.id=p_source::uuid;',E'AND s.id=p_source::uuid;\n  END IF;');
    ELSIF nombre='lp_source_before_accruals' THEN
      cuerpo:=replace(cuerpo,E'AND NOT EXISTS (\n       SELECT FROM public.lp_financial_sources',
        $sql$AND (CASE WHEN p_row.organization_id IS NOT NULL AND p_row.variant=variant_key
       THEN (p_row.doc_rate>1 AND p_row.doc_rate<'Infinity'::numeric) IS NOT TRUE
       ELSE NOT EXISTS (
       SELECT FROM public.lp_financial_sources$sql$);
      cuerpo:=replace(cuerpo,E'     ) THEN\n    result:=result||jsonb_build_object(''rate''',
        E'     ) END) THEN\n    result:=result||jsonb_build_object(''rate''');
    ELSIF nombre='lp_source_before_cost_coverage' THEN
      cuerpo:=replace(cuerpo,$anterior$origin_id=CASE WHEN p_kind='receipt' THEN CASE WHEN p_source LIKE 'lot:%' THEN b.pago_factura_lote_id ELSE b.pago_factura_id END
                        ELSE CASE WHEN p_source LIKE 'lot:%' THEN b.pago_proveedor_lote_id ELSE b.pago_proveedor_id END END$anterior$,
        $nuevo$((p_kind='receipt' AND p_source LIKE 'lot:%' AND origin_id=b.pago_factura_lote_id)
       OR (p_kind='receipt' AND p_source NOT LIKE 'lot:%' AND origin_id=b.pago_factura_id)
       OR (p_kind='payment' AND p_source LIKE 'lot:%' AND origin_id=b.pago_proveedor_lote_id)
       OR (p_kind='payment' AND p_source NOT LIKE 'lot:%' AND origin_id=b.pago_proveedor_id))$nuevo$);
      cuerpo:=replace(cuerpo,' IF NOT EXISTS(SELECT FROM public.lp_connections',
        $sql$ IF (p_kind IN ('receipt','payment') OR (p_kind='purchase' AND data->>'foreign'='true'))
    IS NOT TRUE THEN RETURN data; END IF;
 IF NOT EXISTS(SELECT FROM public.lp_connections$sql$);
    END IF;
    IF strpos(cuerpo,'p_row')=0 OR strpos(cuerpo,'p_parts')=0
       OR (previo IS NULL AND (strpos(cuerpo,'coalesce(p_parts,public.lp_document_split(')=0
         OR strpos(cuerpo,'coalesce(p_parts,public.lp_applications(')=0)) THEN
      RAISE EXCEPTION 'No se conectó la lectura por lote de %',nombre;
    END IF;
    EXECUTE format($def$CREATE FUNCTION mcp_privado.%I%s,p_row public.lp_financial_sources,p_parts jsonb)
      RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS %L$def$,
      nombre,firma,cuerpo);
    EXECUTE format('ALTER FUNCTION mcp_privado.%I(uuid,text,text,date,public.lp_financial_sources,jsonb)
      OWNER TO postgres',nombre);
    EXECUTE format('REVOKE ALL ON FUNCTION mcp_privado.%I(uuid,text,text,date,public.lp_financial_sources,jsonb)
      FROM PUBLIC,anon,authenticated,service_role',nombre);
    previo:=nombre;
  END LOOP;
END $cadena$;
--> statement-breakpoint
-- Conservar las firmas públicas originales para todos los lectores puntuales.
CREATE OR REPLACE FUNCTION public.lp_source_base(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_base(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_with_pdf(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_with_pdf(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_before_fin19(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_before_fin19(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_before_integrity(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_before_integrity(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_before_recovery(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_before_recovery(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_before_accruals(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_before_accruals(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_before_evidence(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_before_evidence(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_before_cost_coverage(p_org uuid,p_kind text,p_source text,p_cutoff date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS
 $proc$BEGIN RETURN mcp_privado.lp_source_before_cost_coverage(p_org,p_kind,p_source,p_cutoff,NULL::public.lp_financial_sources,NULL); END;$proc$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_balances(p_org uuid, p_period date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
WITH cut AS (SELECT date_trunc('month',p_period)::date AS first_day), docs AS (
   SELECT s.*,public.lp_rate(s.currency,s.doc_rate,s.day) AS rate,(s.details->>'_end')::date AS ended,
     (s.details->>'_base')::numeric AS base
   FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind IN ('sale','purchase','sale_credit','purchase_credit')
     AND s.day<=p_period AND s.state<>'excluded' AND coalesce((s.details->>'_sandbox')::boolean,false)=false
 ), cortes AS (
   SELECT kind,array_agg(id) AS ids,array_agg(p_period) AS dias FROM docs WHERE kind IN ('sale','purchase') GROUP BY kind
 ), saldos AS MATERIALIZED (
   SELECT c.kind,s.id_doc AS id,s.saldo FROM cortes c CROSS JOIN LATERAL mcp_privado.lp_saldos(p_org,c.kind,c.ids,c.dias) s
 ), debt AS MATERIALIZED (
   SELECT kind,s.saldo AS bal,d.rate FROM docs d JOIN saldos s USING(kind,id) WHERE d.kind IN ('sale','purchase')
 ), activity AS (
   SELECT d.kind,d.id,d.amount,d.rate,d.base, (CASE WHEN d.day>=c.first_day THEN 1 ELSE 0 END
     - CASE WHEN d.ended BETWEEN c.first_day AND p_period THEN 1 ELSE 0 END)
     * CASE WHEN d.kind IN ('sale_credit','purchase_credit') THEN -1 ELSE 1 END AS sign
   FROM docs d CROSS JOIN cut c WHERE d.state<>'cancelled' OR d.ended IS NOT NULL
 ), lotes AS (
   SELECT kind,array_agg(id ORDER BY id,base,rate,sign) AS ids,
     array_agg(base ORDER BY id,base,rate,sign) AS importes,
     array_agg(sign ORDER BY id,base,rate,sign) AS signos,
     array_agg(round(base*rate,2) ORDER BY id,base,rate,sign) AS pesos
   FROM activity WHERE sign<>0 GROUP BY kind
 ), allocation AS MATERIALIZED (
   SELECT l.kind,l.signos[r.posicion] AS sign,l.pesos[r.posicion] AS mxn,
     l.importes[r.posicion] AS amount,r.neto AS parts
   FROM lotes l CROSS JOIN LATERAL mcp_privado.lp_repartos(p_org,l.kind,l.ids,l.importes) r
 ), components AS (
   SELECT CASE kind WHEN 'sale' THEN 'cxc' ELSE 'cxp' END AS metric,round(bal*rate,2) AS value
   FROM debt WHERE bal IS DISTINCT FROM 0
   UNION ALL
   SELECT CASE WHEN a.kind IN ('sale','sale_credit') THEN 'revenue' ELSE 'costs' END,
     a.sign * CASE WHEN NOT (a.parts @> '[{"thirdParty":true}]'::jsonb) THEN a.mxn ELSE (
       -- Misma distribución en centavos y desempate que LibrePaq (distribucion.ts).
       -- Un reparto incompleto no debe hacer parecer conciliado un documento.
       WITH weights AS (
         SELECT i,part->>'thirdParty' IS DISTINCT FROM 'true' AS own,round((part->>'amount')::numeric*100) AS w
         FROM jsonb_array_elements(a.parts) WITH ORDINALITY AS item(part,i)
       ), portions AS (
         SELECT own,div(a.mxn*100*w,tot) AS cents,
           row_number() OVER (ORDER BY mod(a.mxn*100*w,tot) DESC,i) AS priority
         FROM (SELECT *,nullif(sum(w) OVER (),0) AS tot FROM weights) weighted
       ), distributed AS (
         SELECT own,cents + CASE WHEN priority<=a.mxn*100-sum(cents) OVER () THEN 1 ELSE 0 END AS final
         FROM portions
       )
       SELECT CASE WHEN (SELECT sum(w)=round(a.amount*100) AND min(w)>0 FROM weights)
                         AND a.mxn IS NOT NULL
                   THEN coalesce(sum(final) FILTER (WHERE own),0)/100 END
       FROM distributed
     ) END
   FROM allocation a
   UNION ALL
   SELECT 'banks',CASE WHEN nominal.balance=0 THEN 0
     ELSE nominal.balance*public.lp_rate(b.moneda::text,NULL,p_period) END
   FROM public.cuentas_bancarias b CROSS JOIN LATERAL (SELECT public.lp_bank_at(p_org,b.id,p_period) AS balance OFFSET 0) nominal WHERE b.organization_id=p_org AND b.fecha_saldo_inicial<=p_period
    AND (b.deleted_at IS NULL OR public.lp_day(b.deleted_at)>p_period)
 ), totals AS (
   SELECT metric,CASE WHEN count(*)=count(value) THEN round(sum(value),2) END AS total FROM components GROUP BY metric
 )
 SELECT jsonb_object_agg(keys.key,CASE WHEN t.metric IS NULL THEN 0 ELSE t.total END)
 FROM unnest(ARRAY['cxc','cxp','banks','revenue','costs']) keys(key) LEFT JOIN totals t ON t.metric=keys.key;
$function$
;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_closing_coverage(p_org uuid, p_period date, p_cutoff date)
 RETURNS TABLE(kind text, source text, day text, reference text, currency text, nominal numeric, rate numeric, parts jsonb, issue text, awaiting_delivery boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
WITH latest AS MATERIALIZED (
   SELECT DISTINCT ON (q.kind,q.source) q.kind,q.source,q.status,q.seq,q.source_digest,q.payload
   FROM public.lp_outbox q WHERE q.org=p_org
   ORDER BY q.kind,q.source,q.version DESC
 ), fuentes AS MATERIALIZED (
   -- La fila completa se usa solo para claves únicas. Ante una colisión se consulta por clave y variante.
   SELECT s.kind,s.id,s.day,s.state,s.variant,s AS fila FROM public.lp_financial_sources s WHERE s.organization_id=p_org
 ), repetidas AS (
   SELECT kind,id FROM fuentes GROUP BY kind,id HAVING count(*)>1
 ), raw AS (
   SELECT s.*,CASE WHEN s.variant='' THEN '' ELSE s.variant||':' END||s.id::text AS source,
     r.id IS NULL AS unica
   FROM fuentes s LEFT JOIN repetidas r ON s.kind=r.kind AND s.id=r.id
 ), elegibles AS MATERIALIZED (
   SELECT kind,source,s.unica,s.id,s.variant,s.fila,q.status,q.seq,q.source_digest,q.payload,s.source IS NULL AS orphan
   FROM raw s FULL JOIN latest q USING(kind,source)
   WHERE (s.day IS NULL OR s.day<=p_period OR s.kind='rep')
     AND (q.status IS NOT NULL OR (s.state<>'excluded' AND
       (s.day IS NULL OR s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income')
        OR s.variant='opening')))
 ), lotes AS (
   SELECT kind,array_agg(id ORDER BY id) AS ids,array_agg((fila).amount ORDER BY id) AS importes
   FROM elegibles WHERE unica AND variant='' AND kind IN ('sale','purchase','sale_credit','purchase_credit')
     AND (fila).day IS NOT NULL AND (fila).amount IS NOT NULL AND (fila).currency IN ('MXN','USD','EUR')
   GROUP BY kind
 ), movimientos AS (
   SELECT kind,variant='lot' AS lote,array_agg(id) AS ids
   FROM elegibles WHERE unica AND variant IN ('','lot') AND kind IN ('receipt','payment','adjustment')
     AND (fila).day IS NOT NULL AND (fila).amount IS NOT NULL AND (fila).currency IN ('MXN','USD','EUR')
   GROUP BY kind,variant
 ), repartos AS MATERIALIZED (
   SELECT l.kind,r.id_doc AS id,r.neto FROM lotes l
   CROSS JOIN LATERAL mcp_privado.lp_repartos(p_org,l.kind,l.ids,l.importes) r
   UNION ALL
   SELECT m.kind,a.id_pago,a.aplicaciones FROM movimientos m
   CROSS JOIN LATERAL mcp_privado.lp_aplicaciones(p_org,m.kind,m.ids,m.lote) a
 ), previos AS MATERIALIZED (
   SELECT kind,source,s.status,s.seq,s.source_digest,s.payload,s.orphan,s.id,s.unica,
     CASE WHEN s.orphan THEN s.payload
          WHEN s.variant='opening' THEN public.lp_bank_opening(p_org,kind,source,p_cutoff,'{}')
          ELSE mcp_privado.lp_source_before_cost_coverage(p_org,kind,source,p_cutoff,CASE WHEN s.unica THEN s.fila END,r.neto) END AS doc
   FROM elegibles s LEFT JOIN repartos r USING(kind,id)
 ), costos AS MATERIALIZED (
   SELECT DISTINCT d.source AS factura,c.id,c.moneda
   FROM previos d
   JOIN public.proveedor_facturas_conceptos pc ON pc.organization_id=p_org AND pc.proveedor_factura_id=d.id
   JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id AND c.organization_id=pc.organization_id
     AND c.origen IS DISTINCT FROM 'ajuste_factura_proveedor'
   WHERE NOT d.orphan AND d.kind='purchase' AND d.doc->>'foreign'='true' AND d.doc->>'state'='active'
     AND EXISTS(SELECT FROM public.lp_connections WHERE org=p_org AND conciliacion_2027)
     AND d.source ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 ), devengados AS MATERIALIZED (
   -- Reutilizar una sola vez el devengo ya calculado. Si falta, resolver por el lector original.
   SELECT id,doc FROM previos WHERE kind='accrual_cost' AND source=id::text AND unica
 ), datos AS MATERIALIZED (
   SELECT c.factura,c.id,c.moneda,
     CASE WHEN a.id IS NOT NULL THEN a.doc ELSE public.lp_source_before_cost_coverage(p_org,'accrual_cost',c.id::text,p_cutoff) END AS a
   FROM costos c LEFT JOIN devengados a ON a.id=c.id
 ), coberturas AS (
   SELECT factura,coalesce(jsonb_agg(mcp_privado.lp_costo_cubierto(id,moneda::text,a) ORDER BY id),'[]') AS costos FROM datos GROUP BY factura
 ), docs AS MATERIALIZED (
   SELECT d.kind,d.source,d.status,d.seq,d.source_digest,d.payload,d.orphan,
     CASE WHEN co.costos IS NOT NULL THEN d.doc || jsonb_build_object('costCoverage',co.costos) ELSE d.doc END AS doc
   FROM previos d LEFT JOIN coberturas co ON d.kind='purchase' AND d.source=co.factura AND NOT d.orphan
 ), dated AS (
   SELECT d.*,CASE WHEN d.doc->>'reclassifiedOn' IS NOT NULL THEN greatest(d.doc->>'date',d.doc->>'reclassifiedOn')
       WHEN d.doc->>'state'='active' THEN coalesce(d.doc->>'paymentOn',d.doc->>'date')
       WHEN d.doc->>'state'='cancelled' AND d.doc->>'cancelledOn'<=p_period::text THEN d.doc->>'cancelledOn'
       ELSE d.doc->>'date' END AS origin_day,
     CASE WHEN d.kind IN ('sale','sale_credit','purchase','purchase_credit')
       THEN nullif(upper(btrim(d.doc->>'uuid')),'') END AS fiscal_id
   FROM docs d
   WHERE d.doc->>'state' IS DISTINCT FROM 'excluded'
     AND NOT (d.orphan AND d.status='superseded')
 ), due AS (
   SELECT d.*,count(*) OVER (PARTITION BY fiscal_id) AS copies,
     count(*) OVER (PARTITION BY d.kind,d.source) AS origins
   FROM dated d WHERE d.origin_day IS NULL OR d.origin_day<=p_period::text
 )
 SELECT d.kind,d.source,d.origin_day,coalesce(nullif(d.doc->>'reference',''),d.source),
   d.doc->>'currency',
   CASE WHEN jsonb_typeof(d.doc->'amount')='number' THEN (d.doc->>'amount')::numeric END,
   CASE WHEN jsonb_typeof(d.doc->'rate')='number' THEN (d.doc->>'rate')::numeric END,
   d.doc->'allocations',
   CASE
     WHEN d.origins>1 OR (d.fiscal_id IS NOT NULL AND d.copies>1) THEN 'duplicate'
     WHEN d.orphan THEN 'missing_source'
     WHEN d.doc->>'state'='cancelled' AND (d.doc->>'cancelledOn' IS NULL OR
        (d.kind IN ('sale','purchase','sale_credit','purchase_credit','rep')
          AND d.doc->>'foreign' IS DISTINCT FROM 'true'
          AND d.doc->>'fiscalCancellationConfirmed' IS DISTINCT FROM 'true')) THEN 'cancelled'
     WHEN d.doc->>'state'<>'cancelled' AND d.doc->>'currency' IN ('USD','EUR')
       AND coalesce((d.doc->>'rate')::numeric,0)<=1 THEN 'missing_rate'
     -- El REP de proveedor se completa en la Bóveda. La cartola se verifica
     -- al enviar. En ambos casos sólo vale un acuse final de la misma huella.
     WHEN d.doc->>'state'='pending' AND d.status IN ('approved','linked') AND d.payload IS NOT NULL
       AND ((d.kind='rep' AND d.source LIKE 'supplier:%' AND d.payload->>'state'='pending'
             AND d.doc->>'_invoice_xml' IS NOT NULL AND d.doc->>'relatedUuid' IS NOT NULL)
          OR (d.source LIKE 'bank:%' AND d.doc->>'category'='banco_sin_aplicacion'
             AND d.doc->>'issue' IS NULL AND d.payload->>'state'='active'))
       AND public.lp_history_action(d.status,d.source_digest,d.payload,d.doc)='unchanged' THEN NULL
     WHEN d.origin_day IS NULL OR d.doc->>'state' IS NULL OR d.doc->>'state' NOT IN ('active','cancelled')
       OR nullif(d.doc->>'issue','') IS NOT NULL
       OR (d.doc->>'state'='active' AND d.kind IN ('sale','purchase','sale_credit','purchase_credit','rep')
         AND CASE WHEN d.doc->>'foreign'='true' THEN nullif(d.doc->>'_pdf','') IS NULL
         ELSE nullif(d.doc->>'_xml','') IS NULL AND nullif(d.doc->>'_invoice_xml','') IS NULL
            AND nullif(d.payload->>'xml','') IS NULL END)
       THEN 'incomplete'
     WHEN d.status IS NULL OR d.status='superseded' THEN 'not_seeded'
     WHEN d.status IN ('failed','blocked','rejected','pending') THEN d.status
     WHEN d.status IN ('queued','sending','retry') THEN 'in_transit'
     WHEN d.status NOT IN ('approved','linked') THEN 'incomplete'
     WHEN public.lp_history_action(d.status,d.source_digest,d.payload,d.doc)<>'unchanged'
       OR d.payload IS NULL THEN 'source_changed'
   END,d.status IN ('queued','sending','retry','failed') AND d.seq=0
 FROM due d
$function$
;
