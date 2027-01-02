-- Compara únicamente objetos cuyo path pertenece al registro activo.
CREATE FUNCTION mcp_privado.documentos_transporte(p_org uuid,p_embarque uuid)
RETURNS TABLE(id uuid, clase text, huella text, etiqueta text, tamano text)
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT d.id,
   CASE WHEN d.nombre IN ('Bill of Lading (BL House)','BL House') THEN 'House' ELSE 'Master' END,
   substring(split_part(d.archivo,'/',4) FROM '^([0-9a-f]{12})-[^/]+[.]pdf$'),
   lower(btrim(s.metadata->>'eTag','"')),s.metadata->>'size'
 FROM public.documentos_embarque d
 JOIN storage.objects s ON s.bucket_id='documentos' AND s.name=d.archivo
 WHERE d.organization_id=p_org AND d.embarque_id=p_embarque AND d.deleted_at IS NULL
   AND d.estado='Recibido'
   AND position('embarques/'||d.embarque_id||'/'||d.id||'/' IN d.archivo)=1
   AND d.nombre IN ('Bill of Lading (BL House)','BL House','Bill of Lading (BL Master)','BL Master')
$$;
REVOKE ALL ON FUNCTION mcp_privado.documentos_transporte(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.documentos_transporte_pares(p_org uuid,p_origen uuid,p_destino uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('clase',o.clase,'origen',o.id,'destino',d.id,
                                            'huella',o.huella,'tamano',o.tamano) ORDER BY o.clase,o.id,d.id),'[]')
 FROM mcp_privado.documentos_transporte(p_org,p_origen) o
 JOIN mcp_privado.documentos_transporte(p_org,p_destino) d ON d.clase=o.clase
  AND (d.huella,d.etiqueta,d.tamano)=(o.huella,o.etiqueta,o.tamano)
 WHERE o.huella ~ '^[0-9a-f]{12}$' AND o.etiqueta ~ '^[0-9a-f]{32}$' AND o.tamano ~ '^[1-9][0-9]*$'
