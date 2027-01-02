-- La atribución de una fusión complementaria es operativa. Las compras y sus
-- pagos, impuestos, aplicaciones bancarias y cierres conservan su propietario.
ALTER TABLE public.embarque_consolidaciones
  ADD COLUMN complementaria boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT embarque_consolidaciones_complementaria_chk
    CHECK (NOT complementaria OR solicitud IS NULL);
--> statement-breakpoint
CREATE TABLE mcp_privado.consolidacion_costos (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  origen uuid NOT NULL REFERENCES public.embarque_consolidaciones(origen) ON DELETE RESTRICT,
  destino uuid NOT NULL REFERENCES public.embarques(id) ON DELETE RESTRICT,
  costo_origen uuid PRIMARY KEY REFERENCES public.conceptos_costo(id) ON DELETE RESTRICT,
  costo_destino uuid UNIQUE REFERENCES public.conceptos_costo(id) ON DELETE RESTRICT,
  proveedor_factura_id uuid NOT NULL REFERENCES public.proveedor_facturas(id) ON DELETE RESTRICT,
  CHECK (origen <> destino AND costo_origen IS DISTINCT FROM costo_destino)
);
CREATE INDEX consolidacion_costos_destino_idx
  ON mcp_privado.consolidacion_costos (organization_id,destino);
CREATE INDEX consolidacion_costos_compra_idx
  ON mcp_privado.consolidacion_costos (organization_id,proveedor_factura_id);
