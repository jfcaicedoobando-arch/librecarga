-- Los operadores sólo pueden consultar los expedientes que el tablero les asigna.
-- El acceso gerencial permite ver el equipo y acotar por miembro activo, sin exponer correos.
CREATE FUNCTION mcp_privado.alertas(a public.mcp_accesos,p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 hoy date:=mcp_privado.hoy(); actor uuid:=(p->>'responsable')::uuid; uno uuid:=(p->>'embarque')::uuid;
 dias int:=(p->>'horizonteDias')::int; filas jsonb; resumen jsonb;
BEGIN
 IF p-ARRAY['estado','responsable','embarque','horizonteDias','soloAlertas','cursor']<>'{}'
    OR dias NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF a.perfil->>'rol' NOT IN ('admin','admin_org','gerente_visor','gerente_operaciones') THEN
   IF actor IS NOT NULL AND actor<>a.persona THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   actor:=a.persona;
 END IF;
 WITH equipo AS MATERIALIZED (
   SELECT m.user_id,u.email FROM public.organization_members m JOIN auth.users u ON u.id=m.user_id
   WHERE m.organization_id=a.org AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
     AND u.email IS NOT NULL AND u.email<>''
 ), activos AS MATERIALIZED (
   SELECT e.id,e.expediente,e.estado,e.eta,m.user_id responsable FROM public.embarques e
   LEFT JOIN equipo m ON m.email=e.operador
   WHERE e.organization_id=a.org AND e.deleted_at IS NULL AND e.cerrado_at IS NULL
     AND e.estado IN ('Confirmado','En Tránsito','En Proceso','Arribo','En Aduana','Entregado','EIR','Por liquidar')
     AND (actor IS NULL OR actor=m.user_id) AND (uno IS NULL OR e.id=uno)
     AND (NOT p?'estado' OR p->>'estado'=e.estado::text)
     AND (dias IS NULL OR e.eta BETWEEN hoy AND hoy+dias)
 ), eventos AS (
   SELECT v.embarque_id,max(v.fecha) ultimo FROM public.eventos_embarque v JOIN activos e ON v.embarque_id=e.id
   WHERE v.organization_id=a.org AND v.deleted_at IS NULL GROUP BY v.embarque_id
 ), pendientes AS (
   SELECT d.embarque_id,count(*) cantidad, jsonb_agg(d.id ORDER BY d.id) ids
   FROM public.documentos_embarque d JOIN activos e ON e.id=d.embarque_id
   WHERE d.organization_id=a.org AND d.deleted_at IS NULL AND d.estado='Pendiente' GROUP BY d.embarque_id
 ), demoras AS (
   SELECT embarque_id,count(*) cantidad FROM (
     SELECT x.embarque_id FROM public.conceptos_costo x JOIN activos e ON x.embarque_id=e.id
     WHERE x.organization_id=a.org AND x.deleted_at IS NULL AND x.autorizacion_estado='pendiente'
     UNION ALL
     SELECT x.embarque_id FROM public.conceptos_venta x JOIN activos e ON x.embarque_id=e.id
     WHERE x.organization_id=a.org AND x.deleted_at IS NULL AND x.autorizacion_estado='pendiente'
   ) q GROUP BY embarque_id
 ), expediente AS MATERIALIZED (
   SELECT e.*,hoy-(v.ultimo AT TIME ZONE 'America/Mexico_City')::date antiguedad,
     e.estado='En Tránsito' AND e.eta BETWEEN hoy AND hoy+2
       AND (v.ultimo IS NULL OR v.ultimo<((e.eta-2)::timestamp AT TIME ZONE 'America/Mexico_City')) prearribo,
     coalesce(d.cantidad,0) faltan,coalesce(d.ids,'[]') documentos,coalesce(m.cantidad,0) autorizaciones,
     CASE WHEN e.estado IN ('Entregado','EIR','Por liquidar') THEN ARRAY(
       SELECT x->>'regla' FROM jsonb_array_elements(public.validar_cierre_embarque(e.id)->'checks') x
       WHERE x->>'ok' IS DISTINCT FROM 'true' ORDER BY 1) END bloqueos
   FROM activos e LEFT JOIN eventos v ON e.id=v.embarque_id
   LEFT JOIN pendientes d ON e.id=d.embarque_id LEFT JOIN demoras m ON e.id=m.embarque_id
 ), clasificacion AS (
   SELECT *,array_remove(ARRAY[
     CASE WHEN prearribo THEN 'prearribo' END,
     CASE WHEN estado='En Tránsito' AND (antiguedad IS NULL OR antiguedad>=7) THEN 'sin_seguimiento' END,
     CASE WHEN faltan>0 THEN 'documentos' END,CASE WHEN autorizaciones>0 THEN 'demoras' END,
     CASE WHEN cardinality(bloqueos)>0 THEN 'cierre' END],NULL) motivos
   FROM expediente
 )
 SELECT jsonb_agg(jsonb_build_object('id',id,'expediente',expediente,'estado',estado,'responsable',responsable,
     'eta',eta,'diasSinSeguimiento',antiguedad,'motivos',motivos,'faltantes',faltan,
     'documentos',CASE WHEN uno IS NOT NULL THEN documentos ELSE '[]' END,
     'demorasPendientes',autorizaciones,'bloqueos',bloqueos)
     ORDER BY prearribo DESC NULLS LAST,eta ASC NULLS LAST,cardinality(motivos) DESC,antiguedad DESC NULLS FIRST,id),
   jsonb_build_object('expedientes',count(*),'alertas',coalesce(sum(cardinality(motivos)),0),
     'activos',(SELECT count(*) FROM activos))
 INTO filas,resumen FROM clasificacion
 WHERE uno IS NOT NULL OR cardinality(motivos)>0 OR p->>'soloAlertas'='false';
 IF uno IS NOT NULL AND filas IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.pagina(a,'lc_alertas_embarques',p,filas,resumen);
END $$;

CREATE OR REPLACE FUNCTION mcp_privado.catalogo() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY['lc_cuentas','lc_excepciones_mes',
   'lc_pendientes_facturacion',
   'lc_mis_solicitudes',
   'lc_cartera',
   'lc_simular_remesa',
   'lc_cotejo_contable',
   'lc_alertas_embarques']::text[]
$$;

CREATE OR REPLACE FUNCTION mcp_privado.dominio(a public.mcp_accesos,n text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF n='lc_cuentas' AND p='{}'::jsonb THEN RETURN public._mcp_consulta(a.org,p); END IF;
 IF n='lc_excepciones_mes' THEN RETURN mcp_privado.excepciones(a,p); END IF;
 IF n='lc_pendientes_facturacion' THEN RETURN mcp_privado.facturacion(a,p); END IF;
 IF n='lc_mis_solicitudes' THEN RETURN mcp_privado.solicitudes(a,p); END IF;
 IF n='lc_cartera' THEN RETURN mcp_privado.cartera(a,p); END IF;
 IF n='lc_simular_remesa' THEN RETURN mcp_privado.remesa(a,p); END IF;
 IF n='lc_cotejo_contable' THEN RETURN mcp_privado.cotejo(a,p); END IF;
 IF n='lc_alertas_embarques' THEN RETURN mcp_privado.alertas(a,p); END IF;
 RAISE EXCEPTION 'MCP_DATOS';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp_privado FROM PUBLIC, anon, authenticated, service_role;
