-- Una apertura previa incorpora movimientos sólo hasta la víspera del corte.
-- Si la cuenta se abrió después, su primer saldo no incluye movimientos de ese día.
CREATE FUNCTION public.lp_bank_opening(p_org uuid,p_kind text,p_source text,p_cutoff date,result jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  b public.cuentas_bancarias;
  amount numeric;
  effective_day date;
  fx numeric;
  state text:='active';
  issue text;
BEGIN
  IF p_source NOT LIKE 'opening:%' OR p_kind NOT IN ('payment','receipt') THEN RETURN result; END IF;
  SELECT * INTO b FROM public.cuentas_bancarias
    WHERE organization_id=p_org AND id=substr(p_source,9)::uuid;
  IF NOT FOUND THEN RETURN result; END IF;
  effective_day:=greatest(p_cutoff-1,b.fecha_saldo_inicial);
  amount:=CASE WHEN b.fecha_saldo_inicial<p_cutoff THEN public.lp_bank_at(p_org,b.id,p_cutoff-1)
               ELSE b.saldo_inicial END;
  fx:=public.lp_rate(b.moneda::text,NULL,effective_day);
  IF b.deleted_at IS NOT NULL THEN
    state:=CASE WHEN p_kind='receipt' THEN 'cancelled' ELSE 'excluded' END;
  ELSIF amount IS NULL OR b.fecha_saldo_inicial IS NULL THEN
    state:=CASE WHEN p_kind='receipt' THEN 'pending' ELSE 'excluded' END;
    issue:='Saldo inicial bancario sin fecha o importe verificable';
  ELSIF (p_kind='receipt')<>(amount>=0) THEN
    -- La fila opuesta se excluye incluso si antes fue el signo vigente.
    -- El receptor sustituye la apertura por cuenta en una revisión indivisible.
    state:='excluded';
  ELSIF amount=0 THEN
    state:=CASE WHEN EXISTS (SELECT FROM public.lp_outbox q
      WHERE q.org=p_org AND q.source=p_source AND q.kind IN ('payment','receipt')
        AND q.payload->>'state'='active' AND (q.payload->>'openAmount')::numeric>0)
      THEN 'cancelled' ELSE 'excluded' END;
  ELSIF fx IS NULL THEN
    issue:='Paridad fiscal insuficiente para la apertura bancaria';
  END IF;
  RETURN jsonb_strip_nulls(jsonb_build_object('bankId',b.id,'reference',coalesce(b.alias,b.id::text),
    'category','apertura_bancaria','state',state,'issue',issue,'date',effective_day,'currency',b.moneda,
    'cancelledOn',CASE WHEN state='cancelled' THEN coalesce(public.lp_day(b.deleted_at),greatest(effective_day,p_cutoff)) END,
    'amount',abs(coalesce(amount,0)),'openAmount',abs(coalesce(amount,0))))||jsonb_build_object('rate',fx);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_bank_opening(uuid,text,text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.lp_seed(p_org uuid,p_cutoff date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; n integer:=0; key text;
BEGIN
  IF NOT EXISTS(SELECT FROM public.lp_connections c WHERE c.org=p_org AND c.cutoff=p_cutoff AND c.state IN ('paused','active')) THEN
    RAISE EXCEPTION 'Vinculación o corte no disponible' USING ERRCODE='22023';
  END IF;
  FOR item IN SELECT s.kind,s.id,s.variant,s.day,s.state FROM public.lp_financial_sources s
      WHERE s.organization_id=p_org AND s.state NOT IN ('excluded')
        AND (s.day>=p_cutoff OR s.kind IN ('sale','purchase','advance','accrual_cost','accrual_income') OR s.variant='opening')
      ORDER BY s.kind,s.id,s.variant
  LOOP
    IF item.variant='opening' THEN
      CONTINUE WHEN public.lp_bank_opening(p_org,item.kind,'opening:'||item.id,p_cutoff,'{}')->>'state'='excluded';
    ELSIF item.day<p_cutoff AND item.kind IN ('sale','purchase') THEN
      CONTINUE WHEN public.lp_open_at(p_org,item.kind,item.id,p_cutoff-1)=0;
    ELSIF item.day<p_cutoff AND item.state<>'active' THEN CONTINUE;
    END IF;
    key:=CASE WHEN item.variant='' THEN '' ELSE item.variant||':' END||item.id::text;
    IF item.kind='advance' AND item.day<p_cutoff AND public.lp_source(p_org,item.kind,key,p_cutoff)->>'state'='excluded' THEN CONTINUE; END IF;
    PERFORM public.lp_enqueue(p_org,item.kind,key); n:=n+1;
  END LOOP;
  RETURN n;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_seed(uuid,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_seed(uuid,date) TO service_role;
