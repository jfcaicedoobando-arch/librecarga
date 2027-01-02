-- Optimización del cierre. Detener el reemplazo si entretanto cambió
-- alguna de las definiciones revisadas. No se modifican permisos ni datos.
DO $previa$
DECLARE
  distinta text;
BEGIN
  SELECT p.proname INTO distinta FROM (VALUES
    ('public.lp_day(timestamp with time zone)'::regprocedure,'2bd21a68e377905d927cff6b7bb64fc5219642e76d7df9d319fa8da0f54da9c5'),
    ('public.lp_customs_category(text)'::regprocedure,'7be18beabd90ae4ed7233c562f1dfd89b5a3a48bac11e8f479d9a1b329a3a6c2'),
    ('public.lp_rate(text,numeric,date)'::regprocedure,'a6bd49bba358085a3546ea90f7d785b88199716b4d502deb0e8f55a2b01a1784'),
    ('public.lp_source_digest(jsonb)'::regprocedure,'0222688b5de65100a930b17bee13092d31c9b5cad69ce3b497b9c268c1d2af61'),
    ('public.lp_document_split_gross(uuid,text,uuid,numeric)'::regprocedure,'0fe786db2454c284e4ab5ede4e9e168d591f3fb505862e4f4f5f29d89ab40913'),
    ('public.lp_document_split(uuid,text,uuid,numeric)'::regprocedure,'0facfa412665f854a83ef0b2a1bd2aae24481d08531a0d3e0b273971fd8fdd0b'),
    ('public.lp_applications(uuid,text,uuid,boolean)'::regprocedure,'7608923505e5067dda858758feb966944396bef86d12577e053a642c6b0d953e'),
    ('public.lp_sale_coverage(uuid,uuid)'::regprocedure,'2a125ca25d4a16c4210e67f1c2e387d5352961ff45dc1f83281645a1500f42b4'),
    ('public.lp_source_base(uuid,text,text,date)'::regprocedure,'41f3a67aa6b9c3d58786f02792e466f092b0919c93ac472ea830daa9d84a6e7c'),
    ('public.lp_source_before_accruals(uuid,text,text,date)'::regprocedure,'9c377d9b427b236984c1a60c7abf5d7d3d3eef7f9d30feafbe2eb238c9ab8b38'),
    ('public.lp_source_before_recovery(uuid,text,text,date)'::regprocedure,'932573cfcfb1e120a2e8836250f339b2cff35542a47c433c05813dc25d9fa5f8'),
    ('public.lp_balances(uuid,date)'::regprocedure,'1b381ef2216c10199032d261daca43ee7fee450a0edb49e62d5acddaa84d6a04')
  ) AS esperado(funcion,huella)
  JOIN pg_catalog.pg_proc p ON p.oid=esperado.funcion
  WHERE encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>esperado.huella LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'Revisar la definición de % antes de optimizar el cierre',distinta; END IF;
END $previa$;
--> statement-breakpoint
CREATE INDEX lp_cf_proforma_origen_viva
  ON public.conceptos_factura(proforma_id_origen,organization_id,factura_id)
  WHERE deleted_at IS NULL AND proforma_id_origen IS NOT NULL;
--> statement-breakpoint
-- Las tres rutas hacia una factura conservan los mismos filtros de organización, moneda y estado.
-- La vista tiene otras 25 ramas. Se sustituye sólo el EXISTS de los ingresos devengados.
DO $vista$
DECLARE
  vista text:=pg_get_viewdef('public.lp_financial_sources_before_dates'::regclass,true);
  inicio integer:=strpos(vista,'CROSS JOIN LATERAL ( SELECT (EXISTS');
  fin integer:=strpos(vista,' AS covered) billed') + length(' AS covered) billed');
