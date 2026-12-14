-- Un anticipo bancario no puede modificar un periodo que la propia cuenta
-- excluye de su saldo. La devolución total se compara a precisión monetaria.
CREATE FUNCTION public.lp_check_advance_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE starts date;
BEGIN
  IF TG_TABLE_NAME='bbva_movimientos' THEN
    IF NEW.anticipo_proveedor_id IS NULL OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
    SELECT fecha_saldo_inicial INTO starts FROM public.cuentas_bancarias
      WHERE organization_id=NEW.organization_id AND id=NEW.cuenta_bancaria_id FOR SHARE;
    IF starts IS NULL OR NEW.fecha<starts THEN
      RAISE EXCEPTION 'LC_ANTICIPO_FECHA_BANCO: El movimiento es anterior al saldo inicial de la cuenta (%).',starts
        USING ERRCODE='23514';
    END IF;
  ELSIF NEW.estado='devuelto' AND OLD.estado IS DISTINCT FROM NEW.estado THEN
    IF NEW.monto_devuelto IS DISTINCT FROM round(OLD.saldo_disponible,2) THEN
      RAISE EXCEPTION 'LC_ANTICIPO_DEVOLUCION_TOTAL: La devolución debe coincidir con el saldo al centavo (%).',
        round(OLD.saldo_disponible,2) USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_check_advance_balance() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_advance_amount BEFORE UPDATE OF estado ON public.anticipos_proveedor