ALTER TABLE mcp_privado.consolidacion_costos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE mcp_privado.consolidacion_costos FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.embarque_consolidacion(p_org uuid,p_embarque uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('origen',jsonb_build_object('id',a.id,'folio',a.expediente),
                           'destino',jsonb_build_object('id',b.id,'folio',b.expediente))
        || CASE WHEN v.complementaria THEN '{"modalidad":"complementaria"}'::jsonb
                WHEN v.solicitud IS NULL THEN '{"modalidad":"documental"}'::jsonb ELSE '{}'::jsonb END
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
-- Una selección expresa nunca se infiere por importes ni por el orden del UI.
CREATE FUNCTION mcp_privado.normalizar_costos_complementarios(p_costos jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE
  id_patron constant text := '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
  normalizados jsonb;
BEGIN
  IF jsonb_typeof(p_costos) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: selecciona los costos a atribuir' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_costos)>120 THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: selecciona los costos a atribuir' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT FROM jsonb_array_elements(p_costos) AS x(d)
    WHERE jsonb_typeof(d)<>'object' OR NOT (d ?& ARRAY['origen','destino'])
       OR (CASE WHEN jsonb_typeof(d)='object' THEN d-ARRAY['origen','destino'] ELSE '{}'::jsonb END)<>'{}'::jsonb
       OR (d->>'origen' ~ id_patron) IS NOT TRUE
       OR (jsonb_typeof(d->'destino')<>'null' AND (d->>'destino' ~ id_patron) IS NOT TRUE)
  ) OR EXISTS (
    SELECT FROM jsonb_array_elements(p_costos) AS x(d) GROUP BY d->>'origen' HAVING count(*)>1
  ) OR EXISTS (
    SELECT FROM jsonb_array_elements(p_costos) AS x(d)
    WHERE d->>'destino' IS NOT NULL GROUP BY d->>'destino' HAVING count(*)>1
  ) THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: cada costo debe aparecer una sola vez en la revisión' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_agg(d ORDER BY d->>'origen'),'[]'::jsonb)
    INTO normalizados FROM jsonb_array_elements(p_costos) AS x(d);
  RETURN normalizados;
END;
$$;
REVOKE ALL ON FUNCTION mcp_privado.normalizar_costos_complementarios(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.costos_origen_complementarios(p_org uuid,p_origen uuid)
RETURNS TABLE(costo uuid,factura uuid,folio text,concepto text,proveedor text,moneda text,monto numeric,
              ajuste boolean,asignaciones bigint)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT c.id,x.id,x.folio,c.concepto,c.proveedor_nombre,c.moneda::text,c.monto,
    c.origen='ajuste_factura_proveedor',x.asignaciones
  FROM public.conceptos_costo c
  CROSS JOIN LATERAL (
    SELECT (array_agg(f.id ORDER BY f.id))[1] AS id,
      (array_agg(coalesce(nullif(f.folio_proveedor,''),f.folio_interno) ORDER BY f.id))[1] AS folio,
      count(DISTINCT f.id) AS asignaciones
    FROM public.proveedor_facturas_conceptos p
    JOIN public.proveedor_facturas f ON f.id=p.proveedor_factura_id AND f.organization_id=p_org
       AND f.deleted_at IS NULL AND f.estado<>'Cancelada'
    WHERE p.organization_id=p_org AND p.concepto_costo_id=c.id
  ) x
  WHERE c.organization_id=p_org AND c.embarque_id=p_origen AND c.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION mcp_privado.costos_origen_complementarios(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.consolidacion_complementaria_vista(
  p_org uuid,p_origen uuid,p_destino uuid,p_costos jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE
  vista_base jsonb := public._consolidacion_documental_vista(p_org,p_origen,p_destino);
  comunes text[];
  bloqueo_venta constant text :=
    'La venta debe constar en una única factura pagada en el destino y coincidir con la proforma histórica del origen.';
  bloqueo_compra constant text := 'Hay compras, liquidaciones o compromisos que requieren revisión por separado.';
  ids uuid[] := ARRAY[p_origen,p_destino];
  compras uuid[];
  origen_costos jsonb;
  destino_costos jsonb;
  saldos jsonb;
  aprobacion jsonb;
  mapeo jsonb := mcp_privado.normalizar_costos_complementarios(p_costos);
  consolidado boolean;
  revision text;
BEGIN
  SELECT coalesce(array_agg(b.d),ARRAY[]::text[]) INTO comunes
  FROM jsonb_array_elements_text(vista_base->'bloqueos') b(d)
  WHERE b.d NOT IN (bloqueo_venta,bloqueo_compra);
  SELECT EXISTS (
    SELECT FROM public.embarque_consolidaciones c
    WHERE c.organization_id=p_org AND c.origen=p_origen AND c.destino=p_destino AND c.complementaria
  ) INTO consolidado;

  IF mcp_privado.embarque_retenido(p_org,p_origen) OR mcp_privado.embarque_retenido(p_org,p_destino) THEN
    comunes := array_append(comunes,'Hay una retención legal en uno de los expedientes.');
  END IF;
  -- Además del patrón histórico documentado, la compra se puede reunir con la
  -- venta si el origen nunca tuvo proforma, conceptos de venta ni factura.
  IF (vista_base->'bloqueos') ? bloqueo_venta AND NOT (
    cardinality(public._h14_proformas_baja_embarque(p_origen,p_org))=0
    AND cardinality(public._h14_facturas_baja_embarque(p_origen,p_org,ARRAY[]::uuid[]))=0
    AND NOT EXISTS(SELECT FROM public.conceptos_venta v WHERE v.organization_id=p_org
      AND v.embarque_id=p_origen AND v.deleted_at IS NULL)
    AND EXISTS (
      SELECT FROM public.embarques e
      JOIN public.facturas f ON f.organization_id=p_org AND f.embarque_id=e.id AND f.cliente_id=e.cliente_id
      WHERE e.id=p_destino AND e.organization_id=p_org AND f.estado='Pagada' AND f.deleted_at IS NULL
        AND f.total>0 AND f.total::text NOT IN ('NaN','Infinity','-Infinity')
        AND f.moneda IN ('USD','MXN') AND f.numero=vista_base->>'factura'
        AND cardinality(public._h14_facturas_baja_embarque(e.id,p_org,public._h14_proformas_baja_embarque(e.id,p_org)))=1
        AND NOT EXISTS(SELECT FROM public.facturas d WHERE d.organization_id=p_org AND d.cliente_id=f.cliente_id
          AND btrim(d.numero)=btrim(f.numero) AND d.id<>f.id AND d.deleted_at IS NULL)
        AND NOT EXISTS(SELECT FROM public.factura_embarques p WHERE p.organization_id=p_org
          AND p.factura_id=f.id AND p.activa IS TRUE AND p.embarque_id<>p_destino)
        AND NOT EXISTS(SELECT FROM public.conceptos_factura p WHERE p.organization_id=p_org
          AND p.factura_id=f.id AND p.deleted_at IS NULL AND p.embarque_id IS NOT NULL AND p.embarque_id<>p_destino)
    )
  ) THEN
    comunes := array_append(comunes,bloqueo_venta);
  END IF;

  IF EXISTS (SELECT FROM public.embarque_terminaciones x WHERE x.organization_id=p_org AND x.embarque_id=ANY(ids))
     OR EXISTS (SELECT FROM public.embarque_garantias_contenedor x WHERE x.organization_id=p_org
       AND x.embarque_id=p_origen AND x.deleted_at IS NULL)
     OR EXISTS (SELECT FROM public.seguros_embarque x WHERE x.organization_id=p_org
       AND x.embarque_id=p_origen AND x.deleted_at IS NULL)
     OR EXISTS (SELECT FROM public.comisiones_devengadas x WHERE x.organization_id=p_org
       AND x.embarque_id=p_origen AND x.deleted_at IS NULL)
     OR EXISTS (SELECT FROM public.comisiones_broker x WHERE x.organization_id=p_org AND x.embarque_id=p_origen)
     OR EXISTS (SELECT FROM public.comisiones_excepciones x WHERE x.organization_id=p_org
       AND x.embarque_id=p_origen AND x.deleted_at IS NULL) THEN
    comunes := array_append(comunes,'El antecedente tiene garantías, seguros, terminación o comisiones pendientes de revisar.');
  END IF;

  SELECT coalesce(array_agg(f.id ORDER BY f.id),ARRAY[]::uuid[]) INTO compras
  FROM public.proveedor_facturas f
  WHERE f.organization_id=p_org AND f.id=ANY(public._h14_cxp_baja_embarque(p_origen,p_org))
    AND (f.deleted_at IS NULL AND f.estado<>'Cancelada'
      OR EXISTS(SELECT FROM public.pagos_proveedor pp WHERE pp.organization_id=p_org
          AND pp.proveedor_factura_id=f.id AND pp.deleted_at IS NULL));
  IF cardinality(compras) NOT BETWEEN 1 AND 120 THEN
    comunes := array_append(comunes,'Se requieren compras de origen identificadas para la atribución.');
  END IF;
  IF EXISTS (
    SELECT FROM public.proveedor_facturas f
    JOIN public.proveedor_facturas d ON d.organization_id=p_org
      AND d.id=ANY(public._h14_cxp_baja_embarque(p_destino,p_org))
      AND d.deleted_at IS NULL AND d.estado<>'Cancelada'
    WHERE f.organization_id=p_org AND f.id=ANY(compras) AND (
      f.id=d.id
      OR (nullif(btrim(f.uuid_fiscal),'') IS NOT NULL AND lower(btrim(f.uuid_fiscal))=lower(btrim(d.uuid_fiscal)))
      OR (f.proveedor_id=d.proveedor_id AND nullif(btrim(f.folio_proveedor),'') IS NOT NULL
          AND lower(btrim(f.folio_proveedor))=lower(btrim(d.folio_proveedor)))
    )
  ) THEN
    comunes := array_append(comunes,'La misma compra aparece en ambos expedientes y requiere revisión de duplicidad.');
  END IF;

  -- Una compra sólo se proyecta una vez. Se rechazan compras compartidas,
  -- partidas sin costo, saldos abiertos y facturas que no concilian con su base.
  IF EXISTS (
    SELECT FROM public.proveedor_facturas f
    LEFT JOIN public.v_proveedor_facturas_saldo s ON s.organization_id=p_org AND s.proveedor_factura_id=f.id
    WHERE f.organization_id=p_org AND f.id=ANY(compras) AND (
      f.embarque_id IS DISTINCT FROM p_origen OR f.deleted_at IS NOT NULL OR f.estado<>'Pagada'
      OR f.estado_aprobacion<>'aprobada' OR f.moneda NOT IN ('USD','MXN') OR f.subtotal<=0
      OR f.subtotal::text IN ('NaN','Infinity','-Infinity') OR round(s.saldo,2) IS DISTINCT FROM 0
      OR s.pagado<=0 OR (f.moneda<>'MXN' AND (f.tipo_cambio_usd<=1
           OR f.tipo_cambio_usd::text IN ('NaN','Infinity','-Infinity')))
      OR EXISTS (
         SELECT FROM public.embarque_facturas_entrantes x WHERE x.organization_id=p_org AND x.proveedor_factura_id=f.id
           AND x.deleted_at IS NULL AND x.embarque_id<>p_origen
      )
      OR EXISTS (
         SELECT FROM public.seguros_embarque x WHERE x.organization_id=p_org AND x.proveedor_factura_id=f.id
           AND x.deleted_at IS NULL
      )
      OR EXISTS (
         SELECT FROM public.embarque_garantias_contenedor x WHERE x.organization_id=p_org
           AND x.proveedor_factura_id=f.id AND x.deleted_at IS NULL
      )
      OR EXISTS (
        SELECT FROM public.proveedor_facturas_conceptos pc
        LEFT JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id AND c.organization_id=p_org
        WHERE pc.organization_id=p_org AND pc.proveedor_factura_id=f.id AND (
          c.id IS NULL OR c.embarque_id<>p_origen OR c.deleted_at IS NOT NULL OR c.proveedor_id IS DISTINCT FROM f.proveedor_id
          OR pc.cantidad<=0 OR pc.cantidad::text IN ('NaN','Infinity','-Infinity')
          OR pc.monto::text IN ('NaN','Infinity','-Infinity')
          OR (c.origen<>'ajuste_factura_proveedor' AND pc.monto<=0))
      )
      OR (
        SELECT sum(pc.cantidad*pc.monto)
        FROM public.proveedor_facturas_conceptos pc JOIN public.conceptos_costo c
          ON c.id=pc.concepto_costo_id AND c.organization_id=p_org
        WHERE pc.organization_id=p_org AND pc.proveedor_factura_id=f.id AND c.deleted_at IS NULL
          AND c.embarque_id=p_origen AND c.origen<>'ajuste_factura_proveedor'
      ) IS DISTINCT FROM f.subtotal
    )
  ) THEN
    comunes := array_append(comunes,'Las compras deben estar pagadas, con saldo cero y partidas asignadas por su subtotal completo al origen.');
  END IF;
  IF EXISTS (
    SELECT FROM public.embarque_facturas_entrantes e
    WHERE e.organization_id=p_org AND e.embarque_id=p_origen AND e.deleted_at IS NULL
      AND (e.proveedor_factura_id IS NULL OR NOT (e.proveedor_factura_id=ANY(compras)))
  ) THEN
    comunes := array_append(comunes,'El antecedente tiene facturas entrantes sin compra atribuida.');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',c.costo,'concepto',c.concepto,'proveedor',c.proveedor,'moneda',c.moneda,'monto',c.monto,
    'factura',c.folio,'facturaId',c.factura,'ajuste',c.ajuste,'asignaciones',c.asignaciones
  ) ORDER BY c.costo),'[]'::jsonb) INTO origen_costos
  FROM mcp_privado.costos_origen_complementarios(p_org,p_origen) c;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'concepto',c.concepto,
    'proveedor',c.proveedor_nombre,'moneda',c.moneda,'monto',c.monto) ORDER BY c.id),'[]'::jsonb)
    INTO destino_costos FROM public.conceptos_costo c
  WHERE c.organization_id=p_org AND c.embarque_id=p_destino AND c.deleted_at IS NULL
    AND c.estado_liquidacion='Pendiente' AND c.fecha_pago IS NULL AND nullif(btrim(c.referencia_pago),'') IS NULL
    AND c.origen NOT IN ('demoras_auto','ajuste_factura_proveedor') AND c.autorizacion_estado='no_aplica'
    AND NOT EXISTS (SELECT FROM public.proveedor_facturas_conceptos pc WHERE pc.organization_id=p_org
      AND pc.concepto_costo_id=c.id);

  IF EXISTS (SELECT FROM mcp_privado.costos_origen_complementarios(p_org,p_origen) c
    WHERE c.asignaciones<>1 OR NOT (c.factura=ANY(compras)) OR c.monto::text IN ('NaN','Infinity','-Infinity')) THEN
    comunes := array_append(comunes,'Cada costo del origen requiere respaldo en una sola compra pagada.');
  END IF;
  IF jsonb_array_length(origen_costos)=0 OR jsonb_array_length(origen_costos)<>jsonb_array_length(mapeo) OR EXISTS (
    SELECT FROM jsonb_to_recordset(mapeo) AS m(origen uuid,destino uuid)
    LEFT JOIN public.conceptos_costo c ON c.id=m.origen AND c.organization_id=p_org
      AND c.embarque_id=p_origen AND c.deleted_at IS NULL
    LEFT JOIN public.conceptos_costo d ON d.id=m.destino AND d.organization_id=p_org AND d.embarque_id=p_destino
    WHERE c.id IS NULL OR (m.destino IS NOT NULL AND (
        d.id IS NULL OR d.proveedor_id IS DISTINCT FROM c.proveedor_id OR d.moneda<>c.moneda
        OR c.origen='ajuste_factura_proveedor' OR NOT EXISTS (
          SELECT FROM jsonb_array_elements(destino_costos) AS elegido WHERE elegido->>'id'=m.destino::text
        )))
      -- Un presupuesto potencialmente duplicado no se deja vigente al marcar
      -- el cargo como nuevo. Todos los costos se justifican por sus IDs.
      OR (m.destino IS NULL AND c.origen<>'ajuste_factura_proveedor' AND EXISTS (
        SELECT FROM public.conceptos_costo z
        WHERE z.organization_id=p_org AND z.embarque_id=p_destino AND z.deleted_at IS NULL
          AND z.proveedor_id=c.proveedor_id AND z.moneda=c.moneda
          AND lower(btrim(z.concepto))=lower(btrim(c.concepto))
          AND NOT EXISTS(SELECT FROM jsonb_to_recordset(mapeo) AS m2(origen uuid,destino uuid) WHERE m2.destino=z.id)
      ))
  ) THEN
    comunes := array_append(comunes,'Revisa cada costo del origen y señala el presupuesto a sustituir o su incorporación como costo nuevo.');
  END IF;

  IF cardinality(comunes)=0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.proveedor_factura_id),'[]'::jsonb) INTO saldos
    FROM public.v_proveedor_facturas_saldo s WHERE s.organization_id=p_org AND s.proveedor_factura_id=ANY(compras);
    aprobacion := public._ag18_foto(p_org,ids,compras)
      || jsonb_build_object('mapeo',mapeo,'saldos_compra',saldos,
         'cierres',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM public.cierre_embarque_log l
                   WHERE l.organization_id=p_org AND l.embarque_id=ANY(ids)),
         'cobros',(SELECT jsonb_agg(to_jsonb(pp) ORDER BY pp.id) FROM public.pagos_factura pp
           JOIN public.facturas f ON f.id=pp.factura_id AND f.organization_id=p_org
           WHERE pp.organization_id=p_org AND f.embarque_id=ANY(ids) AND pp.deleted_at IS NULL),
         'comisiones',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.comisiones_devengadas c
           WHERE c.organization_id=p_org AND c.embarque_id=ANY(ids) AND c.deleted_at IS NULL),
         'notas_credito',(SELECT jsonb_agg(to_jsonb(n) ORDER BY n.id) FROM public.proveedor_notas_credito n
                          WHERE n.organization_id=p_org AND n.proveedor_factura_id=ANY(compras)),
         'documentos_objetos',(SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id)
          FROM storage.objects o JOIN public.documentos_embarque d ON d.archivo=o.name AND o.bucket_id='documentos'
          WHERE d.organization_id=p_org AND d.embarque_id=ANY(ids) AND d.deleted_at IS NULL));
    revision := encode(sha256(convert_to(jsonb_build_array(p_org,p_origen,p_destino,aprobacion)::text,'UTF8')),'hex');
  END IF;
  RETURN (vista_base - ARRAY['antes','costosOrigen']) || jsonb_build_object(
    'apto',revision IS NOT NULL,'bloqueos',comunes,'revision',revision,'modalidad','complementaria',
    'consolidado',consolidado,'comprasOrigen',cardinality(compras),'costosOrigen',origen_costos,
    'costosDestino',destino_costos,'costos',mapeo,'antes',aprobacion,'comprasIds',compras
  );