BEGIN
  IF md5(vista)<>'85980d49189dae1f5866e0f74ec4ba26' OR inicio=0 OR fin<=inicio THEN
    RAISE EXCEPTION 'Revisar la definición de lp_financial_sources_before_dates';
  END IF;
  EXECUTE 'CREATE OR REPLACE VIEW public.lp_financial_sources_before_dates WITH (security_invoker=true) AS '
    || overlay(vista PLACING $ingreso$CROSS JOIN LATERAL (
       SELECT EXISTS (
         SELECT FROM (
           SELECT x.id FROM public.facturas x
             WHERE x.organization_id=t.organization_id AND x.proforma_id=t.proforma_id
           UNION ALL
           SELECT unnest(ARRAY[pr.factura_id,pr.factura_secundaria_id]) FROM public.proformas pr
             WHERE pr.organization_id=t.organization_id AND pr.id=t.proforma_id
           UNION ALL
           SELECT cf.factura_id FROM public.conceptos_factura cf
             WHERE cf.organization_id=t.organization_id AND cf.proforma_id_origen=t.proforma_id AND cf.deleted_at IS NULL
         ) links JOIN public.facturas f ON f.id=links.id
         WHERE t.proforma_id IS NOT NULL AND f.organization_id=t.organization_id AND f.moneda=t.moneda
           AND f.deleted_at IS NULL AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
           AND f.ambiente IS DISTINCT FROM 'sandbox'
       ) AS covered
     ) billed$ingreso$ FROM inicio FOR fin-inicio);
END $vista$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_sale_coverage(p_org uuid,p_id uuid)
RETURNS TABLE(covered numeric,billed_on date,issue text)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  c public.conceptos_venta;
  pr public.proformas;
  group_total numeric;
  group_size integer;
  direct_total numeric;
  linked_total numeric;
  has_ambiguous boolean;
  invalid_link boolean;
  has_lineage boolean;