FOR EACH ROW EXECUTE FUNCTION public.lp_check_advance_balance();
--> statement-breakpoint
CREATE TRIGGER lp_advance_date BEFORE INSERT OR UPDATE OF fecha,cuenta_bancaria_id,anticipo_proveedor_id,deleted_at ON public.bbva_movimientos
FOR EACH ROW WHEN (NEW.anticipo_proveedor_id IS NOT NULL) EXECUTE FUNCTION public.lp_check_advance_balance();
--> statement-breakpoint
-- La distribución acumulada de 0157 conserva cada centavo. Un tramo que
-- redondea a cero no representa una partida contable.
ALTER FUNCTION public.lp_document_split(uuid,text,uuid,numeric) RENAME TO lp_document_split_gross;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_document_split_gross(uuid,text,uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_document_split(p_org uuid,k text,doc uuid,face numeric) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(part ORDER BY i),'[]'::jsonb)
  FROM jsonb_array_elements(public.lp_document_split_gross(p_org,k,doc,face)) WITH ORDINALITY a(part,i)
  WHERE (part->>'amount')::numeric IS DISTINCT FROM 0;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_document_split(uuid,text,uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_before_integrity;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source_before_integrity(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  payload jsonb:=public.lp_source_before_integrity(p_org,p_kind,p_source,p_cutoff);
  end_date date;
  base numeric;
  split jsonb;
BEGIN
  IF payload->>'state'='cancelled' AND p_kind IN ('transfer','advance') THEN
    IF p_kind='transfer' THEN
      SELECT public.lp_day(t.deleted_at) INTO end_date FROM public.traspasos_bancarios t
      WHERE t.id=p_source::uuid AND t.organization_id=p_org;
    ELSE
      SELECT public.lp_day(a.deleted_at) INTO end_date FROM public.anticipos_proveedor a
      WHERE a.id=p_source::uuid AND a.organization_id=p_org;
    END IF;
    IF end_date IS NOT NULL THEN RETURN payload||jsonb_build_object('cancelledOn',end_date); END IF;
    RETURN payload||jsonb_build_object('issue','Verifica la fecha de baja en LibreCarga');
  END IF;
  IF payload->>'state' IS DISTINCT FROM 'active' THEN RETURN payload; END IF;
  IF p_kind IN ('advance','advance_refund') AND payload->>'bankId' IS NOT NULL AND EXISTS (
    SELECT FROM public.cuentas_bancarias a WHERE a.id=(payload->>'bankId')::uuid AND a.organization_id=p_org
      AND ((payload->>'date')::date<a.fecha_saldo_inicial OR a.fecha_saldo_inicial IS NULL)
  ) THEN RETURN payload||jsonb_build_object('issue','El movimiento es anterior al saldo inicial del banco'); END IF;
  IF p_kind NOT IN ('sale','purchase','sale_credit','purchase_credit') THEN RETURN payload; END IF;
  SELECT (s.details->>'_base')::numeric INTO base FROM public.lp_financial_sources s
    WHERE s.organization_id=p_org AND s.kind=p_kind AND s.id=p_source::uuid;
  IF p_kind IN ('purchase','purchase_credit') AND payload->>'foreign'='true' AND payload->>'uuid' IS NULL
    AND round(base,2) IS DISTINCT FROM round((payload->>'amount')::numeric,2) THEN
    RETURN payload||jsonb_build_object('issue',coalesce(payload->>'issue',
      'El subtotal extranjero difiere del total. Revisa el desglose de impuestos y descuentos antes de contabilizar.'));
  END IF;
  IF payload->'allocations' @> '[{"thirdParty":true}]'::jsonb THEN
    -- El total conserva impuestos y cartera. Sólo las bases económicas se
    -- reparten entre el ingreso propio y el dinero por cuenta del cliente.
    split:=public.lp_document_split(p_org,p_kind,p_source::uuid,base);
    IF base IS NULL OR base<=0 OR (SELECT sum((a->>'amount')::numeric)
      FROM jsonb_array_elements(split) a) IS DISTINCT FROM round(base,2) THEN
      RETURN payload||jsonb_build_object('issue','Revisa las bases netas de los conceptos por cuenta de terceros');
    END IF;
    payload:=payload||jsonb_build_object('allocations',split);
  END IF;
  RETURN payload;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- La deuda incluye los importes por cuenta del cliente, pero las cuentas
-- de resultados sólo recogen las partidas propias de cada documento.
CREATE OR REPLACE FUNCTION public.lp_balances(p_org uuid,p_period date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH cut AS (SELECT date_trunc('month',p_period)::date AS first_day), docs AS (
   SELECT s.*,public.lp_rate(s.currency,s.doc_rate,s.day) AS rate,(s.details->>'_end')::date AS ended,
     (s.details->>'_base')::numeric AS base
   FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind IN ('sale','purchase','sale_credit','purchase_credit')
     AND s.day<=p_period AND s.state<>'excluded' AND coalesce((s.details->>'_sandbox')::boolean,false)=false
 ), debt AS (
   SELECT kind,public.lp_open_at(p_org,kind,id,p_period) AS bal,rate FROM docs WHERE kind IN ('sale','purchase')
 ), activity AS (
   SELECT d.kind,d.id,d.amount,d.rate,d.base, (CASE WHEN d.day>=c.first_day THEN 1 ELSE 0 END
     - CASE WHEN d.ended BETWEEN c.first_day AND p_period THEN 1 ELSE 0 END)
     * CASE WHEN d.kind IN ('sale_credit','purchase_credit') THEN -1 ELSE 1 END AS sign
   FROM docs d CROSS JOIN cut c WHERE d.state<>'cancelled' OR d.ended IS NOT NULL
 ), allocation AS MATERIALIZED (
   SELECT kind,sign,round(base*rate,2) AS mxn,base AS amount,public.lp_document_split(p_org,kind,id,base) AS parts
   FROM activity WHERE sign<>0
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
   SELECT 'banks',public.lp_bank_at(p_org,b.id,p_period)*public.lp_rate(b.moneda::text,NULL,p_period)
   FROM public.cuentas_bancarias b WHERE b.organization_id=p_org AND b.fecha_saldo_inicial<=p_period
    AND (b.deleted_at IS NULL OR public.lp_day(b.deleted_at)>p_period)
 ), totals AS (
   SELECT metric,CASE WHEN count(*)=count(value) THEN round(sum(value),2) END AS total FROM components GROUP BY metric
 )
 SELECT jsonb_object_agg(keys.key,CASE WHEN t.metric IS NULL THEN 0 ELSE t.total END)
 FROM unnest(ARRAY['cxc','cxp','banks','revenue','costs']) keys(key) LEFT JOIN totals t ON t.metric=keys.key;
$$;
--> statement-breakpoint
-- Sólo reenviar versiones pendientes cuyo contenido cambió.
SELECT public.lp_enqueue(q.org,q.kind,q.source)
  FROM public.lp_outbox q JOIN public.lp_connections c ON c.org=q.org
 WHERE c.state IN ('paused','active') AND q.status IN ('pending','blocked')
   AND q.kind IN ('transfer','advance','advance_refund','sale','sale_credit','purchase','purchase_credit')
   AND q.source ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   AND NOT EXISTS (SELECT FROM public.lp_outbox n WHERE n.org=q.org AND n.kind=q.kind
     AND n.source=q.source AND n.version>q.version)
   AND public.lp_source(q.org,q.kind,q.source,c.cutoff)
     IS DISTINCT FROM public.lp_source_before_integrity(q.org,q.kind,q.source,c.cutoff);
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
