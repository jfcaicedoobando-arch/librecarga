-- Fuente canónica de public.operaciones_stats
-- Regenerada desde DB (2026-07-23). Cada cambio DEBE actualizarse aquí en el
-- mismo PR que la migración correspondiente. Ver supabase/schema/README.md.
--
-- NOTA (Bloque 3.2 · god-function pendiente): esta función tiene 307 líneas
-- pero NO se dividió en helpers. Razón documentada:
--
--   La función es una cadena monolítica de CTEs (`base` → `profit` →
--   `enriched` → 7 agregadores → `jsonb_build_object` final) donde los 7
--   agregadores dependen de `enriched`. Extraer cualquiera de ellos a una
--   función privada obliga a: (a) recomputar `enriched` dentro de cada
--   helper (regresión de perf 7×), o (b) pasar `enriched` vía TEMP TABLE
--   (rompe `STABLE`, cambia semántica de `SECURITY DEFINER`). Ninguna es
--   refactor puro byte-idéntico — regla de oro #6 del plan.
--
--   La forma correcta de dividirla NO es en funciones plpgsql sino en:
--   (1) una vista materializada `mv_operaciones_enriched` refrescada por
--   trigger, y (2) funciones puras que la consumen. Ese cambio ES un
--   cambio de arquitectura (nuevo objeto, política de refresh, RLS de la
--   MV), no un refactor puro, y debe planearse como ítem separado.
--
-- Estado: canónica establecida. Split queda diferido hasta que se decida
-- introducir la MV o se apruebe cambio de contrato.