BEGIN
  SELECT * INTO STRICT c FROM public.conceptos_venta WHERE organization_id=p_org AND id=p_id;
  covered:=0;
  IF c.proforma_id IS NOT NULL THEN
    SELECT * INTO pr FROM public.proformas
      WHERE organization_id=p_org AND id=c.proforma_id AND deleted_at IS NULL
        AND estado_proforma<>'cancelada';
    IF NOT FOUND THEN
      issue:='Verifica la proforma del ingreso y su estado';
      RETURN NEXT; RETURN;
    END IF;
    SELECT count(*),round(sum(v.total),2) INTO group_size,group_total
      FROM public.conceptos_venta v WHERE v.organization_id=p_org AND v.proforma_id=c.proforma_id
        AND v.moneda=c.moneda AND v.deleted_at IS NULL AND v.total>0;
    -- UNION cuenta una sola vez una factura vinculada por varios caminos.
    -- La validación de cada línea, incluso en consolidadas, sigue en lines.
    WITH candidatas AS MATERIALIZED (
      SELECT x.id FROM public.facturas x
        WHERE x.organization_id=p_org AND x.proforma_id IN (c.proforma_id,pr.consolidada_en)
      UNION SELECT pr.factura_id
      UNION SELECT pr.factura_secundaria_id
      UNION SELECT x.factura_id FROM public.conceptos_factura x
        WHERE x.organization_id=p_org AND x.proforma_id_origen=c.proforma_id AND x.deleted_at IS NULL
    ), lines AS (
      SELECT f.fecha_emision,cf.total,cf.embarque_id,cf.moneda,f.uuid_estatus_sat,
        CASE WHEN jsonb_typeof(cf.origen_fiscal->'lineas')='array' THEN cf.origen_fiscal->'lineas' END AS lineage,
        (cf.proforma_id_origen=c.proforma_id OR (cf.proforma_id_origen IS NULL AND
          (f.proforma_id=c.proforma_id OR f.id IN (pr.factura_id,pr.factura_secundaria_id)))) AS related,
        cf.origen_fiscal->'lineas' @> jsonb_build_array(jsonb_build_object(
          'concepto_venta_id',p_id,'proforma_id',c.proforma_id)) AS specific
      FROM candidatas a
      CROSS JOIN LATERAL (
        SELECT x.id,x.proforma_id,x.fecha_emision,x.uuid_estatus_sat
        FROM public.facturas x
        WHERE x.id=a.id AND x.organization_id=p_org AND x.moneda=c.moneda AND x.deleted_at IS NULL
          AND x.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada')
          AND x.ambiente IS DISTINCT FROM 'sandbox'
        OFFSET 0 -- Mantener la búsqueda por id sin recorrer la tabla por concepto.
      ) f LEFT JOIN public.conceptos_factura cf
        ON cf.organization_id=p_org AND cf.factura_id=f.id AND cf.deleted_at IS NULL
      WHERE (f.proforma_id=c.proforma_id OR f.id IN (pr.factura_id,pr.factura_secundaria_id)
          OR cf.proforma_id_origen=c.proforma_id OR f.proforma_id=pr.consolidada_en)
    )
    SELECT round(sum(total) FILTER (WHERE specific AND jsonb_array_length(lineage)=1),2),
      round(sum(total) FILTER (WHERE related),2),max(fecha_emision),
      bool_or(lineage IS NULL OR (specific AND jsonb_array_length(lineage)<>1)),
      bool_or(total IS NULL OR total<=0 OR moneda<>c.moneda OR uuid_estatus_sat='Cancelado'
        OR (embarque_id IS NOT NULL AND embarque_id<>c.embarque_id
        AND (specific OR group_size=1))),bool_or(lineage IS NOT NULL)
      INTO direct_total,linked_total,billed_on,has_ambiguous,invalid_link,has_lineage
      FROM lines WHERE related OR specific;
    IF invalid_link THEN
      issue:='Verifica el desglose de la factura de venta';
    ELSIF NOT has_ambiguous AND direct_total IS NOT NULL THEN
      covered:=direct_total;
    ELSIF linked_total IS NOT NULL AND group_size=1 AND NOT has_lineage THEN
      covered:=linked_total;
    ELSIF linked_total=group_total AND NOT has_lineage THEN
      covered:=round(c.total,2);
    ELSIF has_ambiguous OR linked_total>group_total OR (group_size=1 AND has_lineage) THEN
      issue:='Desglosa la facturación parcial de la proforma por concepto';
    END IF;
  END IF;
  IF issue IS NULL AND covered=0 AND (c.estado_facturacion='facturado'
      OR (c.estado_facturacion='en_proforma' AND c.proforma_id IS NULL)
      OR pr.estado_proforma='facturada' OR pr.folio_factura_externa IS NOT NULL
      OR EXISTS (SELECT FROM public.embarques e WHERE e.id=c.embarque_id AND e.organization_id=p_org AND e.facturado_historico)) THEN
    issue:='Falta el vínculo entre la partida histórica y su factura definitiva';
  END IF;
  RETURN NEXT;
END;
$$;
--> statement-breakpoint
-- El plan genérico del cierre no conoce p_kind. Un literal por tipo permite
-- descartar de antemano las ramas ajenas de la vista UNION ALL. La consulta
-- original queda de respaldo para cualquier origen que se añada después.
DO $fuentes$
DECLARE
  def text:=pg_get_functiondef('public.lp_source_base(uuid,text,text,date)'::regprocedure);
  consulta text:=$sql$SELECT s.* INTO rowdata FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind=p_kind AND s.id=v_id AND s.variant=v_variant;$sql$;
  tipo text;
  casos text:='CASE p_kind';
BEGIN
  IF cardinality(string_to_array(def,consulta))<>2 THEN
    RAISE EXCEPTION 'Revisar el lector de lp_source_base';
  END IF;
  FOREACH tipo IN ARRAY ARRAY[
    'sale','purchase','sale_credit','purchase_credit','rep','payment','receipt','adjustment',
    'accrual_income','accrual_cost','advance','advance_refund','advance_apply','transfer',
    'commission','commission_payment','insurance'
  ] LOOP
    casos:=casos || format(E'\n    WHEN %L THEN %s',tipo,
      replace(consulta,'s.kind=p_kind',format('s.kind=%L',tipo)));
  END LOOP;
  EXECUTE replace(def,consulta,casos || E'\n    ELSE ' || consulta || E'\n  END CASE;');
