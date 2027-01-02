-- Conserva el expediente de origen como antecedente cuando existe una sola
-- venta y los documentos de transporte acreditan la duplicidad.
ALTER TABLE public.embarque_consolidaciones
  DROP CONSTRAINT embarque_consolidaciones_pkey,
  DROP CONSTRAINT embarque_consolidaciones_origen_key,
  ALTER COLUMN solicitud DROP NOT NULL,
  ADD COLUMN motivo_documental text,
  ADD PRIMARY KEY (origen),
  ADD UNIQUE (solicitud),
  ADD CONSTRAINT embarque_consolidaciones_modalidad_chk CHECK (
    (solicitud IS NOT NULL AND motivo_documental IS NULL)
    OR (solicitud IS NULL AND motivo_documental IS NOT NULL
        AND char_length(btrim(motivo_documental)) BETWEEN 25 AND 400)
  );
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.embarque_consolidacion(p_org uuid,p_embarque uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('origen',jsonb_build_object('id',a.id,'folio',a.expediente),
                           'destino',jsonb_build_object('id',b.id,'folio',b.expediente))
        || CASE WHEN v.solicitud IS NULL THEN '{"modalidad":"documental"}'::jsonb ELSE '{}'::jsonb END
 FROM public.embarque_consolidaciones v
 JOIN public.embarques a ON a.id=v.origen AND a.organization_id=v.organization_id
 JOIN public.embarques b ON b.id=v.destino AND b.organization_id=v.organization_id
 WHERE v.organization_id=p_org AND p_org=public.org_scope() AND public.rls_tenant_scope_ok(p_org)
 AND p_embarque IN (v.origen,v.destino)
 AND EXISTS(SELECT FROM public.organization_members m WHERE m.user_id=auth.uid() AND m.organization_id=p_org
    AND m.role::text NOT IN ('cliente','agente_carga','broker'))
 ORDER BY v.creado DESC LIMIT 1
$$;
--> statement-breakpoint
CREATE FUNCTION public._consolidacion_documental_admin(p_org uuid)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL OR p_org IS DISTINCT FROM public.org_scope()
    OR public.rls_tenant_scope_ok(p_org) IS NOT TRUE
    OR NOT EXISTS (
      SELECT FROM public.organization_members m
      JOIN public.organizations o ON o.id=m.organization_id AND o.activo IS TRUE
      WHERE m.user_id=auth.uid() AND m.organization_id=p_org AND m.role IN ('admin','admin_org')
    )
  THEN
    RAISE EXCEPTION 'LC_FUSION_ACCESO: se requiere administración de la empresa activa'
      USING ERRCODE='42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._consolidacion_documental_admin(uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._consolidacion_documental_vista(p_org uuid,p_origen uuid,p_destino uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE
  origen public.embarques;
  destino public.embarques;
  proforma_origen public.proformas;
  proforma_destino public.proformas;
  factura public.facturas;
  origen_proformas uuid[];
  destino_proformas uuid[];
  destino_facturas uuid[];
  ids uuid[] := ARRAY[p_origen,p_destino];
  pagos jsonb;
  adjuntos jsonb;
  comisiones jsonb;
  costos_origen jsonb;
  antes jsonb;
  bloqueos text[] := ARRAY[]::text[];
  adjuntos_identicos boolean;
  consolidado boolean;
  revision text;
BEGIN
  IF p_origen IS NULL OR p_destino IS NULL OR p_origen=p_destino THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: selecciona dos expedientes distintos' USING ERRCODE='22023';
  END IF;
  SELECT * INTO origen FROM public.embarques e
    WHERE e.organization_id=p_org AND e.id=p_origen AND e.deleted_at IS NULL;
  SELECT * INTO destino FROM public.embarques e
    WHERE e.organization_id=p_org AND e.id=p_destino AND e.deleted_at IS NULL;
  IF origen.id IS NULL OR destino.id IS NULL THEN
    RAISE EXCEPTION 'LC_FUSION_ACCESO: expediente no disponible' USING ERRCODE='42501';
  END IF;
  SELECT EXISTS (
    SELECT FROM public.embarque_consolidaciones c
    WHERE c.organization_id=p_org AND c.origen=p_origen AND c.destino=p_destino AND c.solicitud IS NULL
  ) INTO consolidado;
  IF EXISTS (
    SELECT FROM public.embarque_consolidaciones c
    WHERE c.organization_id=p_org AND (c.origen=ANY(ids) OR c.destino=ANY(ids))
  ) THEN
    bloqueos := array_append(bloqueos,'Ya existe una consolidación para uno de los expedientes.');
  END IF;

  IF origen.estado<>'Cerrado' OR destino.estado<>'Cerrado'
     OR origen.cliente_id IS NULL OR origen.cliente_id IS DISTINCT FROM destino.cliente_id
     OR origen.modo<>'Marítimo' OR destino.modo<>'Marítimo'
     OR origen.tipo<>'Importación' OR destino.tipo<>'Importación'
     OR nullif(btrim(origen.bl_house),'') IS NULL OR btrim(origen.bl_house) IS DISTINCT FROM btrim(destino.bl_house)
     OR nullif(btrim(origen.bl_master),'') IS NULL OR nullif(btrim(destino.bl_master),'') IS NULL
     OR nullif(btrim(origen.contenedor),'') IS NULL OR btrim(origen.contenedor) IS DISTINCT FROM btrim(destino.contenedor)
     OR origen.cotizacion_id IS NOT NULL OR destino.cotizacion_id IS NOT NULL
     OR EXISTS (
       SELECT FROM public.cotizaciones q WHERE q.organization_id=p_org AND q.embarque_id=ANY(ids)
     )
     OR EXISTS (
       SELECT FROM unnest(ids) AS e(id)
       WHERE (SELECT count(*) FROM public.embarque_contenedores c
         WHERE c.organization_id=p_org AND c.embarque_id=e.id AND c.deleted_at IS NULL)<>1
     )
     OR EXISTS (
       SELECT FROM public.embarque_contenedores c
       WHERE c.organization_id=p_org AND c.embarque_id=ANY(ids) AND c.deleted_at IS NULL
       AND (btrim(c.numero_contenedor) IS DISTINCT FROM btrim(origen.contenedor)
            OR btrim(c.bl_house) IS DISTINCT FROM btrim(origen.bl_house))
     )
  THEN
    bloqueos := array_append(bloqueos,'Se requieren dos importaciones marítimas cerradas sin cotización, del mismo cliente, House y contenedor.');
  END IF;

  -- El nombre se deriva del hash del archivo al subirlo. Además se exige
  -- coincidencia de ETag y tamaño de los objetos del bucket privado.
  WITH documentos AS (
    SELECT d.embarque_id,d.id, CASE WHEN d.nombre IN ('Bill of Lading (BL House)','BL House') THEN 'House'
           WHEN d.nombre IN ('Bill of Lading (BL Master)','BL Master') THEN 'Master' END clase,
           CASE WHEN d.estado='Recibido' AND position('embarques/'||d.embarque_id||'/'||d.id||'/' IN d.archivo)=1
                THEN substring(split_part(d.archivo,'/',4) FROM '^([0-9a-f]{12})-[^/]+[.]pdf$') END hash,
           lower(btrim(s.metadata->>'eTag','"')) etiqueta, s.metadata->>'size' tamano, s.id objeto
      FROM public.documentos_embarque d
      LEFT JOIN storage.objects s ON s.bucket_id='documentos' AND s.name=d.archivo
      WHERE d.organization_id=p_org AND d.embarque_id=ANY(ids) AND d.deleted_at IS NULL
        AND nullif(btrim(d.archivo),'') IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.embarque_id,d.id),'[]'),
         count(*)=4 AND count(*) FILTER (WHERE hash IS NOT NULL AND etiqueta ~ '^[0-9a-f]{32}$'
            AND tamano ~ '^[1-9][0-9]*$' AND objeto IS NOT NULL)=4
         AND count(*) FILTER (WHERE clase='House' AND embarque_id=p_origen)=1
         AND count(*) FILTER (WHERE clase='House' AND embarque_id=p_destino)=1
         AND count(*) FILTER (WHERE clase='Master' AND embarque_id=p_origen)=1
         AND count(*) FILTER (WHERE clase='Master' AND embarque_id=p_destino)=1
         AND count(DISTINCT (hash,etiqueta,tamano)) FILTER (WHERE clase='House')=1
         AND count(DISTINCT (hash,etiqueta,tamano)) FILTER (WHERE clase='Master')=1
    INTO adjuntos,adjuntos_identicos FROM documentos d;
  IF adjuntos_identicos IS NOT TRUE THEN
    bloqueos := array_append(bloqueos,'Cada expediente debe tener el mismo PDF de Master y el mismo PDF de House, sin otros adjuntos.');
  END IF;

  origen_proformas := public._h14_proformas_baja_embarque(p_origen,p_org);
  destino_proformas := public._h14_proformas_baja_embarque(p_destino,p_org);
  destino_facturas := public._h14_facturas_baja_embarque(p_destino,p_org,destino_proformas);
  SELECT * INTO proforma_origen FROM public.proformas p WHERE p.organization_id=p_org AND p.id=origen_proformas[1];
  SELECT * INTO proforma_destino FROM public.proformas p WHERE p.organization_id=p_org AND p.id=destino_proformas[1];
  SELECT * INTO factura FROM public.facturas f WHERE f.organization_id=p_org AND f.id=destino_facturas[1];
  IF cardinality(origen_proformas)<>1 OR cardinality(destino_proformas)<>1
     OR cardinality(public._h14_facturas_baja_embarque(p_origen,p_org,origen_proformas))<>0
     OR cardinality(destino_facturas)<>1 OR factura.id IS NULL OR factura.deleted_at IS NOT NULL
     OR origen.facturado_historico IS NOT TRUE
     OR proforma_origen.deleted_at IS NOT NULL OR proforma_destino.deleted_at IS NOT NULL
     OR proforma_origen.embarque_id IS DISTINCT FROM p_origen OR proforma_destino.embarque_id IS DISTINCT FROM p_destino
     OR proforma_origen.cliente_id IS DISTINCT FROM origen.cliente_id
     OR proforma_destino.cliente_id IS DISTINCT FROM origen.cliente_id
     OR proforma_origen.estado_proforma<>'facturada' OR proforma_destino.estado_proforma<>'facturada'
     OR proforma_origen.es_consolidada OR proforma_destino.es_consolidada
     OR proforma_origen.consolidada_en IS NOT NULL OR proforma_destino.consolidada_en IS NOT NULL
     OR proforma_origen.factura_id IS NOT NULL OR proforma_origen.factura_secundaria_id IS NOT NULL
     OR proforma_destino.factura_secundaria_id IS NOT NULL
     OR factura.embarque_id IS DISTINCT FROM p_destino OR factura.cliente_id IS DISTINCT FROM origen.cliente_id
     OR factura.proforma_id IS DISTINCT FROM proforma_destino.id OR proforma_destino.factura_id IS DISTINCT FROM factura.id
     OR factura.estado<>'Pagada' OR factura.moneda NOT IN ('USD','MXN') OR factura.total<=0
     OR nullif(btrim(factura.numero),'') IS NULL
     OR btrim(proforma_origen.folio_factura_externa) IS DISTINCT FROM btrim(factura.numero)
     OR btrim(proforma_destino.folio_factura_externa) IS DISTINCT FROM btrim(factura.numero)
     OR (proforma_origen.subtotal_usd,proforma_origen.iva_usd,proforma_origen.total_usd,
         proforma_origen.subtotal_mxn,proforma_origen.iva_mxn,proforma_origen.total_mxn)
       IS DISTINCT FROM (proforma_destino.subtotal_usd,proforma_destino.iva_usd,proforma_destino.total_usd,
         proforma_destino.subtotal_mxn,proforma_destino.iva_mxn,proforma_destino.total_mxn)
     OR (factura.moneda='USD' AND (factura.subtotal,factura.iva,factura.total) IS DISTINCT FROM
         (proforma_destino.subtotal_usd,proforma_destino.iva_usd,proforma_destino.total_usd))
     OR (factura.moneda='MXN' AND (factura.subtotal,factura.iva,factura.total) IS DISTINCT FROM
         (proforma_destino.subtotal_mxn,proforma_destino.iva_mxn,proforma_destino.total_mxn))
     OR EXISTS (
       SELECT FROM public.facturas f WHERE f.organization_id=p_org AND f.cliente_id=factura.cliente_id
         AND btrim(f.numero)=btrim(factura.numero) AND f.id<>factura.id AND f.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT FROM public.conceptos_venta v WHERE v.organization_id=p_org AND v.embarque_id=p_origen
         AND v.deleted_at IS NULL AND (v.proforma_id IS DISTINCT FROM proforma_origen.id
         OR v.estado_facturacion IS DISTINCT FROM 'facturado')
     )
  THEN
    bloqueos := array_append(bloqueos,'La venta debe constar en una única factura pagada en el destino y coincidir con la proforma histórica del origen.');
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') INTO pagos
  FROM public.pagos_factura p WHERE p.organization_id=p_org AND p.deleted_at IS NULL
    AND (p.factura_id=factura.id OR p.embarque_id=ANY(ids));
  IF jsonb_array_length(pagos)<>1 OR NOT EXISTS (
      SELECT FROM public.pagos_factura p
      WHERE p.organization_id=p_org AND p.deleted_at IS NULL AND p.factura_id=factura.id
        AND (p.embarque_id IS NULL OR p.embarque_id=p_destino) AND p.moneda=factura.moneda
        AND p.monto=factura.total AND p.monto_aplicado_factura=factura.total
        AND coalesce(p.ret_isr,0)=0 AND coalesce(p.ret_iva,0)=0
  ) THEN
    bloqueos := array_append(bloqueos,'Se requiere un solo cobro completo en la factura del destino y ningún cobro en el origen.');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('concepto',c.concepto,'proveedor',c.proveedor_nombre,
    'moneda',c.moneda,'monto',c.monto) ORDER BY c.id),'[]') INTO costos_origen
  FROM public.conceptos_costo c WHERE c.organization_id=p_org AND c.embarque_id=p_origen AND c.deleted_at IS NULL;
  IF cardinality(public._h14_cxp_baja_embarque(p_origen,p_org))<>0
     OR cardinality(public._h14_cxp_baja_embarque(p_destino,p_org))<>0
     OR EXISTS (
       SELECT FROM public.conceptos_costo c WHERE c.organization_id=p_org AND c.embarque_id=p_origen
         AND c.deleted_at IS NULL AND (c.estado_liquidacion IS DISTINCT FROM 'Pendiente'
           OR c.fecha_pago IS NOT NULL OR nullif(btrim(c.referencia_pago),'') IS NOT NULL)
     )
     OR EXISTS (
       SELECT FROM public.embarque_facturas_entrantes x
         WHERE x.organization_id=p_org AND x.embarque_id=p_origen AND x.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT FROM public.seguros_embarque x WHERE x.organization_id=p_org AND x.embarque_id=p_origen AND x.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT FROM public.embarque_garantias_contenedor x WHERE x.organization_id=p_org AND x.embarque_id=p_origen AND x.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT FROM public.embarque_terminaciones x WHERE x.organization_id=p_org AND x.embarque_id=p_origen
     )
     OR EXISTS (
       SELECT FROM public.comisiones_devengadas x WHERE x.organization_id=p_org AND x.embarque_id=p_origen AND x.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT FROM public.comisiones_broker x WHERE x.organization_id=p_org AND x.embarque_id=p_origen
     )
     OR EXISTS (
       SELECT FROM public.comisiones_excepciones x WHERE x.organization_id=p_org AND x.embarque_id=p_origen AND x.deleted_at IS NULL
     )
  THEN
    bloqueos := array_append(bloqueos,'Hay compras, liquidaciones o compromisos que requieren revisión por separado.');
  END IF;

  IF cardinality(bloqueos)=0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.id),'[]') INTO comisiones
    FROM public.comisiones_devengadas c
    WHERE c.organization_id=p_org AND c.deleted_at IS NULL AND (c.embarque_id=p_destino OR c.factura_id=factura.id);
    antes := public._ag18_foto(p_org,ids,ARRAY[]::uuid[]) || jsonb_build_object(
      'adjuntos',adjuntos,'proformas',jsonb_build_array(proforma_origen,proforma_destino),
      'pagos_factura',pagos,'comisiones_devengadas',comisiones,
      'cierres',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM public.cierre_embarque_log l
                 WHERE l.organization_id=p_org AND l.embarque_id=ANY(ids))
    );
    revision := encode(sha256(convert_to(jsonb_build_array(p_org,p_origen,p_destino,antes)::text,'UTF8')),'hex');
  END IF;
  RETURN jsonb_build_object('apto',revision IS NOT NULL,'bloqueos',bloqueos,'revision',revision,
    'origen',jsonb_build_object('id',origen.id,'folio',origen.expediente,'master',origen.bl_master),
    'destino',jsonb_build_object('id',destino.id,'folio',destino.expediente,'master',destino.bl_master),
    'house',origen.bl_house,'contenedor',origen.contenedor,'factura',factura.numero,'importe',factura.total,
    'moneda',factura.moneda,'consolidado',consolidado,'costosOrigen',costos_origen,'antes',antes);
