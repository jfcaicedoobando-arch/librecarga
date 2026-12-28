-- Consulta de facturas por UUID del REP original o sustituto, incluso antes
-- del canje. Sólo cambia la lectura de MCP. El cobro conserva su REP y su saldo.
CREATE OR REPLACE FUNCTION public._mcp_documentos(org_ uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE term text:=trim(args->>'folio'); uid text:=upper(args->>'uuid'); page_ int:=coalesce((args->>'pagina')::int,0);
BEGIN
 IF args-ARRAY['cuenta','folio','uuid','pagina']<>'{}' OR num_nonnulls(term,uid)<>1 OR length(term) NOT BETWEEN 1 AND 80
    OR uid !~ '^[A-F0-9]{8}(-[A-F0-9]{4}){3}-[A-F0-9]{12}$' OR page_ NOT BETWEEN 0 AND 9999
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF NOT EXISTS(SELECT FROM public.cuentas_bancarias c WHERE c.organization_id=org_
     AND c.id=(args->>'cuenta')::uuid AND c.activa AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'MCP_ACCESO'; END IF;
 -- Calcular una sola vez el saldo de cada factura encontrada.
 RETURN (WITH cobros AS MATERIALIZED (
    SELECT f.id,f.numero,f.fecha_emision,f.cliente_nombre,f.estado,f.moneda,f.uuid_fiscal,f.metodo_pago,
      f.uuid_estatus_sat,f.uuid_verificado_fecha,f.sustituye_a,f.sustituida_por,f.cliente_id,f.total,
      public._saldo_factura_calc(f.id) AS saldo
    FROM public.facturas f WHERE f.organization_id=org_ AND f.deleted_at IS NULL AND
      (f.numero=term OR upper(f.uuid_fiscal::text)=uid OR (uid IS NOT NULL AND EXISTS(
        SELECT FROM public.pagos_factura p
        WHERE p.organization_id=org_ AND p.factura_id=f.id AND p.deleted_at IS NULL
          -- Sin cuenta asignada se conserva la coincidencia directa, sin abrir el historial.
          AND (p.cuenta_bancaria_id=(args->>'cuenta')::uuid OR p.cuenta_bancaria_id IS NULL)
          AND (upper(p.uuid_rep::text)=uid OR (p.cuenta_bancaria_id IS NOT NULL AND EXISTS(
            SELECT FROM public.sustituciones_rep s
            WHERE s.organization_id=org_ AND s.pago_id=p.id
              AND s.fase IN ('emitido','cancelando','rechazada','finalizada')
              AND (s.sustituto=uid::uuid OR s.original=uid::uuid)
          )))
      )))
 ), hits AS (
    SELECT 'cobro' AS accion,f.id,f.numero AS folio,f.fecha_emision AS fecha,f.cliente_nombre AS tercero,
      f.estado::text AS estado,f.moneda::text AS moneda,
      CASE WHEN f.estado='Pagada' AND abs(f.saldo)<0.005 THEN 0.00::numeric ELSE f.saldo END AS saldo,
      f.numero AS "folioInterno",NULL::text AS "folioProveedor",f.uuid_fiscal AS uuid,f.metodo_pago::text AS metodo,
      f.uuid_estatus_sat AS "estadoSat",f.uuid_verificado_fecha AS "verificadoEl",f.sustituye_a AS "sustituyeA",
      f.sustituida_por AS "sustituidaPor",f.cliente_id AS "terceroId",f.total::text AS total
    FROM cobros f
    UNION ALL
    SELECT 'pago',p.id,coalesce(p.folio_proveedor,p.folio_interno),p.fecha_emision,p.proveedor_nombre,
      p.estado_aprobacion::text,p.moneda::text,v.saldo,p.folio_interno,p.folio_proveedor,p.uuid_fiscal,NULL,
      p.uuid_estatus_sat,p.uuid_verificado_fecha,NULL,NULL,p.proveedor_id,p.total::text
    FROM public.proveedor_facturas p JOIN public.v_proveedor_facturas_saldo v
      ON v.proveedor_factura_id=p.id AND v.organization_id=org_ WHERE p.organization_id=org_
      AND (p.folio_proveedor=term OR p.folio_interno=term OR upper(p.uuid_fiscal::text)=uid) AND p.deleted_at IS NULL
 ), ranked AS (SELECT *,row_number() OVER(ORDER BY accion,id) n FROM hits)
 SELECT jsonb_build_object('documentos',coalesce(jsonb_agg((to_jsonb(r)-'n')||
    jsonb_build_object('origen','LibreCarga','saldoDecimal',r.saldo::text,
      'consultarMetodoEnBoveda',r.accion='pago' AND r.uuid IS NOT NULL) ORDER BY n)
    FILTER(WHERE n BETWEEN page_*20+1 AND page_*20+20),'[]'),'pagina',page_,'total',count(*),
    'ambiguo',count(*)>1,'truncado',count(*)>(page_+1)*20,
    'siguientePagina',CASE WHEN count(*)>(page_+1)*20 THEN page_+1 END,
    'siguientePaso',CASE WHEN count(*)=0 THEN 'consultar_boveda' WHEN count(*)>1 THEN 'verificar_uuid' ELSE 'verificar_aplicaciones' END)
 FROM ranked r);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_documentos(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
