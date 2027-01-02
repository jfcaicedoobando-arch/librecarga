-- Consultas autorizables por conexión. Las conexiones existentes conservan su selección.
CREATE OR REPLACE FUNCTION mcp_privado.catalogo()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT ARRAY['lc_cuentas','lc_excepciones_mes',
   'lc_pendientes_facturacion',
   'lc_mis_solicitudes',
   'lc_cartera',
   'lc_simular_remesa',
   'lc_cotejo_contable',
   'lc_alertas_embarques',
   'lc_margen_embarque',
   'lc_seguimiento_comercial',
   'lc_auditar_embarques','lc_auditar_demoras','lc_buscar_duplicados_embarques',
   'lc_revisar_documentos_embarque','lc_previsualizar_fusion','lc_conciliar_embarque',
   'lc_auditar_fiscal_embarque']::text[]
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcp_privado.puede(a mcp_accesos, nombre text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT nombre=ANY(mcp_privado.catalogo()) AND CASE
   WHEN nombre='lc_cuentas' THEN a.perfil->'modular'='true' AND a.perfil->>'rol' IN ('admin','admin_org','contador','tesorero')
   WHEN nombre IN ('lc_excepciones_mes','lc_mis_solicitudes','lc_cartera','lc_simular_remesa') THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador','tesorero')
   WHEN nombre IN ('lc_cotejo_contable','lc_pendientes_facturacion') THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador')
   WHEN nombre='lc_alertas_embarques' THEN
     a.perfil->>'rol' IN ('admin','admin_org','operador','coordinador_logistico','customer_service','gerente_visor','gerente_operaciones')
   WHEN nombre='lc_margen_embarque' THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador','gerente_visor','gerente_operaciones','gerente_comercial')
   WHEN nombre IN (
     'lc_auditar_embarques','lc_auditar_demoras','lc_buscar_duplicados_embarques',
     'lc_revisar_documentos_embarque','lc_previsualizar_fusion') THEN
     a.perfil->>'rol' IN ('admin','admin_org')
   WHEN nombre='lc_conciliar_embarque' THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador','tesorero')
   WHEN nombre='lc_auditar_fiscal_embarque' THEN
     a.perfil->>'rol' IN ('admin','admin_org','contador')
   WHEN nombre='lc_seguimiento_comercial' THEN
     a.perfil->>'rol' IN ('admin','admin_org','vendedor','ejecutivo_pricing','gerente_comercial')
   ELSE false END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcp_privado.dominio(a mcp_accesos, n text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 IF n='lc_cuentas' AND p='{}'::jsonb THEN RETURN public._mcp_consulta(a.org,p); END IF;
 IF n='lc_excepciones_mes' THEN RETURN mcp_privado.excepciones(a,p); END IF;
 IF n='lc_pendientes_facturacion' THEN RETURN mcp_privado.facturacion(a,p); END IF;
 IF n='lc_mis_solicitudes' THEN RETURN mcp_privado.solicitudes(a,p); END IF;
 IF n='lc_cartera' THEN RETURN mcp_privado.cartera(a,p); END IF;
 IF n='lc_simular_remesa' THEN RETURN mcp_privado.remesa(a,p); END IF;
 IF n='lc_cotejo_contable' THEN RETURN mcp_privado.cotejo(a,p); END IF;
 IF n='lc_alertas_embarques' THEN RETURN mcp_privado.alertas(a,p); END IF;
 IF n='lc_margen_embarque' THEN RETURN mcp_privado.margen(a,p); END IF;
 IF n='lc_auditar_embarques' THEN RETURN mcp_privado.auditar_embarques(a,p); END IF;
 IF n='lc_auditar_demoras' THEN RETURN mcp_privado.auditar_demoras(a,p); END IF;
 IF n IN ('lc_buscar_duplicados_embarques','lc_revisar_documentos_embarque') THEN
   RETURN mcp_privado.comparar_documentos_embarques(a,p);
 END IF;
 IF n='lc_previsualizar_fusion' THEN RETURN mcp_privado.previsualizar_fusion(a,p); END IF;
 IF n='lc_conciliar_embarque' THEN RETURN mcp_privado.conciliar_embarque(a,p); END IF;
 IF n='lc_auditar_fiscal_embarque' THEN RETURN mcp_privado.auditar_fiscal_embarque(a,p); END IF;
 IF n='lc_seguimiento_comercial' THEN RETURN mcp_privado.comercial(a,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $function$;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.proteger_fusion_retenida()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- El registro de una retención toma los mismos bloqueos. La revisión y el
  -- registro de la relación se serializan incluso si la fusión conserva Cerrado.
  PERFORM 1 FROM public.embarques e
  WHERE e.organization_id=NEW.organization_id AND e.id IN (NEW.origen,NEW.destino)
  ORDER BY e.id FOR UPDATE;
  IF mcp_privado.embarque_retenido(NEW.organization_id,NEW.origen)
    OR mcp_privado.embarque_retenido(NEW.organization_id,NEW.destino) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_RETENIDO: libera el seguimiento legal antes de fusionar' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION mcp_privado.proteger_fusion_retenida() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER proteger_fusion_retenida BEFORE INSERT OR UPDATE OF origen,destino,organization_id
 ON public.embarque_consolidaciones FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_fusion_retenida();