CREATE OR REPLACE FUNCTION public.operaciones_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
  v_hoy date := public.fecha_negocio_mx();
  v_dias_libres int := 7;
  v_max_contenedores int := 150;
  v_org uuid := public.org_scope();
  v_puede_ver_costos boolean := (auth.uid() IS NULL) OR public.puede_ver_costos_cotizacion(auth.uid());
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF v_org IS NULL OR NOT public.rls_tenant_scope_ok(v_org) OR NOT (
      public.has_role(auth.uid(), 'super_admin'::public.app_role)
      OR EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.organization_id = v_org AND m.user_id = auth.uid()
          AND m.role::text NOT IN ('cliente', 'agente_carga', 'broker')
      )
    ) THEN
      RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
  END IF;
  WITH base AS (
    SELECT
      e.id, e.expediente, e.cliente_nombre, e.cliente_id,
      e.modo::text AS modo, e.tipo::text AS tipo, e.estado::text AS estado,
      e.etd, e.eta, e.operador, e.fecha_llegada_real, e.created_at,
      e.puerto_origen, e.puerto_destino,
      e.aeropuerto_origen, e.aeropuerto_destino,
      e.ciudad_origen, e.ciudad_destino,
      e.estado::text AS estado_real
    FROM embarques e
    WHERE e.deleted_at IS NULL                -- FIX C5
      AND (e.organization_id = public.org_scope())
  ),
  -- R221: los contenedores se cuentan de embarque_contenedores, NO de embarques.
  -- Conversión a TEU explícita: 40'/45' = 2 TEU, 20' = 1 TEU, sin tipo = 1 TEU.
  teu_por_embarque AS (
    SELECT ec.embarque_id,
           count(*)::int AS contenedores_fisicos,
           sum(CASE
                 WHEN ec.tipo_contenedor ~ '4[05]' THEN 2
                 ELSE 1
               END)::int AS teu
    FROM embarque_contenedores ec
    WHERE ec.deleted_at IS NULL
      AND ec.organization_id = public.org_scope()
    GROUP BY ec.embarque_id
  ),
  profit AS (
    SELECT p.embarque_id, p.venta_usd, p.costo_usd
    FROM profit_por_embarque() p
  ),
  enriched AS (
    SELECT
      b.*,
      CASE WHEN v_puede_ver_costos THEN COALESCE(p.venta_usd, 0) ELSE 0 END AS venta_usd,
      CASE WHEN v_puede_ver_costos THEN COALESCE(p.costo_usd, 0) ELSE 0 END AS costo_usd,
      CASE WHEN v_puede_ver_costos THEN COALESCE(p.venta_usd, 0) - COALESCE(p.costo_usd, 0) ELSE 0 END AS profit,
      COALESCE(t.teu, 0) AS teu,
      COALESCE(t.contenedores_fisicos, 0) AS contenedores_fisicos,
      COALESCE(NULLIF(b.operador, ''), 'Sin Asignar') AS operador_norm,
      CASE
        WHEN b.estado_real IN ('Arribo','En Aduana') AND b.eta IS NOT NULL THEN
          CASE WHEN (v_hoy - b.eta) > v_dias_libres THEN 'critico'
               ELSE 'en_puerto' END
        WHEN b.estado_real = 'En Tránsito' AND b.eta IS NOT NULL
             AND (b.eta - v_hoy) BETWEEN 0 AND 7 THEN 'por_arribar'
        ELSE 'ok'
      END AS riesgo,
      CASE
        WHEN b.estado_real IN ('Arribo','En Aduana') AND b.eta IS NOT NULL
        THEN GREATEST(v_hoy - b.eta, 0) ELSE 0
      END AS dias_en_puerto,
      -- Ola 4 · N10 (B-033): Borrador ya no cuenta como activo operativo.
      CASE
        WHEN b.estado_real NOT IN ('Borrador','EIR','Por liquidar','Cerrado','Cancelado') THEN true ELSE false
      END AS es_activo,
      -- Mapeo a llaves de UI
      CASE
        WHEN b.estado_real = 'Confirmado' THEN 'Confirmado'
        WHEN b.estado_real = 'En Tránsito' THEN 'En Tránsito'
        WHEN b.estado_real = 'Arribo' THEN 'Llegada'
        WHEN b.estado_real IN ('En Aduana','Entregado') THEN 'En Proceso'
        WHEN b.estado_real IN ('EIR','Por liquidar','Cerrado') THEN 'Cerrado'
        ELSE NULL
      END AS estado_ui,
      -- origen/destino con prioridad Port > Airport > City
      COALESCE(NULLIF(b.puerto_origen, ''), NULLIF(b.aeropuerto_origen, ''), NULLIF(b.ciudad_origen, ''), '') AS origen_txt,
      COALESCE(NULLIF(b.puerto_destino, ''), NULLIF(b.aeropuerto_destino, ''), NULLIF(b.ciudad_destino, ''), '') AS destino_txt
    FROM base b
    LEFT JOIN profit p ON p.embarque_id = b.id
    LEFT JOIN teu_por_embarque t ON t.embarque_id = b.id
  ),
  meses AS (
    SELECT n,
      to_char(date_trunc('month', v_hoy) - (n || ' months')::interval, 'TMMon') AS label,
      (date_trunc('month', v_hoy) - (n || ' months')::interval)::date AS inicio,
      (date_trunc('month', v_hoy) - (n || ' months')::interval + interval '1 month - 1 day')::date AS fin
    FROM generate_series(0, 5) n
  ),
  por_operador AS (
    SELECT
      operador_norm AS nombre,
      count(*) FILTER (WHERE es_activo) AS cargas_activas,
      COALESCE(sum(teu) FILTER (WHERE es_activo), 0) AS contenedores,
      count(*) FILTER (
        WHERE COALESCE(etd, created_at::date) >= date_trunc('month', v_hoy)::date
          AND COALESCE(etd, created_at::date) <= (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date
      ) AS este_mes,
      sum(profit) AS profit,
      count(*) FILTER (WHERE es_activo AND riesgo = 'critico') AS criticos,
      count(*) FILTER (WHERE es_activo AND riesgo = 'en_puerto') AS en_puerto,
      count(*) FILTER (WHERE es_activo AND riesgo = 'por_arribar') AS por_arribar,
      count(*) FILTER (
        WHERE estado_real = 'Arribo' AND eta IS NOT NULL AND (v_hoy - eta) > v_dias_libres
      ) AS demoras,
      count(*) FILTER (WHERE es_activo AND estado_real = 'Confirmado') AS conf,
      count(*) FILTER (WHERE es_activo AND estado_real = 'En Tránsito') AS trans,
      count(*) FILTER (WHERE es_activo AND estado_real = 'Arribo') AS llegada,
      count(*) FILTER (WHERE es_activo AND estado_real IN ('En Aduana','Entregado')) AS proceso,
      count(*) FILTER (WHERE estado_real IN ('EIR','Por liquidar','Cerrado')) AS cerrado
    FROM enriched
    GROUP BY operador_norm
  ),
  riesgos_por_op AS (
    SELECT operador_norm,
      jsonb_agg(
        jsonb_build_object(
          'id', id, 'expediente', expediente, 'cliente_nombre', cliente_nombre,
          'operador', operador_norm, 'estadoReal', estado_real,
          'nivelRiesgo', riesgo, 'eta', eta,
          'diasEnPuerto', dias_en_puerto, 'profit', profit
        )
        ORDER BY CASE riesgo WHEN 'critico' THEN 0 WHEN 'en_puerto' THEN 1 WHEN 'por_arribar' THEN 2 ELSE 3 END
      ) AS cargas
    FROM enriched
    WHERE es_activo AND riesgo != 'ok'
    GROUP BY operador_norm
  ),
  clientes_por_op AS (
    SELECT operador_norm,
      jsonb_agg(
        jsonb_build_object(
          'nombre', cliente_nombre,
          'cantidad', total,
          'desgloseEstados', jsonb_build_object(
            'Confirmado', conf, 'En Tránsito', trans,
            'Llegada', llegada, 'En Proceso', proceso, 'Cerrado', cerrado
          )
        ) ORDER BY total DESC
      ) AS clientes
    FROM (
      SELECT
        operador_norm, cliente_nombre,
        count(*) AS total,
        count(*) FILTER (WHERE estado_real = 'Confirmado') AS conf,
        count(*) FILTER (WHERE estado_real = 'En Tránsito') AS trans,
        count(*) FILTER (WHERE estado_real = 'Arribo') AS llegada,
        count(*) FILTER (WHERE estado_real IN ('En Aduana','Entregado')) AS proceso,
        count(*) FILTER (WHERE estado_real IN ('EIR','Por liquidar','Cerrado')) AS cerrado
      FROM enriched
      WHERE es_activo OR estado_real IN ('EIR','Por liquidar','Cerrado')
      GROUP BY operador_norm, cliente_nombre
    ) sub
    GROUP BY operador_norm
  ),
  historico_por_op AS (
    SELECT operador_norm,
      jsonb_agg(
        jsonb_build_object('mes', label, 'creados', creados, 'llegados', llegados)
        ORDER BY n DESC
      ) AS historico
    FROM (
      SELECT e.operador_norm, m.n, m.label,
        count(*) FILTER (
          WHERE COALESCE(e.etd, e.created_at::date) BETWEEN m.inicio AND m.fin
        ) AS creados,
        count(*) FILTER (
          WHERE COALESCE(
            e.fecha_llegada_real,
            CASE WHEN e.estado_real IN ('Entregado','EIR','Por liquidar','Cerrado') THEN e.eta END
          ) BETWEEN m.inicio AND m.fin
        ) AS llegados
      FROM enriched e CROSS JOIN meses m
      GROUP BY e.operador_norm, m.n, m.label
    ) sub
    GROUP BY operador_norm
  ),
  -- NUEVO: detalle de embarques por (operador, estado_ui), con tope por estado
  embarques_ranked AS (
    SELECT
      operador_norm, estado_ui, id, expediente, cliente_nombre,
      modo, tipo, origen_txt, destino_txt, etd, eta, estado_real,
      dias_en_puerto, fecha_llegada_real,
      CASE WHEN estado_real = 'En Tránsito' AND eta IS NOT NULL THEN (eta - v_hoy) ELSE NULL END AS dias_para_eta,
      ROW_NUMBER() OVER (
        PARTITION BY operador_norm, estado_ui
        ORDER BY
          CASE WHEN estado_ui = 'Cerrado' THEN COALESCE(fecha_llegada_real, eta) END DESC NULLS LAST,
          CASE WHEN estado_ui <> 'Cerrado' THEN eta END ASC NULLS LAST,
          expediente ASC
      ) AS rn,
      COUNT(*) OVER (PARTITION BY operador_norm, estado_ui) AS total_estado
    FROM enriched
    WHERE estado_ui IS NOT NULL
  ),
  embarques_filtrados AS (
    SELECT * FROM embarques_ranked
    WHERE (estado_ui = 'Cerrado' AND rn <= 50) OR (estado_ui <> 'Cerrado' AND rn <= 200)
  ),
  embarques_por_estado AS (
    SELECT
      operador_norm,
      jsonb_object_agg(estado_ui, payload) AS embarques_por_estado
    FROM (
      SELECT
        operador_norm, estado_ui,
        jsonb_build_object(
          'total', max(total_estado),
          'truncated', max(total_estado) > count(*),
          'items', jsonb_agg(
            jsonb_build_object(
              'id', id,
              'expediente', expediente,
              'clienteNombre', cliente_nombre,
              'modo', modo,
              'tipo', tipo,
              'origen', origen_txt,
              'destino', destino_txt,
              'etd', etd,
              'eta', eta,
              'estadoReal', estado_real,
              'diasEnPuerto', dias_en_puerto,
              'diasParaEta', dias_para_eta
            ) ORDER BY rn
          )
        ) AS payload
      FROM embarques_filtrados
      GROUP BY operador_norm, estado_ui
    ) sub
    GROUP BY operador_norm
  ),
  operadores_full AS (
    SELECT
      jsonb_agg(
        jsonb_build_object(
          'nombre', po.nombre,
          'cargasActivas', po.cargas_activas,
          'contenedores', po.contenedores,
          'cargasEsteMes', po.este_mes,
          'profit', po.profit,
          'demoras', po.demoras,
          'criticos', po.criticos,
          'enPuerto', po.en_puerto,
          'porArribar', po.por_arribar,
          'desgloseEstados', jsonb_build_object(
            'Confirmado', po.conf, 'En Tránsito', po.trans,
            'Llegada', po.llegada, 'En Proceso', po.proceso, 'Cerrado', po.cerrado
          ),
          'clientesDesglose', COALESCE(cpo.clientes, '[]'::jsonb),
          'cargasEnRiesgo', COALESCE(rpo.cargas, '[]'::jsonb),
          'historico', COALESCE(hpo.historico, '[]'::jsonb),
          'embarquesPorEstado', COALESCE(epe.embarques_por_estado, '{}'::jsonb)
        ) ORDER BY po.profit DESC
      ) AS val
    FROM por_operador po
    LEFT JOIN clientes_por_op cpo ON cpo.operador_norm = po.nombre
    LEFT JOIN riesgos_por_op rpo ON rpo.operador_norm = po.nombre
    LEFT JOIN historico_por_op hpo ON hpo.operador_norm = po.nombre
    LEFT JOIN embarques_por_estado epe ON epe.operador_norm = po.nombre
  ),
  global AS (
    SELECT jsonb_build_object(
      'totalActivas', count(*) FILTER (WHERE es_activo),
      'totalContenedores', COALESCE(sum(teu) FILTER (WHERE es_activo), 0),
      'totalContenedoresFisicos', COALESCE(sum(contenedores_fisicos) FILTER (WHERE es_activo), 0),
      'totalEsteMes', count(*) FILTER (
        WHERE COALESCE(etd, created_at::date) >= date_trunc('month', v_hoy)::date
          AND COALESCE(etd, created_at::date) <= (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date
      ),
      'totalProfit', COALESCE(sum(profit), 0),
      'totalDemoras', count(*) FILTER (
        WHERE estado_real = 'Arribo' AND eta IS NOT NULL AND (v_hoy - eta) > v_dias_libres
      ),
      'totalCriticos', count(*) FILTER (WHERE es_activo AND riesgo = 'critico'),
      'totalEnPuerto', count(*) FILTER (WHERE es_activo AND riesgo = 'en_puerto'),
      'totalPorArribar', count(*) FILTER (WHERE es_activo AND riesgo = 'por_arribar'),
      'activasHoy', count(*) FILTER (WHERE es_activo),
      'maxContenedores', v_max_contenedores
    ) AS val
    FROM enriched
  ),
  historico_global AS (
    SELECT jsonb_agg(
      jsonb_build_object('mes', label, 'creadas', creadas, 'llegadas', llegadas)
      ORDER BY n DESC
    ) AS val
    FROM (
      SELECT m.n, m.label,
        count(*) FILTER (
          WHERE COALESCE(e.etd, e.created_at::date) BETWEEN m.inicio AND m.fin
        ) AS creadas,
        count(*) FILTER (
          WHERE COALESCE(
            e.fecha_llegada_real,
            CASE WHEN e.estado_real IN ('Entregado','EIR','Por liquidar','Cerrado') THEN e.eta END
          ) BETWEEN m.inicio AND m.fin
        ) AS llegadas
      FROM meses m LEFT JOIN enriched e ON true
      GROUP BY m.n, m.label
    ) sub
  ),
  meses_labels AS (
    SELECT jsonb_agg(label ORDER BY n DESC) AS val FROM meses
  )
  SELECT jsonb_build_object(
    'operadores', COALESCE(operadores_full.val, '[]'::jsonb),
    'global', global.val,
    'historicoGlobal', COALESCE(historico_global.val, '[]'::jsonb),
    'mesesLabels', meses_labels.val
  ) INTO result
  FROM operadores_full, global, historico_global, meses_labels;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.operaciones_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.operaciones_stats() TO authenticated, service_role;
