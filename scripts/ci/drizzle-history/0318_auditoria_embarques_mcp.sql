-- Historial privado. Las notas legales se muestran exclusivamente en el ERP.
CREATE TABLE mcp_privado.seguimiento_embarques (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 embarque_id uuid NOT NULL REFERENCES public.embarques(id) ON DELETE CASCADE,
 revision int NOT NULL CHECK (revision>0),
 estado text NOT NULL CHECK (estado IN ('pendiente','revisado','retenido_legal')),
 motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 5 AND 400),
 actor uuid NOT NULL,
 registrado timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (organization_id,embarque_id,revision)
);
ALTER TABLE mcp_privado.seguimiento_embarques ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mcp_privado.seguimiento_embarques FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.embarque_retenido(p_org uuid,p_embarque uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce((
   SELECT s.estado='retenido_legal' FROM mcp_privado.seguimiento_embarques s
   WHERE s.organization_id=p_org AND s.embarque_id=p_embarque ORDER BY s.revision DESC LIMIT 1
 ),false)
$$;
REVOKE ALL ON FUNCTION mcp_privado.embarque_retenido(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.seguimiento_auditoria_embarque(
 p_embarque uuid,p_estado text DEFAULT NULL,p_motivo text DEFAULT NULL,p_revision uuid DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor_id uuid:=auth.uid();
 org_id uuid:=public.org_scope();
 e public.embarques;
 s mcp_privado.seguimiento_embarques;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR actor_id IS NULL OR org_id IS NULL
    OR public.rls_tenant_scope_ok(org_id) IS NOT TRUE
    OR public.is_org_admin(actor_id,org_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'LC_AUDITORIA_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p_estado IS NULL AND (p_motivo IS NOT NULL OR p_revision IS NOT NULL) THEN
   RAISE EXCEPTION 'LC_AUDITORIA_DATOS' USING ERRCODE='22023';
 END IF;
 IF p_estado IS NULL THEN
   SELECT * INTO e FROM public.embarques WHERE id=p_embarque AND organization_id=org_id AND deleted_at IS NULL;
 ELSE
   -- Serializa con las decisiones sobre la misma fila de embarque.
   SELECT * INTO e FROM public.embarques WHERE id=p_embarque AND organization_id=org_id AND deleted_at IS NULL FOR UPDATE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_AUDITORIA_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM mcp_privado.seguimiento_embarques
 WHERE organization_id=org_id AND embarque_id=e.id ORDER BY revision DESC LIMIT 1;
 IF p_estado IS NOT NULL THEN
   IF p_estado NOT IN ('pendiente','revisado','retenido_legal')
      OR coalesce(length(btrim(p_motivo)),0) NOT BETWEEN 5 AND 400 THEN
     RAISE EXCEPTION 'LC_AUDITORIA_DATOS' USING ERRCODE='22023';
   END IF;
   IF p_revision IS DISTINCT FROM s.id THEN
     RAISE EXCEPTION 'LC_AUDITORIA_VERSION' USING ERRCODE='40001';
   END IF;
   INSERT INTO mcp_privado.seguimiento_embarques(organization_id,embarque_id,revision,estado,motivo,actor)
   VALUES(org_id,e.id,coalesce(s.revision,0)+1,p_estado,btrim(p_motivo),actor_id) RETURNING * INTO s;
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
   VALUES(org_id,actor_id,'seguimiento_auditoria','embarques',e.id,e.expediente,
     jsonb_build_object('estado',s.estado,'revision',s.id));
 END IF;
 RETURN jsonb_build_object('estado',coalesce(s.estado,'pendiente'),'revision',s.id,
   'motivo',s.motivo,'registrado',s.registrado);
END $$;
REVOKE ALL ON FUNCTION public.seguimiento_auditoria_embarque(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.seguimiento_auditoria_embarque(uuid,text,text,uuid) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.proteger_embarque_retenido()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   IF mcp_privado.embarque_retenido(OLD.organization_id,OLD.id) THEN
     RAISE EXCEPTION 'LC_EMBARQUE_RETENIDO: libera el seguimiento legal antes de continuar' USING ERRCODE='23514';
   END IF;
   RETURN OLD;
 END IF;
 IF (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
     OR NEW.estado IS DISTINCT FROM OLD.estado AND NEW.estado IN ('Cerrado','Cancelado'))
    AND mcp_privado.embarque_retenido(OLD.organization_id,OLD.id) THEN
   RAISE EXCEPTION 'LC_EMBARQUE_RETENIDO: libera el seguimiento legal antes de continuar' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mcp_privado.proteger_embarque_retenido() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER a01_proteger_embarque_retenido BEFORE UPDATE OF estado,deleted_at OR DELETE ON public.embarques
 FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_embarque_retenido();
--> statement-breakpoint
CREATE FUNCTION mcp_privado.auditar_embarques(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 id_entrada uuid:=(p->>'embarque')::uuid;
 inicio date:=(p->>'inicio')::date;
 fin date:=(p->>'fin')::date;
 estado_entrada public.estado_embarque:=(p->>'estado')::public.estado_embarque;
 filas jsonb;
 pagina jsonb;
BEGIN
 IF ((a.perfil->>'rol') IN ('admin','admin_org')) IS NOT TRUE OR a.org IS NULL THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p-ARRAY['embarque','inicio','fin','estado','cursor']<>'{}'
    OR (p?'embarque' AND (id_entrada IS NULL OR p?|ARRAY['inicio','fin','estado']))
    OR (p?'inicio')<>(p?'fin') OR (p?'estado' AND estado_entrada IS NULL) THEN
   RAISE EXCEPTION 'MCP_DATOS';
 END IF;
 IF p?'inicio' THEN PERFORM mcp_privado.rango(p); END IF;
 -- El corte versiona orden, estado y seguimiento. El diagnóstico se recalcula por página.
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',e.id,'expediente',e.expediente,'estado',e.estado,
   'fechaAlta',(e.fecha_creacion AT TIME ZONE 'America/Mexico_City')::date,
   'actualizado',e.updated_at,'eta',e.eta,'cerrado',e.cerrado_at,'reabierto',e.reabierto_at,
   'papelera',e.deleted_at IS NOT NULL,'seguimiento',coalesce(s.estado,'pendiente'),
   'revision',s.id,'consolidadoEn',c.destino) ORDER BY e.fecha_creacion,e.id),'[]')
 INTO filas FROM public.embarques e
 LEFT JOIN LATERAL (
   SELECT h.id,h.estado FROM mcp_privado.seguimiento_embarques h
   WHERE h.organization_id=a.org AND h.embarque_id=e.id ORDER BY h.revision DESC LIMIT 1
 ) s ON true
 LEFT JOIN public.embarque_consolidaciones c ON c.organization_id=a.org AND c.origen=e.id
 WHERE e.organization_id=a.org AND (id_entrada IS NULL OR id_entrada=e.id)
   AND (estado_entrada IS NULL OR e.estado=estado_entrada)
   AND (inicio IS NULL OR e.fecha_creacion>=(inicio::timestamp AT TIME ZONE 'America/Mexico_City'))
   AND (fin IS NULL OR e.fecha_creacion<((fin+1)::timestamp AT TIME ZONE 'America/Mexico_City'));
 IF id_entrada IS NOT NULL AND filas='[]'::jsonb THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 pagina:=mcp_privado.pagina(a,'lc_auditar_embarques',p,filas,'{}',15);
 SELECT coalesce(jsonb_agg((f.fila-'actualizado'-'revision')||jsonb_build_object(
   'checklist',coalesce((SELECT jsonb_agg(jsonb_build_object('regla',d->'regla','ok',d->'ok')
      ORDER BY d->>'regla') FROM jsonb_array_elements(cierre.validacion->'checks') d),'[]'),
   'observaciones',coalesce(obs.detalle->'avisos','[]'),
   'sinComprobar',coalesce(obs.detalle->'sinComprobar','[]'),
   'baja',baja.detalle-ARRAY['version','embarque_id','expediente','ejemplos_cxc','ejemplos_cxp'],
   'documentosPendientes',docs.pendientes,'documentosAdjuntos',docs.adjuntos,'garantias',gar.cantidad,
   'accion',CASE
     WHEN f.fila->>'seguimiento'='retenido_legal' THEN 'retener_legal'
     WHEN e.deleted_at IS NOT NULL THEN 'en_papelera'
     WHEN f.fila->>'consolidadoEn' IS NOT NULL THEN 'conservar_historial'
     WHEN cierre.validacion->>'puede_cerrar'='true' THEN
       CASE WHEN obs.detalle->'avisos'='[]' AND obs.detalle->'sinComprobar'='[]'
         THEN 'candidato_cierre' ELSE 'cierre_condicionado' END
     WHEN cierre.validacion IS NOT NULL THEN 'revisar_cierre'
     WHEN e.estado IN ('Borrador','Cotización','Cancelado') AND baja.detalle->>'bloqueado'='false'
       AND docs.adjuntos=0 AND gar.cantidad=0 THEN 'evaluar_baja'
     WHEN e.estado='Cerrado' THEN 'revisar_historico'
     ELSE 'dar_seguimiento' END
 ) ORDER BY f.pos),'[]') INTO filas
 FROM jsonb_array_elements(pagina->'filas') WITH ORDINALITY f(fila,pos)
 JOIN public.embarques e ON e.organization_id=a.org AND e.id=(f.fila->>'id')::uuid
 CROSS JOIN LATERAL (SELECT CASE WHEN e.deleted_at IS NULL AND e.estado IN ('Entregado','EIR','Por liquidar')
    THEN public.validar_cierre_embarque(e.id) END validacion OFFSET 0) cierre
 CROSS JOIN LATERAL (SELECT CASE WHEN e.deleted_at IS NULL
    THEN mcp_privado.observaciones_embarque(a.org,e.id,true) END detalle OFFSET 0) obs
 CROSS JOIN LATERAL (SELECT CASE WHEN e.deleted_at IS NULL
    THEN public._h14_dependencias_baja_embarque(e.id,a.org,false) END detalle OFFSET 0) baja
 CROSS JOIN LATERAL (
   SELECT count(*) FILTER (WHERE d.estado='Pendiente') pendientes,
      count(*) FILTER (WHERE nullif(btrim(d.archivo),'') IS NOT NULL) adjuntos
   FROM public.documentos_embarque d WHERE d.organization_id=a.org AND d.embarque_id=e.id AND d.deleted_at IS NULL
 ) docs
 CROSS JOIN LATERAL (
   SELECT count(*) cantidad FROM public.embarque_garantias_contenedor g
   WHERE g.organization_id=a.org AND g.embarque_id=e.id AND g.deleted_at IS NULL
 ) gar;
 RETURN jsonb_set(pagina,'{filas}',filas);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.auditar_embarques(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.estimar_demora(
 p_org uuid,p_tipo uuid,p_condicion uuid,p_moneda text,p_dias integer
)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 dias int8range;
 tramo_costo jsonb;
 tramo_venta jsonb;
 completo_costo boolean;
 completo_venta boolean;
 estimado record;
BEGIN
 IF p_dias IS NULL OR p_tipo IS NULL OR p_dias NOT BETWEEN 0 AND 3660 THEN RETURN NULL; END IF;
 dias:=int8range(1,p_dias::bigint+1);
 SELECT coalesce(jsonb_agg(jsonb_build_object('desde',t.desde_dia,'hasta',t.hasta_dia,
       'importe',t.monto_por_dia::text,'moneda',t.moneda) ORDER BY t.desde_dia,t.id),'[]'),
   coalesce(range_agg(int8range(t.desde_dia::bigint,t.hasta_dia::bigint+1)) @> dias,false)
      AND count(DISTINCT t.moneda)=1 AND NOT EXISTS(
        SELECT FROM public.costeo_naviera_demoras_tarifa x
        WHERE x.naviera_condicion_id=p_condicion AND x.tipo_contenedor_id=p_tipo
          AND x.organization_id IS DISTINCT FROM p_org)
 INTO tramo_costo,completo_costo
 FROM public.costeo_naviera_demoras_tarifa t
 WHERE t.naviera_condicion_id=p_condicion AND t.tipo_contenedor_id=p_tipo AND t.organization_id=p_org;
 SELECT coalesce(jsonb_agg(jsonb_build_object('desde',t.desde_dia,'hasta',t.hasta_dia,
       'importe',t.monto_por_dia_usd::text,'moneda','USD') ORDER BY t.desde_dia,t.id),'[]'),
   coalesce(range_agg(int8range(t.desde_dia::bigint,t.hasta_dia::bigint+1)) @> dias,false)
 INTO tramo_venta,completo_venta
 FROM public.costeo_demoras_venta_tarifa t
 WHERE t.organization_id=p_org AND t.tipo_contenedor_id=p_tipo
   AND current_date BETWEEN t.vigente_desde AND coalesce(t.vigente_hasta,'infinity'::date);
 -- El cálculo vigente se lee sin regenerar conceptos. Un tramo ausente no vale cero.
 SELECT * INTO estimado FROM public._calcular_demoras_montos_contenedor(
   CASE WHEN completo_costo THEN p_condicion END,p_org,p_tipo,p_dias,p_moneda);
 RETURN jsonb_build_object('costo',CASE WHEN p_dias=0 OR completo_costo THEN estimado.monto_costo::text END,
   'monedaCosto',CASE WHEN p_dias=0 OR completo_costo THEN estimado.moneda_costo END,
   'ventaUsd',CASE WHEN p_dias=0 OR completo_venta THEN estimado.monto_venta::text END,
   'tramosCosto',tramo_costo,'tramosVenta',tramo_venta,'fechaTarifa',current_date);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.estimar_demora(uuid,uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.auditar_demoras(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 e public.embarques;
 fcl boolean;
 descarga date;
 entrega date;
 regla public.costeo_navieras_condiciones;
 filas jsonb;
 resumen jsonb;
BEGIN
 IF ((a.perfil->>'rol') IN ('admin','admin_org')) IS NOT TRUE OR a.org IS NULL THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p-ARRAY['embarque','cursor']<>'{}' OR p->>'embarque' IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO e FROM public.embarques x
 WHERE x.id=(p->>'embarque')::uuid AND x.organization_id=a.org AND x.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 fcl:=mcp_privado.es_fcl(e);
 SELECT (min(v.fecha) FILTER(WHERE v.tipo='Descarga') AT TIME ZONE 'America/Mexico_City')::date,
        (max(v.fecha) FILTER(WHERE v.tipo='Entrega') AT TIME ZONE 'America/Mexico_City')::date
 INTO descarga,entrega FROM public.eventos_embarque v
 WHERE v.organization_id=a.org AND v.embarque_id=e.id AND v.deleted_at IS NULL;
 SELECT c.* INTO regla FROM public.costeo_navieras_condiciones c JOIN public.navieras n ON n.id=c.naviera_id
 WHERE c.organization_id=a.org AND (n.id=e.naviera_id OR lower(n.name)=lower(e.naviera))
 ORDER BY (n.id IS NOT DISTINCT FROM e.naviera_id) DESC,c.id LIMIT 1;
 WITH contenedores AS (
   SELECT c.*,tipo.id tipo_id,coalesce(c.dias_libres_override,regla.dias_libres_demoras_default) libres,
      CASE WHEN fcl IS TRUE AND c.fecha_devolucion>=c.fecha_descarga
        THEN c.fecha_devolucion-c.fecha_descarga END permanencia
   FROM public.embarque_contenedores c
   LEFT JOIN LATERAL (
     SELECT CASE WHEN count(*)=1 THEN (array_agg(t.id))[1] END id FROM public.tipos_contenedor t
     WHERE lower(t.code)=lower(c.tipo_contenedor) OR lower(t.name)=lower(c.tipo_contenedor)
   ) tipo ON true
   WHERE c.organization_id=a.org AND c.embarque_id=e.id AND c.deleted_at IS NULL
 ), filas_detalle AS (
   SELECT 0 orden,c.id,jsonb_build_object('tipo','contenedor','id',c.id,'numero',c.numero_contenedor,
     'descarga',c.fecha_descarga,'devolucion',c.fecha_devolucion,'diasLibres',c.libres,
     'fuenteDiasLibres',CASE WHEN c.dias_libres_override IS NOT NULL THEN 'contenedor'
                            WHEN regla.id IS NOT NULL THEN 'tarifa_actual' END,
     'diasPermanencia',c.permanencia,
     'diasExcedidos',CASE WHEN c.permanencia IS NOT NULL AND c.libres>=0 THEN greatest(0,c.permanencia-c.libres) END,
     'estimacion',mcp_privado.estimar_demora(a.org,c.tipo_id,regla.id,regla.moneda_demoras,
       CASE WHEN c.permanencia IS NOT NULL AND c.libres>=0 THEN greatest(0,c.permanencia-c.libres) END)
   ) f FROM contenedores c
   UNION ALL
   SELECT 1,c.id,jsonb_build_object('tipo','costo','id',c.id,'contenedor',c.contenedor_id,'origen',c.origen,
      'importe',c.monto::text,'moneda',c.moneda,'estado',c.estado_liquidacion,
      'autorizacion',c.autorizacion_estado,'autorizadaEn',c.autorizada_at,'autorizadaPor',c.autorizada_por,
      'retirado',c.deleted_at IS NOT NULL,'superado',c.demora_calculo_superado,
      'facturas',ARRAY(SELECT DISTINCT f.id FROM public.proveedor_facturas_conceptos v
       JOIN public.proveedor_facturas f ON f.id=v.proveedor_factura_id AND f.organization_id=a.org
       WHERE v.organization_id=a.org AND v.concepto_costo_id=c.id AND f.deleted_at IS NULL ORDER BY f.id)
   ) FROM public.conceptos_costo c
   WHERE c.organization_id=a.org AND c.embarque_id=e.id AND public._es_concepto_demora(c.concepto,c.origen)
   UNION ALL
   SELECT 2,c.id,jsonb_build_object('tipo','venta','id',c.id,'contenedor',c.contenedor_id,'origen',c.origen,
      'importe',c.total::text,'moneda',c.moneda,'estado',c.estado_facturacion,
      'autorizacion',c.autorizacion_estado,'autorizadaEn',c.autorizada_at,'autorizadaPor',c.autorizada_por,
      'retirado',c.deleted_at IS NOT NULL,'superado',c.demora_calculo_superado,'proforma',pf.id,
      'facturas',ARRAY(SELECT DISTINCT f.id FROM public.facturas f
       WHERE f.organization_id=a.org AND f.deleted_at IS NULL
         AND pf.id IS NOT NULL AND (f.proforma_id=pf.id OR f.id IN (pf.factura_id,pf.factura_secundaria_id)) ORDER BY f.id)
   ) FROM public.conceptos_venta c LEFT JOIN public.proformas pf ON pf.id=c.proforma_id AND pf.organization_id=a.org
   WHERE c.organization_id=a.org AND c.embarque_id=e.id AND public._es_concepto_demora(c.descripcion,c.origen)
 )
 SELECT coalesce(jsonb_agg(f ORDER BY orden,id),'[]') INTO filas FROM filas_detalle;
 resumen:=jsonb_build_object('id',e.id,'expediente',e.expediente,'fechasFclAplican',fcl,
   'eventoDescarga',descarga,'eventoEntrega',entrega,'retenidoLegal',mcp_privado.embarque_retenido(a.org,e.id),
   'evidenciaFechas',CASE WHEN EXISTS(SELECT FROM public.documentos_embarque d WHERE d.organization_id=a.org
     AND d.embarque_id=e.id AND d.deleted_at IS NULL AND d.archivo IS NOT NULL
     AND d.nombre ~* '(^|[^a-z])(eir|devolución|devolucion|descarga)([^a-z]|$)')
    THEN 'adjuntos_por_revisar' ELSE 'sin_soporte_identificado' END);
 RETURN mcp_privado.pagina(a,'lc_auditar_demoras',p,filas,resumen,20);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.auditar_demoras(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
