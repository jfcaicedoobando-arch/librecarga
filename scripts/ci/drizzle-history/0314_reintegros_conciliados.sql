-- El reintegro se demuestra con el vínculo vigente, sin registrar cobros ni
-- convertir la clasificación de la línea en un estado persistente del auxiliar.
CREATE FUNCTION public._banco_reintegro_conciliado(m public.bbva_movimientos)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT CASE WHEN m.estado_conciliacion='Pendiente' AND m.deleted_at IS NULL
   AND m.abono>0 AND m.cargo=0 AND num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,
     m.pago_proveedor_id,m.pago_proveedor_lote_id,m.anticipo_proveedor_id,m.traspaso_id)=0
 THEN EXISTS (
   SELECT FROM public.banco_aplicaciones a
   WHERE a.movimiento_id=m.id AND a.reverso IS NULL
     AND NOT EXISTS (SELECT FROM public.banco_aplicaciones z WHERE z.reverso=a.id)
   -- Todas las aplicaciones cuentan para el total. Una aplicación mixta,
   -- inválida o incompleta impide dar por resuelto el abono.
   HAVING sum(a.importe)=m.abono AND bool_and(EXISTS (
     SELECT FROM public.banco_evidencias e
     JOIN public.cuentas_bancarias c ON c.id=e.cuenta_id AND c.organization_id=e.organization_id
       AND c.activa AND c.deleted_at IS NULL AND c.moneda::text=e.moneda
     CROSS JOIN LATERAL (
       SELECT v.* FROM public.banco_revision v WHERE v.evidencia_id=e.id ORDER BY v.id DESC LIMIT 1
     ) r
     WHERE e.id=a.evidencia_id AND e.organization_id=m.organization_id AND e.cuenta_id=m.cuenta_bancaria_id
       AND e.importe>0 AND e.fecha>=c.fecha_saldo_inicial AND m.fecha>=c.fecha_saldo_inicial
       AND r.naturaleza='Reintegro' AND NOT r.aclaracion AND NOT r.historica AND r.contraparte IS NULL
       AND (EXISTS (
         SELECT FROM public.banco_estados d
         JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
         WHERE d.digest=e.origen AND d.organization_id=e.organization_id AND d.cuenta_id=e.cuenta_id
           AND d.moneda=e.moneda AND d.motivo_retiro IS NULL AND e.fecha BETWEEN d.desde AND d.hasta
       ) OR EXISTS (
         SELECT FROM public.banco_originales o WHERE o.cuenta_id=e.cuenta_id AND o.digest=e.origen
           AND o.archivo ~* '[.](xlsx|csv)$' AND NOT EXISTS (
             SELECT FROM public.banco_estados d WHERE d.cuenta_id=o.cuenta_id AND d.digest=o.digest)
       ))
       AND EXISTS (
         SELECT FROM public.banco_aplicaciones x
         LEFT JOIN public.bbva_movimientos b ON b.id=x.movimiento_id AND b.organization_id=e.organization_id
           AND b.cuenta_bancaria_id=e.cuenta_id AND b.deleted_at IS NULL AND b.abono>b.cargo
         WHERE x.evidencia_id=e.id AND x.reverso IS NULL
           AND NOT EXISTS (SELECT FROM public.banco_aplicaciones z WHERE z.reverso=x.id)
         HAVING sum(x.importe)=e.importe AND bool_and(b.id IS NOT NULL)
       )
   ))
 ) AND NOT EXISTS (
   SELECT FROM public.rep_agrupados g WHERE g.organization_id=m.organization_id
     AND g.cuenta=m.cuenta_bancaria_id AND g.movimiento=m.id
 ) ELSE false END