$$;
REVOKE ALL ON FUNCTION mcp_privado.documentos_transporte_pares(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.identificador_transporte(p_valor text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN upper(btrim(p_valor)) ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$'
                   AND strpos(p_valor,'//')=0
             THEN upper(btrim(p_valor)) END
$$;
REVOKE ALL ON FUNCTION mcp_privado.identificador_transporte(text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.pdfs_embarque(p_org uuid,p_embarque uuid)
RETURNS TABLE(id uuid,tipo text,tamano text,ruta text) LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT d.id, CASE
   WHEN d.nombre IN ('Bill of Lading (BL House)','BL House') THEN 'bl_house'
   WHEN d.nombre IN ('Bill of Lading (BL Master)','BL Master') THEN 'bl_master'
   WHEN lower(d.nombre) ~ '(^|[^a-z])eir([^a-z]|$)' THEN 'eir'
   WHEN lower(d.nombre) LIKE '%arribo%' THEN 'arribo'
   WHEN lower(d.nombre) LIKE '%entrega%' THEN 'entrega'
   WHEN lower(d.nombre) LIKE '%factura%' THEN 'factura'
   WHEN lower(d.nombre) LIKE '%comprobante%' THEN 'comprobante'
   ELSE 'otro' END,
   s.metadata->>'size', d.archivo
 FROM public.documentos_embarque d
 JOIN storage.objects s ON s.bucket_id='documentos' AND s.name=d.archivo
 WHERE d.embarque_id=p_embarque AND d.organization_id=p_org AND d.deleted_at IS NULL
   AND d.estado='Recibido'
   AND d.archivo ~ ('^embarques/'||p_embarque||'/'||d.id||'/[0-9a-f]{12}-[^/\\]+[.]pdf$')
   AND coalesce(lower(s.metadata->>'mimetype'),'application/pdf')='application/pdf'
   AND CASE WHEN (s.metadata->>'size') ~ '^[1-9][0-9]{0,6}$' THEN
     (s.metadata->>'size')::integer<=8388608 ELSE false END
$$;
REVOKE ALL ON FUNCTION mcp_privado.pdfs_embarque(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.comparar_documentos_embarques(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  objetivo uuid := (p->>'embarque')::uuid;
  comparar uuid := (p->>'comparar')::uuid;
  documento uuid := (p->>'documento')::uuid;
  origen public.embarques;
  v_house text;
  v_master text;
  v_caja text;
  resultado jsonb;
  archivo_interno jsonb;
  total bigint;
BEGIN
  IF p-ARRAY['embarque','comparar','documento']<>'{}' OR objetivo IS NULL OR objetivo=comparar THEN
    RAISE EXCEPTION 'MCP_DATOS';
  END IF;
  SELECT * INTO origen FROM public.embarques e
  WHERE e.id=objetivo AND e.organization_id=a.org AND e.deleted_at IS NULL;
  IF NOT FOUND OR (comparar IS NOT NULL AND NOT EXISTS (
     SELECT FROM public.embarques e WHERE e.id=comparar AND e.organization_id=a.org AND e.deleted_at IS NULL
  )) THEN
    RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
  END IF;
  v_master := mcp_privado.identificador_transporte(origen.bl_master);
  v_house := mcp_privado.identificador_transporte(origen.bl_house);
  v_caja := mcp_privado.identificador_transporte(origen.contenedor);

  IF documento IS NOT NULL THEN
    -- Esta referencia vive solo entre Postgres y Edge. La ruta y el contenido
    -- libre se descartan de la respuesta MCP.
    SELECT jsonb_build_object('id',d.id,'path',d.ruta,'tamano',d.tamano)
    INTO archivo_interno
    FROM mcp_privado.pdfs_embarque(a.org,objetivo) d
    WHERE d.id=documento;
    IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
  END IF;

  WITH cajas AS MATERIALIZED (
    SELECT mcp_privado.identificador_transporte(c.numero_contenedor) numero
    FROM public.embarque_contenedores c
    WHERE c.organization_id=a.org AND c.embarque_id=objetivo AND c.deleted_at IS NULL
    UNION SELECT v_caja
  ), candidatos_contenedor AS (
    SELECT DISTINCT c.embarque_id FROM public.embarque_contenedores c
    JOIN cajas o ON o.numero=mcp_privado.identificador_transporte(c.numero_contenedor)
    WHERE c.organization_id=a.org AND c.deleted_at IS NULL AND c.embarque_id<>objetivo
  ), candidatos_archivos AS (
    SELECT DISTINCT d.embarque_id
    FROM mcp_privado.documentos_transporte(a.org,objetivo) o
    JOIN public.documentos_embarque d ON d.organization_id=a.org AND d.deleted_at IS NULL
      AND d.embarque_id<>objetivo AND lower(split_part(d.archivo,'/',4)) LIKE o.huella||'-%'
    WHERE o.huella IS NOT NULL
  ), candidatos AS MATERIALIZED (
    SELECT e.id,e.expediente,e.estado::text estado,e.fecha_creacion fecha,
      mcp_privado.identificador_transporte(e.bl_master) master,
      mcp_privado.identificador_transporte(e.bl_house) house,
      mcp_privado.identificador_transporte(e.contenedor) contenedor,
      origen.cliente_id IS NOT NULL AND e.cliente_id=origen.cliente_id AS cliente,
      coalesce(mcp_privado.identificador_transporte(e.bl_master)=v_master,false) AS mismo_master,
      coalesce(mcp_privado.identificador_transporte(e.bl_house)=v_house,false) AS mismo_house,
      (EXISTS(SELECT FROM cajas c WHERE c.numero=mcp_privado.identificador_transporte(e.contenedor))
        OR EXISTS(SELECT FROM candidatos_contenedor c WHERE c.embarque_id=e.id)) AS misma_caja,
      mcp_privado.documentos_transporte_pares(a.org,objetivo,e.id) archivos
    FROM public.embarques e
    WHERE e.organization_id=a.org AND e.deleted_at IS NULL AND e.id<>objetivo AND (
      (comparar IS NOT NULL AND e.id=comparar)
      OR (comparar IS NULL AND (
        mcp_privado.identificador_transporte(e.bl_master)=v_master
        OR mcp_privado.identificador_transporte(e.bl_house)=v_house
        OR EXISTS(SELECT FROM cajas c WHERE c.numero=mcp_privado.identificador_transporte(e.contenedor))
        OR EXISTS(SELECT FROM candidatos_contenedor c WHERE c.embarque_id=e.id)
        OR EXISTS(SELECT FROM candidatos_archivos d WHERE d.embarque_id=e.id)
      ))
    )
  ), pruebas AS (
    SELECT c.*, jsonb_array_length(archivos) coincidencias FROM candidatos c
    WHERE comparar IS NOT NULL OR mismo_master OR mismo_house OR misma_caja OR jsonb_array_length(archivos)>0
  ), filas AS (
    SELECT prueba.* FROM pruebas prueba
    -- Una caja puede repetirse en otro viaje. La coincidencia es una pista.
    ORDER BY prueba.coincidencias DESC,prueba.cliente DESC NULLS LAST,
      (prueba.mismo_house::int+prueba.mismo_master::int+prueba.misma_caja::int) DESC,prueba.fecha,prueba.id
    LIMIT 25
  )
  SELECT (SELECT count(*) FROM pruebas),
    coalesce(jsonb_agg(jsonb_build_object(
      'id',f.id,'folio',mcp_privado.identificador_transporte(f.expediente),'estado',f.estado,'fecha',f.fecha,
      'master',f.master,'house',f.house,'contenedor',f.contenedor,
      'mismoCliente',coalesce(f.cliente,false),'mismoMaster',f.mismo_master,
      'mismoHouse',f.mismo_house,'mismoContenedor',f.misma_caja,'archivosCoincidentes',f.archivos
    ) ORDER BY f.coincidencias DESC,f.cliente DESC NULLS LAST,
      (f.mismo_house::int+f.mismo_master::int+f.misma_caja::int) DESC,f.fecha,f.id),'[]')
  INTO total,resultado FROM filas f;
  RETURN jsonb_build_object('origen',jsonb_build_object('id',objetivo,
    'folio',mcp_privado.identificador_transporte(origen.expediente),
    'estado',origen.estado,'fecha',origen.fecha_creacion,'master',v_master,'house',v_house,'contenedor',v_caja,
    'adjuntos',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'clase',d.clase,
                'huella',d.huella,'tamano',d.tamano) ORDER BY d.clase,d.id),'[]')
                FROM mcp_privado.documentos_transporte(a.org,objetivo) d
                WHERE d.huella ~ '^[0-9a-f]{12}$' AND d.etiqueta ~ '^[0-9a-f]{32}$' AND d.tamano ~ '^[1-9][0-9]*$'),
    'pdfs',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'tipo',d.tipo,'tamano',d.tamano)
              ORDER BY d.tipo,d.id),'[]') FROM (
                SELECT d.id,d.tipo,d.tamano FROM mcp_privado.pdfs_embarque(a.org,objetivo) d
                ORDER BY d.tipo,d.id LIMIT 25
              ) d)),
    'total',total,'filas',resultado,'truncado',total>25)
    || CASE WHEN archivo_interno IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('archivoInterno',archivo_interno) END;
