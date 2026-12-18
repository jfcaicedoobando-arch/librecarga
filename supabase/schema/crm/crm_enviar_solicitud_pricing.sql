CREATE OR REPLACE FUNCTION public.crm_enviar_solicitud_pricing(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v record; v_horas int; v_comp text; v_faltan text[] := '{}'; v_peso text;
BEGIN
  SELECT * INTO v FROM public.crm_solicitudes_pricing WHERE id = p_id AND deleted_at IS NULL FOR UPDATE;
  IF v.id IS NULL OR v.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_PRICING_NO_ENCONTRADA' USING ERRCODE = 'P0001';
  END IF;
  IF v.estado = 'enviada' THEN RETURN jsonb_build_object('id', v.id, 'vence_at', v.vence_at, 'ya_enviada', true); END IF;
  IF v.estado <> 'borrador' THEN RAISE EXCEPTION 'LC_PRICING_ESTADO_INVALIDO' USING ERRCODE = 'P0001'; END IF;
  IF v.created_by IS DISTINCT FROM auth.uid() AND NOT public._crm_es_pricing(v.organization_id) THEN
    RAISE EXCEPTION 'LC_PRICING_SIN_PERMISO' USING ERRCODE = '42501';
  END IF;
  IF v.solicitante_id IS NULL THEN v_faltan := v_faltan || 'Solicitante'::text; END IF;
  IF v.fecha IS NULL THEN v_faltan := v_faltan || 'Fecha'::text; END IF;
  IF coalesce(trim(v.cliente), '') = '' THEN v_faltan := v_faltan || 'Cliente'::text; END IF;
  IF v.servicio IS NULL THEN v_faltan := v_faltan || 'Modo de transporte'::text; END IF;
  IF v.servicio IN ('Marítimo','Terrestre') AND v.submodalidad IS NULL THEN v_faltan := v_faltan || 'Submodalidad'::text; END IF;
  IF v.servicio <> 'Almacenaje' AND v.tipo_operacion IS NULL THEN v_faltan := v_faltan || 'Tipo de operación'::text; END IF;
  IF v.servicio <> 'Almacenaje' AND v.incoterm IS NULL THEN v_faltan := v_faltan || 'Incoterm'::text; END IF;
  IF v.sector_economico IS NULL THEN v_faltan := v_faltan || 'Sector económico'::text; END IF;
  IF v.imo IS NULL THEN v_faltan := v_faltan || 'IMO'::text; END IF;
  IF coalesce(trim(v.commodity), '') = '' THEN v_faltan := v_faltan || 'Commodity'::text; END IF;
  IF v.tipo_carga IS NULL AND v.submodalidad IN ('FCL','Arrastre') THEN v_faltan := v_faltan || 'Tipo de contenedor'::text; END IF;
  IF v.cantidad IS NULL THEN v_faltan := v_faltan || 'Cantidad'::text; END IF;
  IF v.submodalidad IS DISTINCT FROM 'FCL' AND v.estibable IS NULL THEN v_faltan := v_faltan || 'Estibable'::text; END IF;
  -- Mismo formato que leerPesoSolicitud. Una coma y tres decimales son ambiguos.
  v_peso := regexp_replace(coalesce(v.peso, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  IF v_peso = '' THEN
    v_faltan := v_faltan || 'Peso'::text;
  ELSIF length(v_peso) > 300 OR v_peso !~ '[1-9]'
    OR v_peso ~ '^[0-9]+,[0-9]{3}$'
    OR v_peso !~ '^([0-9]+([.,][0-9]+)?|[.][0-9]+|[0-9]{1,3}(,[0-9]{3})+([.][0-9]+)?)$' THEN
    RAISE EXCEPTION 'LC_PRICING_PESO_INVALIDO: escribe un peso positivo sin separadores ambiguos.' USING ERRCODE = '22023';
  END IF;
  IF v.unidad_medida IS NULL THEN v_faltan := v_faltan || 'Unidad de medida'::text; END IF;
  IF v.submodalidad IS DISTINCT FROM 'FCL' AND coalesce(trim(v.dimensiones), '') = '' THEN v_faltan := v_faltan || 'Dimensiones'::text; END IF;
  IF v.servicio <> 'Almacenaje' AND coalesce(trim(v.origen), '') = '' THEN v_faltan := v_faltan || 'País de origen'::text; END IF;
  IF v.servicio <> 'Almacenaje' AND coalesce(trim(v.pol), '') = '' THEN v_faltan := v_faltan || CASE WHEN v.servicio = 'Terrestre' THEN 'Ciudad de origen' ELSE 'Puerto de origen' END; END IF;
  IF v.servicio <> 'Almacenaje' AND coalesce(trim(v.destino), '') = '' THEN v_faltan := v_faltan || 'País de destino'::text; END IF;
  IF v.servicio <> 'Almacenaje' AND coalesce(trim(v.pod), '') = '' THEN v_faltan := v_faltan || CASE WHEN v.servicio = 'Terrestre' THEN 'Ciudad de destino' ELSE 'Puerto de destino' END; END IF;
  IF v.servicio = 'Terrestre' AND v.submodalidad = 'FTL' AND coalesce(trim(v.tipo_unidad), '') = '' THEN v_faltan := v_faltan || 'Tipo de unidad'::text; END IF;
  IF v.servicio = 'Terrestre' AND v.submodalidad = 'LTL' AND v.tarimas IS NULL THEN v_faltan := v_faltan || 'Tarimas'::text; END IF;
  IF v.submodalidad = 'LCL' AND v.volumen_cbm IS NULL THEN v_faltan := v_faltan || 'Volumen (CBM)'::text; END IF;
  IF v.imo IS TRUE AND v.imo_clase IS NULL THEN v_faltan := v_faltan || 'Clase IMO'::text; END IF;
  IF v.imo IS TRUE AND v.imo_un IS NULL THEN v_faltan := v_faltan || 'Número UN'::text; END IF;
  IF v.servicio = 'Almacenaje' OR v.incluye_almacenaje THEN
    IF v.almacenaje_fecha_ingreso IS NULL THEN v_faltan := v_faltan || 'Ingreso estimado al almacén'::text; END IF;
    IF v.almacenaje_fecha_salida IS NULL THEN v_faltan := v_faltan || 'Salida estimada del almacén'::text; END IF;
    IF v.almacenaje_cantidad IS NULL THEN v_faltan := v_faltan || 'Cantidad para almacenaje'::text; END IF;
  END IF;
  IF array_length(v_faltan, 1) > 0 THEN
    RAISE EXCEPTION 'LC_PRICING_INCOMPLETA: %', array_to_string(v_faltan, ', ') USING ERRCODE = 'P0001';
  END IF;
  IF v.servicio NOT IN ('Marítimo','Almacenaje') AND v.incoterm IN ('FAS','FOB','CFR','CIF') THEN
    RAISE EXCEPTION 'LC_PRICING_INCOTERM_MODO' USING ERRCODE = 'P0001';
  END IF;
  v_comp := CASE WHEN v.imo IS TRUE OR v.sector_economico = 'Carga Proyecto'
      OR v.tipo_carga ~* '(open ?top|flat ?rack|reefer|refriger|platform|plataforma|tank|isotanque|special|especial)'
    THEN 'alta' WHEN public._crm_pricing_hay_tarifa_vigente(p_id) THEN 'baja' ELSE 'media' END;
  v_horas := public._crm_pricing_horas_modo(v_comp, v.servicio);
  PERFORM set_config('lc.pricing_rpc', '1', true);
  UPDATE public.crm_solicitudes_pricing SET estado = 'enviada', enviada_at = now(), complejidad = v_comp,
    tipo_solicitud = coalesce(v.tipo_solicitud, 'nueva_ruta'),
    vence_at = CASE WHEN v_horas IS NULL THEN NULL ELSE public._crm_pricing_sumar_horas_habiles(now(), v_horas) END WHERE id = p_id;
  PERFORM set_config('lc.pricing_rpc', '', true);
  INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  SELECT DISTINCT v.organization_id, om.user_id, 'crm_pricing_solicitud', 'Nueva solicitud de pricing ' || v.folio,
         coalesce(v.cliente, 'Sin cliente') || ' · ' || coalesce(v.pol, v.origen, '') || ' → ' || coalesce(v.pod, v.destino, '')
           || CASE WHEN v_horas IS NULL THEN ' · tarifa vigente disponible' ELSE ' · responder en ' || v_horas || ' h hábiles' END,
         '/costeo/solicitudes?id=' || v.id, 'crm_solicitud_pricing', v.id
    FROM public.organization_members om
   WHERE om.organization_id = v.organization_id AND om.role IN ('ejecutivo_pricing','gerente_operaciones')
     AND om.user_id IN (SELECT public._crm_pricing_destinatarios_modo(v.organization_id, v.servicio));
  RETURN jsonb_build_object('id', v.id, 'ya_enviada', false);
END $function$;
REVOKE ALL ON FUNCTION public.crm_enviar_solicitud_pricing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_enviar_solicitud_pricing(uuid) TO authenticated, service_role;