END;
$$;
REVOKE ALL ON FUNCTION public._consolidacion_documental_vista(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.previsualizar_consolidacion_documental(p_org uuid,p_origen uuid,p_destino uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public._consolidacion_documental_admin(p_org);
  RETURN public._consolidacion_documental_vista(p_org,p_origen,p_destino)-'antes';
END;
$$;
REVOKE ALL ON FUNCTION public.previsualizar_consolidacion_documental(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.previsualizar_consolidacion_documental(uuid,uuid,uuid) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.consolidar_embarques_documental(
  p_org uuid,p_origen uuid,p_destino uuid,p_revision text,p_motivo text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  ids uuid[] := ARRAY[p_origen,p_destino];
  vista jsonb;
  acuse jsonb;
  actor uuid := auth.uid();
  motivo text := btrim(p_motivo);
BEGIN
  PERFORM public._consolidacion_documental_admin(p_org);
  IF p_origen IS NULL OR p_destino IS NULL OR p_origen=p_destino
     OR p_revision IS NULL OR p_revision !~ '^[0-9a-f]{64}$'
     OR motivo IS NULL OR char_length(motivo) NOT BETWEEN 25 AND 400
  THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: revisa el par de expedientes y explica la duplicidad'
      USING ERRCODE='22023';
  END IF;
  -- Los escritores financieros usan el mismo mutex. No toma una cuenta
  -- bancaria como recurso y no cambia facturas, comisiones ni pagos.
  PERFORM public._h14_lock_grafo_baja_embarque(p_org,false);
  PERFORM 1 FROM public.organization_members m WHERE m.user_id=actor AND m.organization_id=p_org FOR SHARE;
  PERFORM 1 FROM public.organizations o WHERE o.id=p_org FOR SHARE;
  PERFORM public._consolidacion_documental_admin(p_org);
  PERFORM 1 FROM public.embarques e WHERE e.organization_id=p_org AND e.id=ANY(ids)
    ORDER BY e.id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.documentos_embarque d WHERE d.organization_id=p_org AND d.embarque_id=ANY(ids)
    ORDER BY d.id FOR SHARE NOWAIT;
  PERFORM 1 FROM storage.objects s JOIN public.documentos_embarque d ON d.archivo=s.name
    WHERE s.bucket_id='documentos' AND d.organization_id=p_org AND d.embarque_id=ANY(ids) AND d.deleted_at IS NULL
    ORDER BY s.id FOR SHARE OF s NOWAIT;

  vista := public._consolidacion_documental_vista(p_org,p_origen,p_destino);
  acuse := jsonb_build_object('origen',(vista->'origen')-'master','destino',(vista->'destino')-'master','modalidad','documental');
  IF vista->>'consolidado'='true' THEN
    RETURN acuse;
  END IF;
  IF vista->>'apto' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'LC_FUSION_BLOQUEADA: vuelve a revisar los expedientes' USING ERRCODE='23514';
  END IF;
  IF vista->>'revision' IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'LC_FUSION_REVISION: los expedientes cambiaron; actualiza la revisión' USING ERRCODE='40001';
  END IF;
  IF vista->'origen'->>'master' IS DISTINCT FROM vista->'destino'->>'master'
     AND (strpos(upper(motivo),upper(btrim(vista->'origen'->>'master')))=0
          OR strpos(upper(motivo),upper(btrim(vista->'destino'->>'master')))=0)
  THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: el motivo debe identificar ambos valores del Master'
      USING ERRCODE='22023';
  END IF;

  INSERT INTO public.embarque_consolidaciones(organization_id,origen,destino,actor,antes,motivo_documental)
  VALUES (p_org,p_origen,p_destino,actor,
     (vista->'antes') || jsonb_build_object('revision_documental',vista-'antes'),motivo);
  INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
  VALUES (p_org,actor,'consolidacion_documental_embarques','Embarques',p_origen,vista->'origen'->>'folio',
          acuse||jsonb_build_object('motivo',motivo,'revision',p_revision)),
         (p_org,actor,'consolidacion_documental_embarques','Embarques',p_destino,vista->'destino'->>'folio',
          acuse||jsonb_build_object('motivo',motivo,'revision',p_revision));
  RETURN acuse;
END;
$$;
REVOKE ALL ON FUNCTION public.consolidar_embarques_documental(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.consolidar_embarques_documental(uuid,uuid,uuid,text,text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public._embarque_consolidado_documental_inmutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND
     (OLD.estado,OLD.deleted_at,OLD.organization_id,OLD.id,OLD.expediente,OLD.cliente_id,OLD.modo,OLD.tipo,
      OLD.bl_house,OLD.bl_master,OLD.contenedor,OLD.cotizacion_id,OLD.cerrado_at,OLD.cerrado_snapshot,OLD.reabierto_at)
     IS NOT DISTINCT FROM
     (NEW.estado,NEW.deleted_at,NEW.organization_id,NEW.id,NEW.expediente,NEW.cliente_id,NEW.modo,NEW.tipo,
      NEW.bl_house,NEW.bl_master,NEW.contenedor,NEW.cotizacion_id,NEW.cerrado_at,NEW.cerrado_snapshot,NEW.reabierto_at)
  THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT FROM public.embarque_consolidaciones c
    WHERE c.organization_id=OLD.organization_id AND c.origen=OLD.id AND c.solicitud IS NULL
  ) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_CONSOLIDADO: consulta el expediente que conserva la operación' USING ERRCODE='23514';
  END IF;
  RETURN COALESCE(NEW,OLD);
END;
$$;
REVOKE ALL ON FUNCTION public._embarque_consolidado_documental_inmutable() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER a00_embarque_consolidado_documental_inmutable
  BEFORE UPDATE OF estado,deleted_at,organization_id,id,expediente,cliente_id,modo,tipo,bl_house,bl_master,
    contenedor,cotizacion_id,cerrado_at,cerrado_snapshot,reabierto_at OR DELETE ON public.embarques
  FOR EACH ROW EXECUTE FUNCTION public._embarque_consolidado_documental_inmutable();
--> statement-breakpoint
CREATE FUNCTION public._adjunto_consolidado_documental_inmutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  anterior jsonb := CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END;
  siguiente jsonb := CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END;
  expediente record;
BEGIN
  FOR expediente IN
    SELECT DISTINCT (d->>'organization_id')::uuid AS org, (d->>'embarque_id')::uuid AS id
    FROM (VALUES (anterior),(siguiente)) AS documentos(d)
    WHERE d IS NOT NULL ORDER BY 1,2
  LOOP
    IF auth.uid() IS NOT NULL AND expediente.org IS DISTINCT FROM public.org_scope() THEN
      CONTINUE;
    END IF;
    -- Una edición del adjunto compite con el bloqueo de la fusión sin esperar
    -- al revés del orden de filas que usa la operación documental.
    PERFORM 1 FROM public.embarques e
    WHERE e.organization_id=expediente.org AND e.id=expediente.id AND e.estado='Cerrado'
    FOR KEY SHARE NOWAIT;
    IF FOUND AND EXISTS (
      SELECT FROM public.embarque_consolidaciones c
      WHERE c.organization_id=expediente.org AND c.origen=expediente.id AND c.solicitud IS NULL
    ) THEN
      RAISE EXCEPTION 'LC_EMBARQUE_CONSOLIDADO: los adjuntos del antecedente quedan como evidencia' USING ERRCODE='23514';
    END IF;
  END LOOP;
  RETURN COALESCE(NEW,OLD);
END;
$$;
REVOKE ALL ON FUNCTION public._adjunto_consolidado_documental_inmutable() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER a00_adjunto_consolidado_documental_inmutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.documentos_embarque
  FOR EACH ROW EXECUTE FUNCTION public._adjunto_consolidado_documental_inmutable();
--> statement-breakpoint
-- El bloqueo del origen aplica también a nuevos vínculos y reactivaciones
-- indirectas del grafo financiero. Los antecedentes existentes se conservan.
DO $migracion$
DECLARE
  cuerpo text := pg_get_functiondef('public._h14_guard_escritor_baja()'::regprocedure);
  punto text := 'FOREACH v_target IN ARRAY v_validar LOOP';
BEGIN
  IF cardinality(string_to_array(cuerpo,punto))<>2
     OR strpos(cuerpo,'LC_EMBARQUE_CONSOLIDADO')>0
  THEN
    RAISE EXCEPTION 'Cambió el contrato de vínculos financieros de embarque';
  END IF;
  EXECUTE replace(cuerpo,punto,punto||$guard$
      IF EXISTS (
        SELECT FROM public.embarque_consolidaciones c
        WHERE c.organization_id=v_org AND c.origen=v_target AND c.solicitud IS NULL
      ) THEN
        RAISE EXCEPTION 'LC_EMBARQUE_CONSOLIDADO: los nuevos vínculos corresponden al expediente que conserva la operación'
          USING ERRCODE='23514';
      END IF;$guard$);
END;
$migracion$;
--> statement-breakpoint
-- Las dos lecturas operativas de AG18 ya excluyen el origen por la relación.
-- Los demás informes omitían el origen por estado Cancelado. Un antecedente
-- documental conserva Cerrado, por lo que se excluye de forma explícita.
DO $informes$
DECLARE
  firma regprocedure;
  cuerpo text;
  punto text;
BEGIN
  firma := 'public.profit_por_cliente(date,date,text,uuid)'::regprocedure;
  cuerpo := pg_get_functiondef(firma);
  punto := 'AND (e.organization_id = v_org)';
  IF cardinality(string_to_array(cuerpo,punto))<>2
     OR strpos(cuerpo,'public.embarque_consolidaciones')>0
  THEN
    RAISE EXCEPTION 'Cambió la base de utilidad por cliente';
  END IF;
  EXECUTE replace(cuerpo,punto,punto||$filtro$
      AND NOT EXISTS (
        SELECT FROM public.embarque_consolidaciones c
        WHERE c.organization_id=e.organization_id AND c.origen=e.id AND c.solicitud IS NULL
      )$filtro$);

  FOREACH firma IN ARRAY ARRAY['public._auditoria_embarques_org_base(uuid)'::regprocedure,
                               'public.auditoria_embarques_org(uuid)'::regprocedure]
  LOOP
    cuerpo := pg_get_functiondef(firma);
    punto := 'AND organization_id = p_organization_id';
    IF cardinality(string_to_array(cuerpo,punto))<>2
       OR strpos(cuerpo,'FROM embarques'||chr(10)||'    WHERE estado <> ''Cancelado''')=0
       OR strpos(cuerpo,'public.embarque_consolidaciones')>0
    THEN
      RAISE EXCEPTION 'Cambió la base de auditoría de embarques';
    END IF;
    cuerpo := replace(cuerpo,punto,punto||$filtro$
      AND NOT EXISTS (
        SELECT FROM public.embarque_consolidaciones c
        WHERE c.organization_id=embarques.organization_id AND c.origen=embarques.id AND c.solicitud IS NULL
      )$filtro$);
    IF firma='public.auditoria_embarques_org(uuid)'::regprocedure THEN
      punto := 'AND e.estado <> ''Cancelado''';
      IF cardinality(string_to_array(cuerpo,punto))<>2 THEN
        RAISE EXCEPTION 'Cambió la base de auditoría de contenedores';
      END IF;
      cuerpo := replace(cuerpo,punto,punto||' AND EXISTS (SELECT FROM emb WHERE emb.id=e.id)');
    END IF;
    EXECUTE cuerpo;
  END LOOP;
END;
$informes$;
