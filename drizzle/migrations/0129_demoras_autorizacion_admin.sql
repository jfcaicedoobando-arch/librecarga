ALTER TABLE public.conceptos_costo
  ADD COLUMN IF NOT EXISTS autorizacion_estado text NOT NULL DEFAULT 'no_aplica',
  ADD COLUMN IF NOT EXISTS autorizada_por uuid,
  ADD COLUMN IF NOT EXISTS autorizada_at timestamptz,
  ADD COLUMN IF NOT EXISTS motivo_rechazo text;
ALTER TABLE public.conceptos_venta
  ADD COLUMN IF NOT EXISTS autorizacion_estado text NOT NULL DEFAULT 'no_aplica',
  ADD COLUMN IF NOT EXISTS autorizada_por uuid,
  ADD COLUMN IF NOT EXISTS autorizada_at timestamptz,
  ADD COLUMN IF NOT EXISTS motivo_rechazo text;

-- Demoras ya capturadas: se dan por autorizadas (decisión del usuario 2026-12-03).
ALTER TABLE public.conceptos_costo DISABLE TRIGGER USER;
UPDATE public.conceptos_costo SET autorizacion_estado = 'autorizada'
 WHERE origen = 'demoras_auto' OR lower(coalesce(concepto, '')) LIKE '%demora%';
ALTER TABLE public.conceptos_costo ENABLE TRIGGER USER;
ALTER TABLE public.conceptos_venta DISABLE TRIGGER USER;
UPDATE public.conceptos_venta SET autorizacion_estado = 'autorizada'
 WHERE origen = 'demoras_auto' OR lower(coalesce(descripcion, '')) LIKE '%demora%';
ALTER TABLE public.conceptos_venta ENABLE TRIGGER USER;

ALTER TABLE public.conceptos_costo ADD CONSTRAINT conceptos_costo_autorizacion_estado_chk
  CHECK (autorizacion_estado IN ('no_aplica','pendiente','autorizada','rechazada'));
ALTER TABLE public.conceptos_venta ADD CONSTRAINT conceptos_venta_autorizacion_estado_chk
  CHECK (autorizacion_estado IN ('no_aplica','pendiente','autorizada','rechazada'));