END;
$$;
REVOKE ALL ON FUNCTION mcp_privado.comparar_documentos_embarques(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.previsualizar_fusion(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  vista jsonb;
  compras integer;
BEGIN
  IF p-ARRAY['origen','destino']<>'{}' OR NOT(p ?& ARRAY['origen','destino']) THEN
    RAISE EXCEPTION 'MCP_DATOS';
  END IF;
  IF a.perfil->>'rol' NOT IN ('admin','admin_org') OR a.perfil->>'rol' IS NULL THEN
    RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
  END IF;
  vista := public._consolidacion_documental_vista(a.org,(p->>'origen')::uuid,(p->>'destino')::uuid);
  IF mcp_privado.embarque_retenido(a.org,(p->>'origen')::uuid)
     OR mcp_privado.embarque_retenido(a.org,(p->>'destino')::uuid) THEN
    vista := vista || jsonb_build_object('apto',false,'revision',NULL,
      'bloqueos',vista->'bloqueos'||jsonb_build_array('Hay un expediente retenido por una incidencia legal.'));
  END IF;
  compras := cardinality(public._h14_cxp_baja_embarque((p->>'origen')::uuid,a.org));
  RETURN (vista-ARRAY['antes','costosOrigen','origen','destino','house','contenedor','factura'])
    || jsonb_build_object(
      'origen',jsonb_build_object('id',vista->'origen'->'id',
        'folio',mcp_privado.identificador_transporte(vista->'origen'->>'folio'),
        'master',mcp_privado.identificador_transporte(vista->'origen'->>'master')),
      'destino',jsonb_build_object('id',vista->'destino'->'id',
        'folio',mcp_privado.identificador_transporte(vista->'destino'->>'folio'),
        'master',mcp_privado.identificador_transporte(vista->'destino'->>'master')),
      'house',mcp_privado.identificador_transporte(vista->>'house'),
      'contenedor',mcp_privado.identificador_transporte(vista->>'contenedor'),
      'factura',mcp_privado.identificador_transporte(vista->>'factura'),
      'modalidad',CASE WHEN compras>0 AND vista->>'factura' IS NOT NULL THEN 'complementaria' ELSE 'documental' END,
      'comprasOrigen',compras,
      'costosOrigen',(SELECT coalesce(jsonb_agg(jsonb_build_object(
        'moneda',c->'moneda','monto',c->'monto')),'[]') FROM jsonb_array_elements(vista->'costosOrigen') c));
END;
$$;
REVOKE ALL ON FUNCTION mcp_privado.previsualizar_fusion(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
