-- La reserva fiscal no es un pago. Sólo el timbre verificado cierra la
-- cobranza. La conciliación de la línea del extracto sigue siendo independiente.
CREATE FUNCTION public._rep_agrupado_estado(org_ uuid, cuenta_ uuid, movimiento_ uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT jsonb_build_object('estado',CASE WHEN r.rep IS NOT NULL THEN 'aplicado'
   WHEN r.proveedor IS NOT NULL THEN 'emitido' ELSE 'reservado' END,'folio',r.folio)
 FROM public.rep_agrupados r
 WHERE r.organization_id=org_ AND r.cuenta=cuenta_ AND r.movimiento=movimiento_
$$;
REVOKE ALL ON FUNCTION public._rep_agrupado_estado(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Las tablas fiscales no se exponen al navegador. Replicar la lectura de
-- bbva_movimientos, incluido el alcance activo obligatorio para super_admin.
CREATE FUNCTION public._rep_agrupado_org_lectura()
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE usuario uuid:=auth.uid(); empresa uuid:=public.org_scope();
BEGIN
 IF usuario IS NULL OR empresa IS NULL OR public.rls_tenant_scope_ok(empresa) IS NOT TRUE
   OR NOT (public.has_role(usuario,'admin') OR public.has_role(usuario,'tesorero')
       OR public.has_role(usuario,'contador') OR public.has_role(usuario,'auxiliar_contable'))
 THEN RAISE EXCEPTION 'LC_BANCO_PERMISO' USING ERRCODE='42501'; END IF;
 RETURN empresa;
END $$;
REVOKE ALL ON FUNCTION public._rep_agrupado_org_lectura() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sin fila = libre de reserva. Folio NULL = consultar el intento en curso.
-- La restricción de rep_agrupados garantiza la terna rep/folio/verificado.
CREATE FUNCTION public.banco_reps_agrupados(p_movimientos uuid[])
RETURNS TABLE(movimiento uuid, folio text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE empresa uuid:=public._rep_agrupado_org_lectura();
BEGIN
 IF coalesce(cardinality(p_movimientos),0) NOT BETWEEN 1 AND 500
   OR array_ndims(p_movimientos) IS DISTINCT FROM 1
   OR EXISTS(SELECT FROM unnest(p_movimientos) x(id) WHERE x.id IS NULL)
 THEN RAISE EXCEPTION 'LC_BANCO_RANGO' USING ERRCODE='22023'; END IF;
 RETURN QUERY
 SELECT m.id,r.folio
 FROM public.bbva_movimientos m
 JOIN public.rep_agrupados r ON r.movimiento=m.id AND r.organization_id=m.organization_id
   AND r.cuenta=m.cuenta_bancaria_id
 WHERE m.organization_id=empresa AND m.id=ANY(p_movimientos) AND m.deleted_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.banco_reps_agrupados(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_reps_agrupados(uuid[]) TO authenticated;
--> statement-breakpoint
-- Misma población que el auxiliar, sin descargar el histórico para el aviso.
CREATE FUNCTION public.banco_contar_pendientes_pago()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT count(*)
 FROM public.bbva_movimientos m
 WHERE m.organization_id=(SELECT public._rep_agrupado_org_lectura())
   AND m.estado_conciliacion='Pendiente' AND m.deleted_at IS NULL
   AND NOT EXISTS (SELECT FROM public.rep_agrupados r
     WHERE r.organization_id=m.organization_id AND r.cuenta=m.cuenta_bancaria_id
       AND r.movimiento=m.id AND r.rep IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.banco_contar_pendientes_pago() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_contar_pendientes_pago() TO authenticated;
--> statement-breakpoint
-- Los candidatos son para cruzar el extracto. Un REP aplicado sólo admite
-- el vínculo íntegro del mismo abono. Las reservas no admiten otro uso.
CREATE FUNCTION public._rep_agrupado_admite_extracto(m public.bbva_movimientos,e public.banco_evidencias)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT NOT EXISTS (
   SELECT FROM public.rep_agrupados r WHERE r.organization_id=m.organization_id
     AND r.cuenta=m.cuenta_bancaria_id AND r.movimiento=m.id
     AND (r.rep IS NULL OR r.organization_id<>e.organization_id OR r.cuenta<>e.cuenta_id
       OR r.fecha<>e.fecha OR r.importe<>e.importe OR e.moneda<>'MXN'
       OR EXISTS(SELECT FROM public.banco_aplicaciones a
         WHERE (a.movimiento_id=m.id OR a.evidencia_id=e.id) AND a.reverso IS NULL
           AND NOT EXISTS(SELECT FROM public.banco_aplicaciones z WHERE z.reverso=a.id)))
 )
$$;
REVOKE ALL ON FUNCTION public._rep_agrupado_admite_extracto(public.bbva_movimientos,public.banco_evidencias)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Proyectar sólo en lectores existentes. Exigir cada ancla una vez y mantener
-- intactos el alcance, la paginación y los documentos de los pagos internos.
DO $lectura$
DECLARE cuerpo text; ancla text;
BEGIN
 -- Este apunte se comparte entre banco_operar, las posibilidades MCP y la
 -- validación de partidas. El contador de cobros internos no incluye los REP externos.
 cuerpo:=pg_get_functiondef('public._ag09_apunte(public.bbva_movimientos,numeric)'::regprocedure);
 ancla:='FROM clasificacion';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'repAgrupado')>0
   THEN RAISE EXCEPTION 'Revisar el apunte de conciliación en _ag09_apunte'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$|| CASE WHEN g.rep IS NULL THEN '{}'::jsonb ELSE
     jsonb_build_object('tipoRegistro','rep_agrupado','repAgrupado',g.rep) ||
       CASE WHEN g.rep->>'estado'='aplicado' THEN '{"estadoConciliacion":"Conciliado"}'::jsonb
         ELSE '{"elegible":false,"motivoElegibilidad":"revisar_cobro"}'::jsonb END END
 FROM clasificacion CROSS JOIN LATERAL (
   SELECT public._rep_agrupado_estado(m.organization_id,m.cuenta_bancaria_id,m.id) rep OFFSET 0
 ) g$b$);

 -- Un apunte agrupado no es una remesa fraccionable.
 cuerpo:=pg_get_functiondef('public._ag09_partidas_0258(uuid,uuid,jsonb)'::regprocedure);
 ancla:='t.dato||resumen.info||jsonb_build_object(';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'repAgrupado')>0
   THEN RAISE EXCEPTION 'Revisar la selección en _ag09_partidas_0258'; END IF;
 EXECUTE replace(cuerpo,ancla,$b$t.dato||resumen.info||CASE WHEN resumen.info?'repAgrupado'
    AND resumen.info->>'elegible'='true' AND ((t.dato->>'importe')::numeric IS DISTINCT FROM (t.m).abono
      OR NOT EXISTS(SELECT FROM public.banco_evidencias b WHERE b.id=(t.dato->>'linea')::uuid
        AND b.organization_id=empresa AND b.cuenta_id=cuenta AND public._rep_agrupado_admite_extracto(t.m,b)))
    THEN '{"elegible":false,"motivoElegibilidad":"revisar_cobro"}'::jsonb ELSE '{}'::jsonb END||jsonb_build_object($b$);

 cuerpo:=pg_get_functiondef('public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid)'::regprocedure);
 ancla:='CASE WHEN documentos_truncados THEN pagina_docs+1 END)';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'repAgrupado')>0
   THEN RAISE EXCEPTION 'Revisar las aplicaciones en _mcp_linea_pagina'; END IF;
 cuerpo:=replace(cuerpo,ancla,ancla||$b$ || CASE WHEN vigente THEN
       jsonb_build_object('repAgrupado',public._rep_agrupado_estado(e.organization_id,e.cuenta_id,movimiento))
       ELSE '{}'::jsonb END$b$);
 ancla:='AND lower(trim(b.referencia))=lower(trim(e.referencia)) ORDER BY b.id LIMIT 3';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'Revisar los candidatos en _mcp_linea_pagina'; END IF;
 EXECUTE replace(cuerpo,ancla,'AND public._rep_agrupado_admite_extracto(b,e) '||ancla);

 cuerpo:=pg_get_functiondef('public._mcp_consulta_0220(uuid,jsonb)'::regprocedure);
 ancla:=$a$d.info->'historialTruncado' AS "historialTruncado",$a$;
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'repAgrupado')>0
   THEN RAISE EXCEPTION 'Revisar la consulta de movimientos en _mcp_consulta_0220'; END IF;
 cuerpo:=replace(cuerpo,ancla,ancla||$b$
      CASE WHEN d.info->>'estado'='completo' AND d.info->>'cantidadAplicaciones'='1'
        THEN (SELECT a->'repAgrupado' FROM jsonb_array_elements(d.info->'historial') a
          WHERE a->>'estado'='vigente') END AS "repAgrupado",$b$);
 ancla:='SELECT m.id,p.estado_rep AS rep FROM public.bbva_movimientos m';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'Revisar la coincidencia en _mcp_consulta_0220'; END IF;
 cuerpo:=replace(cuerpo,ancla,$b$SELECT m.id,p.estado_rep AS rep,
          public._rep_agrupado_estado(p_org,cuenta,m.id) AS "repAgrupado" FROM public.bbva_movimientos m$b$);
 ancla:='AND lower(trim(m.referencia))=lower(trim(e.referencia)) ORDER BY m.id LIMIT 5';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 THEN RAISE EXCEPTION 'Revisar los candidatos en _mcp_consulta_0220'; END IF;
 EXECUTE replace(cuerpo,ancla,'AND public._rep_agrupado_admite_extracto(m,e) '||ancla);

 cuerpo:=pg_get_functiondef('mcp_privado.deposito(uuid,uuid,jsonb)'::regprocedure);
 ancla:='ORDER BY m.id LIMIT 13';
 IF cardinality(string_to_array(cuerpo,ancla))<>2 OR strpos(cuerpo,'_rep_agrupado_admite_extracto')>0
   THEN RAISE EXCEPTION 'Revisar los candidatos en mcp_privado.deposito'; END IF;
 EXECUTE replace(cuerpo,ancla,'AND public._rep_agrupado_admite_extracto(m,e) '||ancla);
END $lectura$;