CREATE INDEX IF NOT EXISTS conceptos_costo_demoras_idx ON public.conceptos_costo (organization_id, embarque_id, autorizacion_estado)
  WHERE autorizacion_estado <> 'no_aplica' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS conceptos_venta_demoras_idx ON public.conceptos_venta (organization_id, embarque_id, autorizacion_estado)
  WHERE autorizacion_estado <> 'no_aplica' AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public._es_concepto_demora(p_texto text, p_origen text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(p_origen, '') = 'demoras_auto' OR lower(coalesce(p_texto, '')) LIKE '%demora%'
$$;

CREATE OR REPLACE FUNCTION public._notificar_demora_por_autorizar(p_org uuid, p_embarque uuid, p_texto text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_exp text;
BEGIN
  SELECT expediente INTO v_exp FROM public.embarques WHERE id = p_embarque;
  INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  SELECT DISTINCT p_org, om.user_id, 'demora_por_autorizar',
         'Nueva demora por autorizar en ' || coalesce(v_exp, 'embarque'),
         coalesce(nullif(btrim(p_texto), ''), 'Demora') || ' · requiere autorización de un administrador',
         '/embarques/' || p_embarque, 'embarque', p_embarque
    FROM public.organization_members om
   WHERE om.organization_id = p_org AND om.role IN ('admin','admin_org')
     AND NOT EXISTS (
       SELECT 1 FROM public.notificaciones_internas n
        WHERE n.usuario_id = om.user_id AND n.tipo = 'demora_por_autorizar'
          AND n.entidad_id = p_embarque AND NOT n.leida);
END $$;
REVOKE EXECUTE ON FUNCTION public._notificar_demora_por_autorizar(uuid, uuid, text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public._demora_autorizacion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb;
  v_texto text := coalesce(v_new->>'concepto', v_new->>'descripcion');
  v_es boolean := public._es_concepto_demora(v_texto, NEW.origen);
  v_cambio boolean := false;
BEGIN
  IF coalesce(current_setting('lc.demora_autorizacion', true), '') <> '1' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.autorizada_por := NULL; NEW.autorizada_at := NULL; NEW.motivo_rechazo := NULL;
      NEW.autorizacion_estado := CASE WHEN v_es THEN 'pendiente' ELSE 'no_aplica' END;
      v_cambio := v_es AND NEW.deleted_at IS NULL;
    ELSE
      v_old := to_jsonb(OLD);
      NEW.autorizacion_estado := OLD.autorizacion_estado; NEW.autorizada_por := OLD.autorizada_por;
      NEW.autorizada_at := OLD.autorizada_at; NEW.motivo_rechazo := OLD.motivo_rechazo;
      IF v_es AND NEW.deleted_at IS NULL AND OLD.deleted_at IS NULL AND (
           OLD.autorizacion_estado = 'no_aplica'
           OR (OLD.autorizacion_estado = 'autorizada' AND (
                v_new->'monto' IS DISTINCT FROM v_old->'monto'
             OR v_new->'total' IS DISTINCT FROM v_old->'total'
             OR v_new->'cantidad' IS DISTINCT FROM v_old->'cantidad'
             OR v_new->'precio_unitario' IS DISTINCT FROM v_old->'precio_unitario'
             OR v_new->'moneda' IS DISTINCT FROM v_old->'moneda'))) THEN
        NEW.autorizacion_estado := 'pendiente';
        NEW.autorizada_por := NULL; NEW.autorizada_at := NULL;
        v_cambio := true;
      END IF;
    END IF;
  END IF;

  IF NEW.autorizacion_estado IN ('pendiente','rechazada') AND NEW.deleted_at IS NULL THEN
    IF TG_TABLE_NAME = 'conceptos_venta' AND (v_new->>'proforma_id') IS NOT NULL
       AND (TG_OP = 'INSERT' OR (to_jsonb(OLD)->>'proforma_id') IS NULL) THEN
      RAISE EXCEPTION 'LC_DEMORA_NO_AUTORIZADA: un administrador debe autorizar la demora antes de proformarla'
        USING ERRCODE = 'P0001';
    END IF;
    IF TG_TABLE_NAME = 'conceptos_costo' AND v_new->>'estado_liquidacion' = 'Pagado'
       AND (TG_OP = 'INSERT' OR to_jsonb(OLD)->>'estado_liquidacion' IS DISTINCT FROM 'Pagado') THEN
      RAISE EXCEPTION 'LC_DEMORA_NO_AUTORIZADA: un administrador debe autorizar la demora antes de pagarla'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_cambio THEN
    PERFORM public._notificar_demora_por_autorizar(NEW.organization_id, NEW.embarque_id, v_texto);
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public._demora_autorizacion_guard() FROM public, anon, authenticated;

CREATE TRIGGER b10_demora_autorizacion BEFORE INSERT OR UPDATE ON public.conceptos_costo
  FOR EACH ROW EXECUTE FUNCTION public._demora_autorizacion_guard();
CREATE TRIGGER b10_demora_autorizacion BEFORE INSERT OR UPDATE ON public.conceptos_venta
  FOR EACH ROW EXECUTE FUNCTION public._demora_autorizacion_guard();

CREATE OR REPLACE FUNCTION public.autorizar_demora(p_concepto_id uuid, p_tipo text, p_decision text, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid; v_estado text; v_emb uuid;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF p_tipo NOT IN ('costo','venta') OR p_decision NOT IN ('autorizar','rechazar') THEN
    RAISE EXCEPTION 'LC_DEMORA_PARAMETROS: tipo o decisión inválidos' USING ERRCODE = '22023';
  END IF;
  IF p_tipo = 'costo' THEN
    SELECT organization_id, autorizacion_estado, embarque_id INTO v_org, v_estado, v_emb
      FROM public.conceptos_costo WHERE id = p_concepto_id AND deleted_at IS NULL FOR UPDATE;
  ELSE
    SELECT organization_id, autorizacion_estado, embarque_id INTO v_org, v_estado, v_emb
      FROM public.conceptos_venta WHERE id = p_concepto_id AND deleted_at IS NULL FOR UPDATE;
  END IF;
  IF v_org IS NULL OR v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.is_org_admin(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'LC_DEMORA_SIN_PERMISO: sólo un administrador puede autorizar demoras' USING ERRCODE = '42501';
  END IF;
  IF v_estado <> 'pendiente' THEN
    RAISE EXCEPTION 'LC_DEMORA_NO_PENDIENTE: la demora ya no está pendiente de autorización' USING ERRCODE = 'P0001';
  END IF;
  IF p_decision = 'rechazar' AND (v_motivo IS NULL OR length(v_motivo) NOT BETWEEN 5 AND 500) THEN
    RAISE EXCEPTION 'LC_DEMORA_MOTIVO: escribe un motivo de rechazo de 5 a 500 caracteres' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('lc.demora_autorizacion', '1', true);
  IF p_tipo = 'costo' THEN
    UPDATE public.conceptos_costo SET
      autorizacion_estado = CASE WHEN p_decision = 'autorizar' THEN 'autorizada' ELSE 'rechazada' END,
      autorizada_por = auth.uid(), autorizada_at = now(),
      motivo_rechazo = CASE WHEN p_decision = 'rechazar' THEN v_motivo END,
      deleted_at = CASE WHEN p_decision = 'rechazar' THEN now() ELSE deleted_at END
    WHERE id = p_concepto_id;
  ELSE
    UPDATE public.conceptos_venta SET
      autorizacion_estado = CASE WHEN p_decision = 'autorizar' THEN 'autorizada' ELSE 'rechazada' END,
      autorizada_por = auth.uid(), autorizada_at = now(),
      motivo_rechazo = CASE WHEN p_decision = 'rechazar' THEN v_motivo END,
      deleted_at = CASE WHEN p_decision = 'rechazar' THEN now() ELSE deleted_at END
    WHERE id = p_concepto_id;
  END IF;
  PERFORM set_config('lc.demora_autorizacion', '', true);
  RETURN jsonb_build_object('id', p_concepto_id, 'embarque_id', v_emb, 'decision', p_decision);
END $$;
REVOKE EXECUTE ON FUNCTION public.autorizar_demora(uuid, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.autorizar_demora(uuid, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.embarques_listado_pagina(p_organization_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_modo text DEFAULT NULL::text, p_cliente_id uuid DEFAULT NULL::uuid, p_operador text DEFAULT NULL::text, p_proforma text DEFAULT NULL::text, p_fecha_desde date DEFAULT NULL::date, p_fecha_hasta date DEFAULT NULL::date, p_sort_by text DEFAULT 'expediente_num'::text, p_sort_dir text DEFAULT 'desc'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50, p_estado text DEFAULT NULL::text, p_alerta text DEFAULT NULL::text, p_agrupar boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid := public.org_requerida(p_organization_id);
  v_search text := CASE WHEN NULLIF(p_search, '') IS NOT NULL THEN '%' || p_search || '%' END;
  v_sort text := lower(coalesce(p_sort_by, 'expediente_num'));
  v_dir text := CASE WHEN lower(p_sort_dir) = 'asc' THEN 'ASC' ELSE 'DESC' END;
  v_nulls text := CASE WHEN v_dir = 'ASC' THEN 'NULLS FIRST' ELSE 'NULLS LAST' END;
  v_group boolean := coalesce(p_agrupar, true);
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), CASE WHEN v_group THEN 500 ELSE 1000 END));
  v_order text;
  v_payload jsonb;
BEGIN
  v_order := CASE
    WHEN v_sort IN ('cliente_nombre', 'modo', 'operador', 'estado') THEN
      format('%I::text COLLATE "C" %s %s', v_sort, v_dir, v_nulls)
    WHEN v_sort IN ('created_at', 'etd', 'eta') THEN
      format('%I %s %s', v_sort, v_dir, v_nulls)
    ELSE format('expediente_num %s', v_dir)
  END;
  v_order := v_order || ', expediente_num DESC, expediente COLLATE "C" DESC NULLS LAST, created_at DESC, id DESC';

  EXECUTE format($query$
    WITH alertas AS MATERIALIZED (
      SELECT a.embarque_id
      FROM public.embarques_alertas_ids() a
      WHERE $10 IS NOT NULL AND $10 NOT IN ('con_demoras', 'demoras_sin_autorizar') AND a.tipo = $10
      UNION
      SELECT c.embarque_id FROM public.conceptos_costo c
      WHERE $10 IN ('con_demoras', 'demoras_sin_autorizar') AND c.organization_id = $1
        AND c.deleted_at IS NULL AND c.autorizacion_estado <> 'no_aplica'
        AND ($10 = 'con_demoras' OR c.autorizacion_estado = 'pendiente')
      UNION
      SELECT v.embarque_id FROM public.conceptos_venta v
      WHERE $10 IN ('con_demoras', 'demoras_sin_autorizar') AND v.organization_id = $1
        AND v.deleted_at IS NULL AND v.autorizacion_estado <> 'no_aplica'
        AND ($10 = 'con_demoras' OR v.autorizacion_estado = 'pendiente')
    ),
    base AS (
      -- El invocador sólo tiene SELECT de columnas públicas.
      SELECT e.id, e.expediente, e.bl_master, e.cliente_id, e.cliente_nombre,
             e.modo, e.tipo, e.estado, e.etd, e.eta, e.fecha_llegada_real, e.operador,
             e.puerto_origen, e.puerto_destino, e.aeropuerto_origen, e.aeropuerto_destino,
             e.ciudad_origen, e.ciudad_destino, e.contenedor, e.tipo_contenedor,
             e.tipo_carga, e.descripcion_mercancia, e.created_at,
             e.tipo_cambio_usd, e.tipo_cambio_eur, e.tiene_proforma,
             coalesce(nullif(regexp_replace(e.expediente, '\D', '', 'g'), '')::numeric, 0) AS expediente_num,
             CASE WHEN e.estado = 'En Tránsito' AND e.modo = 'Marítimo' AND e.tipo = 'Importación'
                        AND e.etd IS NOT NULL AND e.fecha_llegada_real IS NOT NULL
                        AND e.eta <= (now() AT TIME ZONE 'UTC')::date
                  THEN 'Arribo' ELSE e.estado::text END AS estado_visible
      FROM public.embarques e
      WHERE e.organization_id = $1 AND e.deleted_at IS NULL
        AND ($2 IS NULL OR e.expediente ILIKE $2 OR e.cliente_nombre ILIKE $2
          OR e.descripcion_mercancia ILIKE $2 OR e.bl_master ILIKE $2)
        AND ($3 IS NULL OR e.modo = $3::public.modo_transporte)
        AND ($4 IS NULL OR e.cliente_id = $4)
        AND ($5 IS NULL OR e.operador = $5)
        AND ($6 IS NULL OR ($6 = 'con' AND e.tiene_proforma) OR ($6 = 'sin' AND NOT e.tiene_proforma))
        AND ($7 IS NULL OR e.etd >= $7)
        AND ($8 IS NULL OR e.eta <= $8)
        AND ($10 IS NULL OR EXISTS (SELECT 1 FROM alertas a WHERE a.embarque_id = e.id))
    ),
    agrupados AS (
      SELECT base.*,
        count(*) OVER (PARTITION BY CASE WHEN $11 THEN coalesce(expediente, id::text) ELSE id::text END) AS filas_expediente,
        row_number() OVER (
          PARTITION BY CASE WHEN $11 THEN coalesce(expediente, id::text) ELSE id::text END
          ORDER BY created_at DESC, id DESC
        ) AS fila_expediente
      FROM base
      WHERE $9 IS NULL OR estado_visible = $9
    ),
    visibles AS MATERIALIZED (
      SELECT * FROM agrupados WHERE fila_expediente = 1
    ),
    pagina AS MATERIALIZED (
      SELECT *
      FROM visibles
      ORDER BY %1$s
      OFFSET $12 LIMIT $13
    ),
    extras AS (
      SELECT pagina.*,
        coalesce(c.total, 0) AS costos_total, coalesce(c.pagados, 0) AS costos_pagados,
        coalesce(d.total, 0) AS docs_total, coalesce(d.pendientes, 0) AS docs_pendientes
      FROM pagina
      LEFT JOIN LATERAL (
        SELECT count(*) AS total, count(*) FILTER (WHERE estado_liquidacion = 'Pagado') AS pagados
        FROM public.conceptos_costo
        WHERE $11 AND embarque_id = pagina.id AND deleted_at IS NULL
      ) c ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS total, count(*) FILTER (WHERE estado = 'Pendiente') AS pendientes
        FROM public.documentos_embarque
        WHERE $11 AND embarque_id = pagina.id AND deleted_at IS NULL
      ) d ON true
    )
    SELECT jsonb_build_object(
      'rows', coalesce((
        SELECT jsonb_agg(to_jsonb(extras) - ARRAY['fila_expediente', 'expediente_num', 'estado_visible'] ORDER BY %1$s)
        FROM extras
      ), '[]'::jsonb),
      'count', count(*),
      'filas_total', coalesce(sum(filas_expediente), 0)
    )
    FROM visibles
  $query$, v_order)
  INTO v_payload
  USING v_org, v_search, p_modo, p_cliente_id, p_operador, p_proforma, p_fecha_desde, p_fecha_hasta,
    p_estado, p_alerta, v_group, greatest(coalesce(p_offset, 0), 0), v_limit;
  RETURN v_payload;
END;
$function$;