END $fuentes$;
--> statement-breakpoint
-- Mismos predicados que las guardas de cada lector. Se mantienen tanto la
-- paridad de pagos como las bases de facturas extranjeras y de terceros.
DO $detalle$
DECLARE
  def text;
  ancla text:='s.organization_id=p_org AND s.kind=p_kind';
BEGIN
  def:=pg_get_functiondef('public.lp_source_before_accruals(uuid,text,text,date)'::regprocedure);
  IF cardinality(string_to_array(def,ancla))<>2 THEN
    RAISE EXCEPTION 'Revisar el lector de paridad';
  END IF;
  EXECUTE replace(def,ancla,ancla || $sql$ AND s.kind IN ('receipt','payment') AND s.variant IN ('','lot')$sql$);

  -- Sólo estos dos controles usan el subtotal. Cuando ninguno aplica,
  -- el resultado ya es definitivo y no hace falta reconstruir la factura.
  def:=pg_get_functiondef('public.lp_source_before_recovery(uuid,text,text,date)'::regprocedure);
  ancla:=$sql$SELECT (s.details->>'_base')::numeric INTO base FROM public.lp_financial_sources s$sql$;
  IF cardinality(string_to_array(def,ancla))<>2 THEN
    RAISE EXCEPTION 'Revisar el lector de bases';
  END IF;
  EXECUTE replace(def,ancla,$sql$IF (
    (p_kind IN ('purchase','purchase_credit') AND payload->>'foreign'='true' AND payload->>'uuid' IS NULL)
    OR payload->'allocations' @> '[{"thirdParty":true}]'::jsonb
  ) IS NOT TRUE THEN RETURN payload; END IF;
  $sql$||ancla);
END $detalle$;
--> statement-breakpoint
-- El filtro y el total reutilizan el mismo saldo documental al corte.
DO $saldos$
DECLARE
  def text:=pg_get_functiondef('public.lp_balances(uuid,date)'::regprocedure);
BEGIN
  IF cardinality(string_to_array(def,'debt AS ('))<>2 THEN
    RAISE EXCEPTION 'Revisar el cálculo de lp_balances';
  END IF;
  EXECUTE replace(def,'debt AS (','debt AS MATERIALIZED (');