END;
$$;
REVOKE ALL ON FUNCTION mcp_privado.consolidacion_complementaria_vista(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.previsualizar_consolidacion_complementaria(
  p_org uuid,p_origen uuid,p_destino uuid,p_costos jsonb DEFAULT '[]'
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public._consolidacion_documental_admin(p_org);
  RETURN mcp_privado.consolidacion_complementaria_vista(p_org,p_origen,p_destino,p_costos)-ARRAY['antes','comprasIds'];
END;
$$;
REVOKE ALL ON FUNCTION public.previsualizar_consolidacion_complementaria(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.previsualizar_consolidacion_complementaria(uuid,uuid,uuid,jsonb) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.consolidar_embarques_complementaria(
  p_org uuid,p_origen uuid,p_destino uuid,p_costos jsonb,p_revision text,p_motivo text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  ids uuid[] := ARRAY[p_origen,p_destino];
  vista jsonb;
  acuse jsonb;
  previo jsonb;
  mapa jsonb;
  compras uuid[];
  actor_id uuid := auth.uid();
  motivo text := btrim(p_motivo);
  registrados integer;
BEGIN
  PERFORM public._consolidacion_documental_admin(p_org);
  IF p_origen IS NULL OR p_destino IS NULL OR p_origen=p_destino
     OR (p_revision ~ '^[0-9a-f]{64}$') IS NOT TRUE
     OR (char_length(motivo) BETWEEN 25 AND 400) IS NOT TRUE THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: adjunta el motivo y la revisión de los costos'
      USING ERRCODE='22023';
  END IF;
  mapa := mcp_privado.normalizar_costos_complementarios(p_costos);
  PERFORM public._h14_lock_grafo_baja_embarque(p_org,false);
  PERFORM 1 FROM public.organization_members m WHERE m.user_id=actor_id AND m.organization_id=p_org FOR SHARE;
  PERFORM 1 FROM public.organizations o WHERE o.id=p_org FOR SHARE;
  PERFORM public._consolidacion_documental_admin(p_org);
  PERFORM 1 FROM public.embarques e WHERE e.organization_id=p_org AND e.id=ANY(ids)
    ORDER BY e.id FOR UPDATE NOWAIT;
  IF (SELECT count(*) FROM public.embarques e WHERE e.organization_id=p_org
      AND e.id=ANY(ids) AND e.deleted_at IS NULL)<>2 THEN
    RAISE EXCEPTION 'LC_FUSION_ACCESO: expediente no disponible' USING ERRCODE='42501';
  END IF;
  SELECT c.antes->'revision_complementaria' INTO previo FROM public.embarque_consolidaciones c
  WHERE c.organization_id=p_org AND c.origen=p_origen AND c.destino=p_destino AND c.complementaria;
  IF FOUND THEN
    IF previo->>'revision' IS DISTINCT FROM p_revision OR previo->'costos' IS DISTINCT FROM mapa THEN
      RAISE EXCEPTION 'LC_FUSION_REVISION: este par ya tiene una decisión distinta' USING ERRCODE='40001';
    END IF;
    RETURN jsonb_build_object('origen',(previo->'origen')-'master','destino',(previo->'destino')-'master',
      'modalidad','complementaria','costos',mapa);
  END IF;
  PERFORM 1 FROM public.documentos_embarque d WHERE d.organization_id=p_org AND d.embarque_id=ANY(ids)
    ORDER BY d.id FOR SHARE NOWAIT;
  PERFORM 1 FROM storage.objects s JOIN public.documentos_embarque d ON d.archivo=s.name
    WHERE s.bucket_id='documentos' AND d.organization_id=p_org AND d.embarque_id=ANY(ids) AND d.deleted_at IS NULL
    ORDER BY s.id FOR SHARE OF s NOWAIT;

  compras := public._h14_cxp_baja_embarque(p_origen,p_org);
  -- Los cambios de importe sin cambio de vínculo pueden tomar el mutex sólo
  -- al final del UPDATE. Bloquear las filas antes de leer evita validar un
  -- snapshot anterior a ese cambio, sin invadir recursos de Tesorería.
  PERFORM 1 FROM public.conceptos_costo c WHERE c.organization_id=p_org AND c.embarque_id=ANY(ids)
    AND c.deleted_at IS NULL ORDER BY c.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.proveedor_facturas c WHERE c.organization_id=p_org AND c.id=ANY(compras)
    ORDER BY c.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.proveedor_facturas_conceptos c
    WHERE c.organization_id=p_org AND c.proveedor_factura_id=ANY(compras) ORDER BY c.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.pagos_proveedor c WHERE c.organization_id=p_org AND c.proveedor_factura_id=ANY(compras)
    ORDER BY c.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.proveedor_notas_credito c WHERE c.organization_id=p_org AND c.proveedor_factura_id=ANY(compras)
    ORDER BY c.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.facturas f WHERE f.organization_id=p_org AND f.embarque_id=ANY(ids)
    ORDER BY f.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.pagos_factura p JOIN public.facturas f ON f.id=p.factura_id AND f.organization_id=p_org
    WHERE p.organization_id=p_org AND f.embarque_id=ANY(ids) ORDER BY p.id FOR SHARE OF p NOWAIT;

  vista := mcp_privado.consolidacion_complementaria_vista(p_org,p_origen,p_destino,mapa);
  IF vista->>'apto' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'LC_FUSION_BLOQUEADA: vuelve a revisar compras, costos y expedientes' USING ERRCODE='23514';
  END IF;
  IF vista->>'revision' IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'LC_FUSION_REVISION: los costos o expedientes cambiaron' USING ERRCODE='40001';
  END IF;
  IF vista#>>'{origen,master}' IS DISTINCT FROM vista#>>'{destino,master}'
     AND (strpos(upper(motivo),upper(btrim(vista#>>'{origen,master}')))=0
          OR strpos(upper(motivo),upper(btrim(vista#>>'{destino,master}')))=0) THEN
    RAISE EXCEPTION 'LC_FUSION_DATOS: el motivo debe identificar ambos valores del Master' USING ERRCODE='22023';
  END IF;

  INSERT INTO public.embarque_consolidaciones(organization_id,origen,destino,actor,antes,motivo_documental,complementaria)
  VALUES (p_org,p_origen,p_destino,actor_id,
    (vista->'antes') || jsonb_build_object('revision_complementaria',vista-ARRAY['antes','comprasIds']),motivo,true);
  INSERT INTO mcp_privado.consolidacion_costos(organization_id,origen,destino,costo_origen,costo_destino,proveedor_factura_id)
  SELECT p_org,p_origen,p_destino,seleccion.origen,seleccion.destino,c.factura
  FROM jsonb_to_recordset(mapa) AS seleccion(origen uuid,destino uuid)
  JOIN mcp_privado.costos_origen_complementarios(p_org,p_origen) c ON c.costo=seleccion.origen;
  GET DIAGNOSTICS registrados = ROW_COUNT;
  IF registrados<>jsonb_array_length(mapa) THEN
    RAISE EXCEPTION 'LC_FUSION_REVISION: no quedaron atribuidos todos los costos revisados' USING ERRCODE='40001';
  END IF;
  acuse := jsonb_build_object('origen',(vista->'origen')-'master','destino',(vista->'destino')-'master',
    'modalidad','complementaria','costos',mapa);
  INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
  VALUES (p_org,actor_id,'consolidacion_complementaria_embarques','Embarques',p_origen,vista#>>'{origen,folio}',
          acuse||jsonb_build_object('motivo',motivo,'revision',p_revision)),
         (p_org,actor_id,'consolidacion_complementaria_embarques','Embarques',p_destino,vista#>>'{destino,folio}',
          acuse||jsonb_build_object('motivo',motivo,'revision',p_revision));
  RETURN acuse;
END;
$$;
REVOKE ALL ON FUNCTION public.consolidar_embarques_complementaria(uuid,uuid,uuid,jsonb,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.consolidar_embarques_complementaria(uuid,uuid,uuid,jsonb,text,text) TO authenticated;
--> statement-breakpoint
-- El mapeo protege ambas puntas y las compras que lo justifican. Las
-- aplicaciones del banco conservan su vida propia y el operador puede seguir
-- consultando la evidencia financiera en el expediente histórico.
CREATE FUNCTION mcp_privado.proteger_costos_complementarios()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  antiguo jsonb := CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END;
  nuevo jsonb := CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END;
  datos jsonb;
  clave uuid;
  empresa uuid;
  costo uuid;
BEGIN
  IF TG_OP='UPDATE' AND (antiguo-ARRAY['updated_at','notas']) IS NOT DISTINCT FROM
    (nuevo-ARRAY['updated_at','notas']) THEN
    RETURN NEW;
  END IF;
  FOREACH datos IN ARRAY ARRAY[antiguo,nuevo] LOOP
    IF datos IS NULL THEN CONTINUE; END IF;
    empresa := (datos->>'organization_id')::uuid;
    clave := (datos->>'id')::uuid;
    costo := (datos->>'concepto_costo_id')::uuid;
    IF EXISTS (
      SELECT FROM mcp_privado.consolidacion_costos m WHERE m.organization_id=empresa AND CASE TG_TABLE_NAME
      WHEN 'embarques' THEN TG_OP='UPDATE' AND m.origen=clave
      WHEN 'conceptos_costo' THEN clave IN (m.costo_origen,m.costo_destino)
      WHEN 'proveedor_facturas' THEN m.proveedor_factura_id=clave
      ELSE m.proveedor_factura_id=(datos->>'proveedor_factura_id')::uuid OR costo IN (m.costo_origen,m.costo_destino)
      END
    ) THEN
      RAISE EXCEPTION 'LC_FUSION_COSTO_PROTEGIDO: la atribución aprobada conserva el costo y su soporte'
        USING ERRCODE='23514';
    END IF;
  END LOOP;
  RETURN COALESCE(NEW,OLD);
END;
$$;
REVOKE ALL ON FUNCTION mcp_privado.proteger_costos_complementarios()
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER proteger_tc_antecedente_complementario
  BEFORE UPDATE OF tipo_cambio_usd,tipo_cambio_eur,eta,etd,created_at,fecha_creacion ON public.embarques
  FOR EACH ROW WHEN (
    (OLD.tipo_cambio_usd,OLD.tipo_cambio_eur,OLD.eta,OLD.etd,OLD.created_at,OLD.fecha_creacion)
    IS DISTINCT FROM (NEW.tipo_cambio_usd,NEW.tipo_cambio_eur,NEW.eta,NEW.etd,NEW.created_at,NEW.fecha_creacion))
  EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_atribucion_costo_complementario BEFORE UPDATE OR DELETE ON public.conceptos_costo
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_compra_complementaria BEFORE UPDATE OR DELETE ON public.proveedor_facturas
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_atribucion_compra_complementaria BEFORE INSERT OR UPDATE OR DELETE ON public.proveedor_facturas_conceptos
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_pago_compra_complementaria BEFORE INSERT OR UPDATE OR DELETE ON public.pagos_proveedor
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_nc_compra_complementaria BEFORE INSERT OR UPDATE OR DELETE ON public.proveedor_notas_credito
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_seguro_compra_complementaria BEFORE INSERT OR UPDATE OF proveedor_factura_id ON public.seguros_embarque
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_garantia_compra_complementaria BEFORE INSERT OR UPDATE OF proveedor_factura_id ON public.embarque_garantias_contenedor
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
CREATE TRIGGER proteger_entrante_compra_complementaria
  BEFORE INSERT OR UPDATE OF proveedor_factura_id,embarque_id ON public.embarque_facturas_entrantes
  FOR EACH ROW EXECUTE FUNCTION mcp_privado.proteger_costos_complementarios();
