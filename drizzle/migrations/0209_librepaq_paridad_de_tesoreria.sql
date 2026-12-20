-- La valuación de la factura admite DOF histórico. Una salida o entrada
-- en divisas necesita su propia paridad. No inferirla de la deuda ni del DOF.
CREATE OR REPLACE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb:=public.lp_source_before_recovery(p_org,p_kind,p_source,p_cutoff);
  original jsonb;
  variant_key text:=CASE WHEN p_source LIKE 'lot:%' THEN 'lot' ELSE '' END;
BEGIN
  IF p_kind IN ('advance','transfer') AND result->>'state'='cancelled'
     AND left(result->>'date',7)<left(result->>'cancelledOn',7) THEN
    SELECT s.original INTO original FROM public.lp_before_cancellation s
      WHERE s.org=p_org AND s.kind=p_kind AND s.source=p_source;
    IF FOUND THEN RETURN result||jsonb_build_object('priorMovement',original); END IF;
  END IF;
  IF p_kind NOT IN ('receipt','payment','transfer') OR result->>'state' IS DISTINCT FROM 'active'
    OR result ? 'openAmount' OR p_source LIKE 'opening:%' OR p_source LIKE 'bank:%' THEN RETURN result; END IF;

  IF p_kind IN ('receipt','payment') AND result->>'currency' IN ('USD','EUR')
     AND NOT EXISTS (
       SELECT FROM public.lp_financial_sources s WHERE s.organization_id=p_org AND s.kind=p_kind
         AND s.id=(CASE WHEN variant_key='lot' THEN substr(p_source,5) ELSE p_source END)::uuid
         AND s.variant=variant_key AND s.doc_rate>1 AND s.doc_rate<'Infinity'::numeric
     ) THEN
    result:=result||jsonb_build_object('rate',NULL,'issue',coalesce(result->>'issue',
      'Falta acreditar el tipo de cambio del cobro o pago en divisas'));
  END IF;
  -- Si el movimiento precede al saldo de la cuenta puede estar ya incluido.
  -- Contrastar ambos lados del traspaso, también al rehacer un histórico.
  IF result->>'issue' IS NULL AND EXISTS (
    SELECT FROM (VALUES(result->>'bankId'),(result->>'targetBankId')) AS leg(id)
    WHERE leg.id IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.cuentas_bancarias b WHERE b.organization_id=p_org AND b.id=leg.id::uuid
        AND b.deleted_at IS NULL AND b.fecha_saldo_inicial<=(result->>'date')::date
    )
  ) THEN RETURN result||jsonb_build_object('issue','Verifica el banco y su saldo inicial a la fecha del movimiento'); END IF;
  RETURN result;
END $$;