END $saldos$;
--> statement-breakpoint
-- PL/pgSQL conserva un plan preparado por sesión para estas lecturas
-- repetidas por documento. Las funciones conservan su volatilidad, nivel
-- de privilegios, tratamiento de NULL y search_path.
CREATE OR REPLACE FUNCTION public.lp_day(t timestamp with time zone)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
BEGIN
  RETURN (t AT TIME ZONE 'America/Mexico_City')::date;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_customs_category(label text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
BEGIN
  RETURN substring(label FROM '^(CUS-(?:DTA|IGI|IVA))(?: ·|$)');
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_rate(currency text, documented numeric, fiscal_day date) RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
 RETURN CASE WHEN currency='MXN' THEN 1 WHEN currency IN ('USD','EUR') THEN
    coalesce(CASE WHEN documented>1 THEN documented END,public.tc_dof_moneda(fiscal_day,currency)) END;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_source_digest(p_data jsonb)
 RETURNS bytea
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  RETURN (SELECT sha256(convert_to(jsonb_build_array(p_data,(
    SELECT jsonb_agg(jsonb_build_array(o.id,o.updated_at) ORDER BY o.id)
      FROM storage.objects o WHERE o.bucket_id='facturas' AND o.name IN (
        SELECT split_part(regexp_replace(v,'^https?://[^/]+/storage/v1/object/(sign|public|authenticated)/facturas/','', 'i'),'?',1)
          FROM unnest(ARRAY[p_data->>'_xml',p_data->>'_invoice_xml',p_data->>'_pdf']) v
      )
  ))::text,'UTF8'))
  );
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_document_split_gross(p_org uuid, k text, doc uuid, face numeric) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' SET plan_cache_mode='force_generic_plan' AS $$
BEGIN
 RETURN (
 WITH parent AS (
   SELECT f.id,f.embarque_id,f.subtotal FROM public.facturas f
   WHERE f.organization_id=p_org AND k IN ('sale','sale_credit')
     AND f.id=CASE WHEN k='sale' THEN doc ELSE (
       SELECT n.factura_id FROM public.factura_notas_credito n WHERE n.organization_id=p_org AND n.id=doc
     ) END
   UNION ALL
   SELECT f.id,f.embarque_id,f.subtotal FROM public.proveedor_facturas f
   WHERE f.organization_id=p_org AND k IN ('purchase','purchase_credit')
     AND f.id=CASE WHEN k='purchase' THEN doc ELSE (
       SELECT n.proveedor_factura_id FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org AND n.id=doc
     ) END
 ), links AS (
   SELECT coalesce(cf.embarque_id,p.embarque_id) AS ship,cf.total AS w,public.lp_customs_category(cf.descripcion) AS category FROM parent p JOIN public.conceptos_factura cf
     ON cf.factura_id=p.id AND cf.organization_id=p_org WHERE k IN ('sale','sale_credit') AND cf.deleted_at IS NULL AND cf.total>0
   UNION ALL
   SELECT cc.embarque_id, pc.monto*coalesce(nullif(pc.cantidad,0),1),public.lp_customs_category(cc.concepto) FROM parent p JOIN public.proveedor_facturas_conceptos pc
     ON pc.proveedor_factura_id=p.id AND pc.organization_id=p_org JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id AND cc.organization_id=p_org
     WHERE k IN ('purchase','purchase_credit') AND cc.deleted_at IS NULL AND cc.origen<>'ajuste_factura_proveedor' AND pc.monto>0 AND coalesce(nullif(pc.cantidad,0),1)>0
 ), weights AS (
   SELECT ship,w,category FROM links
   UNION ALL
   SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM links) THEN coalesce(p.embarque_id,(
       SELECT (array_agg(fe.embarque_id ORDER BY fe.embarque_id))[1] FROM public.factura_embarques fe
       WHERE fe.organization_id=p_org AND fe.factura_id=p.id AND fe.activa AND k IN ('sale','sale_credit') HAVING count(*)=1))
       ELSE NULL END, greatest(0,p.subtotal-coalesce((SELECT sum(w) FROM links),0)),NULL::text
   FROM parent p
 ), proportions AS (
   SELECT ship,category,sum(w)/NULLIF(sum(sum(w)) OVER (),0) AS share FROM weights WHERE w>0 GROUP BY ship,category
 ), nc_lines AS (
   SELECT cf.embarque_id AS ship,public.lp_customs_category(cf.descripcion) AS category,(line->>'cantidad')::numeric*(line->>'precio_unitario')::numeric AS w
   FROM public.factura_notas_credito n CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(n.conceptos)='array' THEN mcp_privado.conceptos_nc(n) ELSE '[]'::jsonb END) line
   LEFT JOIN public.conceptos_factura cf ON cf.organization_id=p_org AND cf.factura_id=n.factura_id AND cf.id::text=line->>'concepto_factura_id' AND cf.deleted_at IS NULL
   WHERE k='sale_credit' AND n.organization_id=p_org AND n.id=doc
 ), final_weights AS (
   SELECT p.ship,p.category,p.share AS w FROM proportions p WHERE NOT EXISTS(SELECT 1 FROM nc_lines WHERE w>0)
   UNION ALL SELECT l.ship,l.category,l.w FROM nc_lines l WHERE l.ship IS NOT NULL AND l.w>0
   UNION ALL SELECT p.ship,p.category,p.share*l.w FROM proportions p CROSS JOIN nc_lines l WHERE l.ship IS NULL AND l.w>0
 ), grp AS (
   SELECT ship,category,sum(w) AS w FROM final_weights WHERE w>0 GROUP BY ship,category
 ), running AS (
   SELECT ship,w,category,sum(w) OVER (ORDER BY ship NULLS LAST,category NULLS FIRST) AS upto,sum(w) OVER() AS total FROM grp
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('shipmentId',e.id,'reference',coalesce(e.expediente,e.id::text),
    'mode',e.modo,'category',r.category,'thirdParty',CASE WHEN r.category IS NOT NULL THEN true END,
    'amount',round(face*r.upto/r.total,2)-round(face*(r.upto-r.w)/r.total,2))) ORDER BY e.id,r.category NULLS FIRST),'[]'::jsonb)
 FROM running r JOIN public.embarques e ON e.id=r.ship AND e.organization_id=p_org
 );
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_document_split(p_org uuid, k text, doc uuid, face numeric) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' SET plan_cache_mode='force_generic_plan' AS $$
BEGIN
 RETURN (
  SELECT coalesce(jsonb_agg(part ORDER BY i),'[]'::jsonb)
  FROM jsonb_array_elements(public.lp_document_split_gross(p_org,k,doc,face)) WITH ORDINALITY a(part,i)
  WHERE (part->>'amount')::numeric IS DISTINCT FROM 0
 );
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_applications(p_org uuid, k text, source_id uuid, is_lot boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' SET plan_cache_mode='force_generic_plan' AS $$
BEGIN
 RETURN (
 WITH applications AS (
  SELECT p.id AS pid,f.id AS d,f.uuid_fiscal AS u,p.monto AS a,p.monto_aplicado_factura AS ap,f.moneda::text AS c,
         public.lp_rate(f.moneda::text,f.tipo_cambio,f.fecha_emision) AS fx,p.fecha_pago AS day,p.created_at AS entered
  FROM public.pagos_factura p JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k='receipt' AND (
     (is_lot AND p.lote_id=source_id) OR (is_lot IS NOT TRUE AND p.id=source_id)
   )
    AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
  UNION ALL
  SELECT p.id,f.id,f.uuid_fiscal,p.monto,p.monto_en_moneda_factura,f.moneda::text,
         public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision),p.fecha_pago,p.created_at
  FROM public.pagos_proveedor p JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k IN ('payment','adjustment') AND (
     (is_lot AND p.lote_id=source_id) OR (is_lot IS NOT TRUE AND p.id=source_id)
   ) AND p.deleted_at IS NULL
 ), balances AS MATERIALIZED (
  -- lp_open_at es el saldo al final del día. Deshacer sólo las aplicaciones
  -- posteriores de esa misma fecha, incluyendo las de otros lotes.
  SELECT x.*, CASE WHEN c IN ('USD','EUR') AND k IN ('receipt','payment') THEN
    CASE WHEN k='receipt' THEN public.lp_open_at(p_org,'sale',d,day)+(
      SELECT coalesce(sum(q.monto_aplicado_factura),0) FROM public.pagos_factura q
      WHERE q.organization_id=p_org AND q.factura_id=x.d AND q.fecha_pago=x.day
        AND (q.created_at,q.id)>(x.entered,x.pid)
        AND (q.deleted_at IS NULL OR public.lp_day(q.deleted_at)>x.day)
        AND (NOT public.pago_rep_anulado(q.estado_rep) OR public.lp_day(q.rep_cancelado_en)>x.day))
    ELSE public.lp_open_at(p_org,'purchase',d,day)+(
      SELECT coalesce(sum(q.monto_en_moneda_factura),0) FROM public.pagos_proveedor q
      WHERE q.organization_id=p_org AND q.proveedor_factura_id=x.d AND q.fecha_pago=x.day
        AND (q.created_at,q.id)>(x.entered,x.pid)
        AND (q.deleted_at IS NULL OR public.lp_day(q.deleted_at)>x.day))
    END
  END AS remaining
  FROM applications x
 ), valued AS (
  SELECT b.*,round((remaining+ap)*fx,2)-round(remaining*fx,2) AS applied_mxn FROM balances b
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',d,'uuid',u,'amount',a,'applied',ap,'currency',c,'rate',fx) ||
   CASE WHEN c IN ('USD','EUR') AND k IN ('receipt','payment') AND applied_mxn IS DISTINCT FROM round(ap*fx,2)
     THEN jsonb_build_object('appliedMxn',applied_mxn) ELSE '{}'::jsonb END ORDER BY d,pid),'[]'::jsonb)
 FROM valued
 );
END;
$$;
