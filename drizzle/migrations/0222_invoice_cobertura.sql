-- La asignación de CxP y el devengo del puente comparten la misma base y paridad.
-- Cada concepto se muestra una sola vez aun si tiene varios renglones de invoice.
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_before_cost_coverage;
REVOKE ALL ON FUNCTION public.lp_source_before_cost_coverage(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.invoice_cobertura(p_org uuid,p_factura uuid,p_inicio date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH costos AS MATERIALIZED (
   SELECT DISTINCT c.id,c.moneda FROM public.proveedor_facturas_conceptos pc
   JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id AND c.organization_id=pc.organization_id
    AND c.origen IS DISTINCT FROM 'ajuste_factura_proveedor'
   WHERE pc.proveedor_factura_id=p_factura AND pc.organization_id=p_org
 ), datos AS MATERIALIZED (
   SELECT id,moneda,public.lp_source_before_cost_coverage(p_org,'accrual_cost',id::text,p_inicio) AS a FROM costos
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('source',id,'currency',moneda,'original',a->'originalAmount',
   'covered',a->'coveredAmount','remaining',a->'amount','review',
   coalesce(a->>'state' NOT IN ('active','cancelled') OR nullif(a->>'issue','') IS NOT NULL
    OR a->>'originalAmount' IS NULL OR a->>'coveredAmount' IS NULL OR a->>'amount' IS NULL,true))
   ORDER BY id),'[]') FROM datos
$$;
REVOKE ALL ON FUNCTION public.invoice_cobertura(uuid,uuid,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE data jsonb:=public.lp_source_before_cost_coverage(p_org,p_kind,p_source,p_cutoff); costos jsonb;
BEGIN
 IF p_kind='purchase' AND data->>'foreign'='true' AND data->>'state'='active'
 AND EXISTS(SELECT FROM public.lp_connections WHERE org=p_org AND conciliacion_2027)
 AND p_source ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
   costos:=public.invoice_cobertura(p_org,p_source::uuid,p_cutoff);
   IF costos<>'[]'::jsonb THEN RETURN data||jsonb_build_object('costCoverage',costos); END IF;
 END IF;
 RETURN data;
END $$;
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
--> statement-breakpoint
-- Reutilizar la autorización y bloqueo de la factura. No crear versiones por un doble clic.
ALTER FUNCTION public.invoice_documentar(uuid,jsonb) RENAME TO invoice_documentar_previo;
REVOKE ALL ON FUNCTION public.invoice_documentar_previo(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.invoice_documentar(p_factura uuid,p_datos jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE anterior jsonb;
BEGIN
 anterior:=public.invoice_documentar_previo(p_factura,NULL);
 IF p_datos IS NULL THEN RETURN anterior; END IF;
 IF p_datos ? 'version' AND p_datos->>'version' IS DISTINCT FROM coalesce(anterior->>'id','0')
 THEN RAISE EXCEPTION 'LC_INVOICE_VERSION'; END IF;
 IF upper(btrim(p_datos->>'pais')) !~ '^[A-Z]{3}$' OR upper(btrim(p_datos->>'pais'))='MEX'
  OR (p_datos->>'fin_servicio')::date>(now() AT TIME ZONE 'America/Mexico_City')::date
  OR EXISTS(SELECT FROM jsonb_each_text(p_datos) d WHERE length(d.value)>2000)
 THEN RAISE EXCEPTION 'LC_INVOICE_DATOS'; END IF;
 RETURN public.invoice_documentar_previo(p_factura,p_datos||jsonb_build_object('pais',upper(trim(p_datos->>'pais'))));
END $$;
REVOKE ALL ON FUNCTION public.invoice_documentar(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.invoice_documentar(uuid,jsonb) TO authenticated;
CREATE FUNCTION public.invoice_control(p_factura uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE empresa uuid:=public.org_scope(); inicio date;
BEGIN
 PERFORM public.invoice_documentar_previo(p_factura,NULL);
 SELECT cutoff INTO STRICT inicio FROM public.lp_connections WHERE org=empresa;
 RETURN public.invoice_cobertura(empresa,p_factura,inicio);
END $$;
REVOKE ALL ON FUNCTION public.invoice_control(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.invoice_control(uuid) TO authenticated;
