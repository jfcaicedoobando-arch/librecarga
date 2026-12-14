-- Una aplicación reduce el saldo documental convertido a MXN. No redondear
-- cada parcialidad por separado: las mitades de centavo dejarían un remanente.
CREATE OR REPLACE FUNCTION public.lp_applications(p_org uuid,k text,source_id uuid,is_lot boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH applications AS (
  SELECT p.id AS pid,f.id AS d,f.uuid_fiscal AS u,p.monto AS a,p.monto_aplicado_factura AS ap,f.moneda::text AS c,
         public.lp_rate(f.moneda::text,f.tipo_cambio,f.fecha_emision) AS fx,p.fecha_pago AS day,p.created_at AS entered
  FROM public.pagos_factura p JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k='receipt' AND (CASE WHEN is_lot THEN p.lote_id ELSE p.id END)=source_id
    AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
  UNION ALL
  SELECT p.id,f.id,f.uuid_fiscal,p.monto,p.monto_en_moneda_factura,f.moneda::text,
         public.lp_rate(f.moneda::text,f.tipo_cambio_usd,f.fecha_emision),p.fecha_pago,p.created_at
  FROM public.pagos_proveedor p JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id AND f.organization_id=p.organization_id
  WHERE p.organization_id=p_org AND k IN ('payment','adjustment') AND (CASE WHEN is_lot THEN p.lote_id ELSE p.id END)=source_id AND p.deleted_at IS NULL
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
 FROM valued;
$$;
--> statement-breakpoint
-- La captura normal ya encola el movimiento editado. Una parcialidad o
-- una nota retroactiva también puede modificar el redondeo de las que siguen.
CREATE FUNCTION public.lp_refresh_applications() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  sale boolean:=TG_TABLE_NAME IN ('pagos_factura','factura_notas_credito');
  payment boolean:=TG_TABLE_NAME IN ('pagos_factura','pagos_proveedor');
  event_kind text:=CASE WHEN sale THEN 'receipt' ELSE 'payment' END;
  key_doc text:=CASE WHEN sale THEN 'factura_id' ELSE 'proveedor_factura_id' END;
  key_date text:=CASE WHEN payment THEN 'fecha_pago' WHEN sale THEN 'fecha_emision' ELSE 'fecha' END;
  touched record;
  sibling record;
BEGIN
  FOR touched IN
    SELECT (r->>'organization_id')::uuid AS org,(r->>key_doc)::uuid AS doc,
      min((r->>key_date)::date) AS since,CASE WHEN payment THEN (r->>'id')::uuid END AS current_id
    FROM (VALUES(CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END),
                (CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END)) changes(r)
    WHERE r IS NOT NULL GROUP BY 1,2,4
  LOOP
    IF NOT EXISTS(SELECT FROM public.lp_connections c WHERE c.org=touched.org AND c.state IN ('active','paused'))
      THEN CONTINUE; END IF;
    FOR sibling IN
      WITH payments AS (
        SELECT p.id,p.lote_id FROM public.pagos_factura p JOIN public.facturas f
          ON f.organization_id=p.organization_id AND f.id=p.factura_id
        WHERE sale AND p.organization_id=touched.org AND p.factura_id=touched.doc
          AND p.fecha_pago>=touched.since AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
          AND f.moneda IN ('USD','EUR')
        UNION ALL
        SELECT p.id,p.lote_id FROM public.pagos_proveedor p JOIN public.proveedor_facturas f
          ON f.organization_id=p.organization_id AND f.id=p.proveedor_factura_id
        WHERE NOT sale AND p.organization_id=touched.org AND p.proveedor_factura_id=touched.doc
          AND p.fecha_pago>=touched.since AND p.deleted_at IS NULL AND NOT p.es_ajuste AND NOT p.es_anticipo_aplicado
          AND f.moneda IN ('USD','EUR')
      ), targets AS (
        SELECT DISTINCT coalesce('lot:'||lote_id::text,id::text) AS source,
          coalesce(lote_id,id) AS source_id,lote_id IS NOT NULL AS is_lot
        FROM payments WHERE id IS DISTINCT FROM touched.current_id
      )
      SELECT t.source FROM targets t JOIN LATERAL (
        SELECT q.status,q.payload FROM public.lp_outbox q
        WHERE q.org=touched.org AND q.kind=event_kind AND q.source=t.source ORDER BY q.version DESC LIMIT 1
      ) sent ON true
      WHERE sent.status='sending' OR (sent.status IN ('approved','linked','pending','blocked','retry')
        AND sent.payload->>'state'='active'
        AND sent.payload->'applications' IS DISTINCT FROM public.lp_applications(touched.org,event_kind,t.source_id,t.is_lot))
      ORDER BY t.source
    LOOP
      PERFORM public.lp_enqueue(touched.org,event_kind,sibling.source);
    END LOOP;
  END LOOP;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_refresh_applications() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_refresh_apps AFTER INSERT OR UPDATE OR DELETE ON public.pagos_factura
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_applications();
--> statement-breakpoint
CREATE TRIGGER lp_refresh_apps AFTER INSERT OR UPDATE OR DELETE ON public.pagos_proveedor
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_applications();
--> statement-breakpoint
CREATE TRIGGER lp_refresh_apps AFTER INSERT OR UPDATE OR DELETE ON public.factura_notas_credito
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_applications();
--> statement-breakpoint
CREATE TRIGGER lp_refresh_apps AFTER INSERT OR UPDATE OR DELETE ON public.proveedor_notas_credito
FOR EACH ROW EXECUTE FUNCTION public.lp_refresh_applications();