$$;
REVOKE ALL ON FUNCTION public._banco_reintegro_conciliado(public.bbva_movimientos)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.banco_reintegros_conciliados(p_movimientos uuid[])
RETURNS TABLE(movimiento uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE empresa uuid:=public._rep_agrupado_org_lectura();
BEGIN
 IF coalesce(cardinality(p_movimientos),0) NOT BETWEEN 1 AND 500
   OR array_ndims(p_movimientos) IS DISTINCT FROM 1
   OR EXISTS(SELECT FROM unnest(p_movimientos) x(id) WHERE x.id IS NULL)
 THEN RAISE EXCEPTION 'LC_BANCO_RANGO' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT m.id FROM public.bbva_movimientos m
 WHERE m.organization_id=empresa AND m.id=ANY(p_movimientos)
   AND public._banco_reintegro_conciliado(m);
END $$;
REVOKE ALL ON FUNCTION public.banco_reintegros_conciliados(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_reintegros_conciliados(uuid[]) TO authenticated;
--> statement-breakpoint
-- Proyectar el mismo indicador en los lectores existentes. Evaluar el total
-- de la línea antes de paginar su historial, incluso si hay más de cuatro eventos.
DO $lectura$
DECLARE cuerpo text; ancla text;
BEGIN
 cuerpo:=pg_get_functiondef('public.banco_contar_pendientes_pago()'::regprocedure);
 ancla:='AND m.deleted_at IS NULL';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'_banco_reintegro')>0
   THEN RAISE EXCEPTION 'Revisar el contador del auxiliar'; END IF;
 EXECUTE replace(cuerpo,ancla,ancla||' AND NOT public._banco_reintegro_conciliado(m)');

 cuerpo:=pg_get_functiondef('public._rep_agrupado_admite_extracto(public.bbva_movimientos,public.banco_evidencias)'::regprocedure);
 ancla:='SELECT NOT EXISTS (';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'_banco_reintegro')>0
   THEN RAISE EXCEPTION 'Revisar candidatos del extracto'; END IF;
 EXECUTE replace(cuerpo,ancla,'SELECT NOT public._banco_reintegro_conciliado(m) AND NOT EXISTS (');

 cuerpo:=pg_get_functiondef('public._ag09_apunte(public.bbva_movimientos,numeric)'::regprocedure);
 ancla:='FROM clasificacion CROSS JOIN LATERAL';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'reintegroConciliado')>0
   THEN RAISE EXCEPTION 'Revisar el apunte de conciliación'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$|| CASE WHEN public._banco_reintegro_conciliado(m) THEN
   '{"reintegroConciliado":true,"estadoConciliacion":"Conciliado","elegible":false,"motivoElegibilidad":"sin_saldo","disponible":0}'::jsonb
   ELSE '{}'::jsonb END
 $b$||ancla);

 cuerpo:=pg_get_functiondef('public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid)'::regprocedure);
 ancla:='m.id movimiento,m.pago_factura_id';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'reintegroConciliado')>0
   THEN RAISE EXCEPTION 'Revisar el movimiento en el historial bancario'; END IF;
 cuerpo:=replace(cuerpo,ancla,'public._banco_reintegro_conciliado(m) reintegro,'||ancla);
 ancla:='cantidad, coalesce(sum(importe) FILTER(WHERE vigente),0) aplicado,';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'Revisar el total de la línea'; END IF;
 cuerpo:=replace(cuerpo,ancla,ancla||$b$
     bool_and(reintegro) FILTER (WHERE vigente) reintegrada,$b$);
 ancla:=$a$'importeDecimal',e.importe::text)$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'Revisar la línea bancaria'; END IF;
 cuerpo:=replace(cuerpo,ancla,ancla||$b$
   || CASE WHEN a.reintegrada AND NOT a.inconsistente AND a.aplicado=e.importe
     THEN '{"reintegroConciliado":true}'::jsonb ELSE '{}'::jsonb END$b$);
 ancla:='ORDER BY orden) FILTER(WHERE orden BETWEEN h*4+1 AND h*4+4)';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'Revisar la paginación bancaria'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$|| CASE WHEN vigente AND reintegro THEN '{"reintegroConciliado":true}'::jsonb ELSE '{}'::jsonb END
     $b$||ancla);

 cuerpo:=pg_get_functiondef('public._mcp_consulta_0220(uuid,jsonb)'::regprocedure);
 ancla:=$a$d.info->'historialTruncado' AS "historialTruncado",$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'reintegroConciliado')>0
   THEN RAISE EXCEPTION 'Revisar la consulta de movimientos'; END IF;
 EXECUTE replace(cuerpo,ancla,ancla||$b$
      d.info->'reintegroConciliado' AS "reintegroConciliado",$b$);
END $lectura$;
