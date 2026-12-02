-- Fase 2: Herencia de proveedor_id desde tarifa, reconciliación CxP sin duplicar en P&L y sync de embarque_id

-- Fuente canónica de public._crear_embarque_replicar_conceptos
-- Helper privado (Bloque 3.2 · god-function split) usado por
-- crear_embarque_borrador_core para replicar cotizacion_costos y
-- conceptos_venta en el embarque recién creado.
-- Regenerada 1:1 desde la definición vigente (migración 20260912000100:
-- prorrateo por resto mayor, sin importes negativos).
-- v13.823.357 · Auditoría YAGNI P1 #2 y P2 #6/#7:
--   #2 Idempotencia POR CONJUNTO: si un intento previo dejó sólo costos o sólo
--      ventas, el reintento completa el conjunto faltante.
--   #6 Cantidad/precio no positivos se rechazan (antes cantidad 0 pasaba a 1).
--   #7 Moneda distinta de MXN/USD se rechaza (antes caía a MXN en silencio).
-- B19 (v13.823.379): la tasa de IVA de cada línea sigue la regla canónica del
--   cliente (`resolverTasaConcepto`): tasa explícita manda, `aplica_iva = true`
--   sin tasa usa la tasa general 0.16 y `aplica_iva = false` queda en 0.
-- Ver supabase/schema/README.md.

CREATE OR REPLACE FUNCTION public._crear_embarque_replicar_conceptos(p_cotizacion_id uuid, p_embarque_id uuid, p_org uuid, p_target_ids uuid[], p_conceptos_venta jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_costo public.cotizacion_costos%ROWTYPE;
  v_cid   uuid;
  v_venta jsonb;
  v_cant  numeric;
  v_total numeric;
  v_pu    numeric;
  v_tasa  numeric;
  v_tasa_json numeric;
  v_aplica boolean;
  v_base  numeric;
  v_n     integer;
  v_parte numeric;
  v_cent  bigint;
  v_piso  bigint;
  v_resto bigint;
  v_signo integer;
  v_i     integer;
  v_prov_nombre text;
  v_prov_id uuid;
  v_cot_tarifa_id uuid;
  v_tarifa_prov_nombre text;
  v_moneda text;
  v_tiene_costos boolean;
  v_tiene_ventas boolean;
BEGIN
  -- Idempotencia POR CONJUNTO: un reintento tras una falla parcial completa
  -- sólo el conjunto que falta (antes cualquiera de los dos abortaba todo).
  v_tiene_costos := EXISTS (
    SELECT 1 FROM public.conceptos_costo
    WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
  );
  v_tiene_ventas := EXISTS (
    SELECT 1 FROM public.conceptos_venta
    WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
  );
  IF v_tiene_costos AND v_tiene_ventas THEN
    RETURN;
  END IF;

  v_n := COALESCE(array_length(p_target_ids, 1), 0);
  SELECT c.tarifa_id INTO v_cot_tarifa_id
    FROM public.cotizaciones c
   WHERE c.id = p_cotizacion_id;

  IF NOT v_tiene_costos THEN
  FOR v_costo IN
    SELECT * FROM public.cotizacion_costos
    WHERE cotizacion_id = p_cotizacion_id AND deleted_at IS NULL
  LOOP
    v_moneda := upper(btrim(COALESCE(v_costo.moneda, 'MXN')));
    IF v_moneda NOT IN ('MXN', 'USD') THEN
      RAISE EXCEPTION 'LC_COT_MONEDA_NO_SOPORTADA: el costo "%" está en % y sólo MXN y USD están habilitados', v_costo.concepto, v_moneda
        USING ERRCODE = 'P0001';
    END IF;
    v_base := ROUND(COALESCE(v_costo.costo_total, v_costo.costo_unitario * v_costo.cantidad, 0), 2);
    v_prov_nombre := COALESCE(btrim(v_costo.proveedor), '');
    v_prov_id := public._resolver_proveedor_por_nombre(p_org, v_prov_nombre);
    IF v_prov_id IS NULL AND v_prov_nombre <> '' THEN
      SELECT a.proveedor_id INTO v_prov_id
        FROM public.proveedor_alias a
       WHERE a.organization_id = p_org
         AND upper(btrim(a.alias_normalizado)) = upper(v_prov_nombre)
       LIMIT 1;
    END IF;
    IF v_prov_id IS NULL
       AND (v_costo.costeo_tarifa_id IS NOT NULL OR (v_prov_nombre = '' AND v_cot_tarifa_id IS NOT NULL)) THEN
      SELECT p.id, p.nombre
        INTO v_prov_id, v_tarifa_prov_nombre
        FROM public.costeo_tarifas t
        JOIN public.costeo_agentes ag
          ON ag.id = t.agente_id
         AND ag.organization_id = p_org
        JOIN public.proveedores p
          ON p.id = ag.proveedor_id
         AND p.organization_id = p_org
         AND p.deleted_at IS NULL
       WHERE t.id = COALESCE(v_costo.costeo_tarifa_id, v_cot_tarifa_id)
         AND t.organization_id = p_org
       LIMIT 1;
      IF v_prov_id IS NOT NULL AND v_prov_nombre = '' THEN
        v_prov_nombre := COALESCE(btrim(v_tarifa_prov_nombre), '');
      END IF;
    END IF;

    IF COALESCE(v_costo.unidad_medida, 'Contenedor') = 'BL' OR v_n = 0 THEN
      INSERT INTO public.conceptos_costo (embarque_id, contenedor_id, concepto, monto, moneda, proveedor_nombre, proveedor_id, organization_id, origen, cotizacion_costo_origen_id)
      VALUES (p_embarque_id, NULL, v_costo.concepto, v_base,
              CASE WHEN v_moneda = 'USD' THEN 'USD'::moneda ELSE 'MXN'::moneda END,
              v_prov_nombre, v_prov_id, p_org, 'cotizacion', v_costo.id);
    ELSE
      -- Prorrateo sin importes negativos (método del resto mayor en centavos):
      -- el piso se reparte a todos y los primeros `v_resto` contenedores
      -- reciben un centavo extra. La suma cuadra exacta y ninguna parte queda
      -- con signo contrario al total (antes 0.02 entre 4 daba 0.01/0.01/0.01/-0.01).
      v_signo := CASE WHEN v_base < 0 THEN -1 ELSE 1 END;
      v_cent  := ROUND(ABS(v_base) * 100)::bigint;
      v_piso  := v_cent / v_n::bigint;
      v_resto := v_cent - v_piso * v_n::bigint;
      v_i     := 0;
      FOREACH v_cid IN ARRAY p_target_ids LOOP
        v_i := v_i + 1;
        v_parte := ROUND(v_signo * (v_piso + CASE WHEN v_i <= v_resto THEN 1 ELSE 0 END)::numeric / 100, 2);
        INSERT INTO public.conceptos_costo (embarque_id, contenedor_id, concepto, monto, moneda, proveedor_nombre, proveedor_id, organization_id, origen, cotizacion_costo_origen_id)
        VALUES (p_embarque_id, v_cid, v_costo.concepto, v_parte,
                CASE WHEN v_moneda = 'USD' THEN 'USD'::moneda ELSE 'MXN'::moneda END,
                v_prov_nombre, v_prov_id, p_org, 'cotizacion', v_costo.id);
      END LOOP;
    END IF;
  END LOOP;
  END IF;

  IF NOT v_tiene_ventas AND jsonb_typeof(p_conceptos_venta) = 'array' THEN
    FOR v_venta IN SELECT * FROM jsonb_array_elements(p_conceptos_venta) LOOP
      IF COALESCE(trim(v_venta->>'descripcion'), '') <> '' THEN
        v_moneda := upper(btrim(COALESCE(v_venta->>'moneda', 'MXN')));
        IF v_moneda NOT IN ('MXN', 'USD') THEN
          RAISE EXCEPTION 'LC_COT_MONEDA_NO_SOPORTADA: el concepto de venta "%" está en % y sólo MXN y USD están habilitados', v_venta->>'descripcion', v_moneda
            USING ERRCODE = 'P0001';
        END IF;
        -- Cantidad ausente = 1 (renglón legacy); cantidad 0 o negativa se
        -- rechaza en lugar de reescribirse a 1 en silencio.
        v_cant := COALESCE(NULLIF(v_venta->>'cantidad', '')::numeric, 1);
        v_pu   := COALESCE(NULLIF(v_venta->>'precio_unitario', '')::numeric, 0);
        -- B19: misma regla canónica que el cliente (`resolverTasaConcepto`):
        --   1) tasa explícita (incluye 0) manda;
        --   2) sin tasa y aplica_iva = true ⇒ tasa general 0.16 (la misma
        --      constante que usa la conversión proforma → factura);
        --   3) aplica_iva = false ⇒ tasa 0 (la columna es NOT NULL).
        -- Antes una línea legacy con aplica_iva = true y sin tasa se replicaba
        -- con tasa 0 y el embarque perdía el IVA que mostraba la cotización.
        v_tasa_json := NULLIF(v_venta->>'tasa_iva_aplicada', '')::numeric;
        v_aplica := COALESCE((v_venta->>'aplica_iva')::boolean, COALESCE(v_tasa_json, 0) > 0);
        IF NOT v_aplica THEN
          v_tasa := 0;
        ELSIF v_tasa_json IS NOT NULL THEN
          v_tasa := GREATEST(v_tasa_json, 0);
        ELSE
          v_tasa := 0.16;
        END IF;

        -- C-1: la base gravable se DERIVA del unitario capturado. Fallback sólo
        -- si no hay unitario: se desinfla el `total` (que viene con IVA).
        IF v_pu = 0 AND v_cant > 0 THEN
          v_total := ROUND(COALESCE((v_venta->>'total')::numeric, 0) / (1 + v_tasa), 2);
          v_pu    := ROUND(v_total / v_cant, 6);
        END IF;

        IF v_cant <= 0 OR v_pu <= 0 THEN
          RAISE EXCEPTION 'LC_COT_VENTA_IMPORTE_INVALIDO: el concepto de venta "%" tiene cantidad o precio menor o igual a cero', v_venta->>'descripcion'
            USING ERRCODE = 'P0001';
        END IF;

        v_total := ROUND(v_cant * v_pu, 2);

        INSERT INTO public.conceptos_venta (
          embarque_id, descripcion, cantidad, precio_unitario, moneda,
          aplica_iva, tasa_iva_aplicada, total, organization_id, tipo_iva, origen, cotizacion_concepto_origen_id, evaluacion_fiscal
        )
        VALUES (
          p_embarque_id, v_venta->>'descripcion', v_cant, v_pu,
          CASE WHEN v_moneda = 'USD' THEN 'USD'::moneda ELSE 'MXN'::moneda END,
          v_aplica,
          v_tasa,
          v_total, p_org, v_venta->>'tipo_iva',
          CASE WHEN v_venta->'evaluacion_fiscal' IS NOT NULL THEN 'cotizacion' ELSE 'manual' END,
          CASE WHEN v_venta->'evaluacion_fiscal' IS NOT NULL THEN v_venta->>'id' END, v_venta->'evaluacion_fiscal'
        );
      END IF;
    END LOOP;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public._crear_embarque_replicar_conceptos(uuid, uuid, uuid, uuid[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._crear_embarque_replicar_conceptos(uuid, uuid, uuid, uuid[], jsonb) TO service_role;

-- Fuente canónica. Espejo 1:1 de la migración correspondiente.
-- Al modificar: edita ESTE archivo y genera la migración con el mismo cuerpo.
--
-- DEFECTO 5 (P1): el flujo de "sugerir embarque" hacía dos inserts
-- independientes (conceptos_costo → proveedor_facturas_conceptos). Si el
-- segundo fallaba quedaba un concepto "Pagado" fantasma sin factura ligada,
-- y reintentar duplicaba el concepto. Esta RPC crea ambos registros en una
-- sola transacción e implementa idempotencia vía client_request_id.

ALTER TABLE public.conceptos_costo
  ADD COLUMN IF NOT EXISTS client_request_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS conceptos_costo_client_request_id_key
  ON public.conceptos_costo (client_request_id)
  WHERE (client_request_id IS NOT NULL);

CREATE OR REPLACE FUNCTION public.crear_concepto_costo_y_vincular_atomico(
  p_factura_id uuid,
  p_embarque_id uuid,
  p_proveedor_id uuid,
  p_proveedor_nombre text,
  p_concepto text,
  p_monto numeric,
  p_moneda text,
  p_folio text,
  p_fecha_emision date,
  p_client_request_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid          uuid := auth.uid();
  v_org_factura  uuid;
  v_org_embarque uuid;
  v_rol          public.app_role;
  v_concepto_id  uuid;
  v_pfc_id       uuid;
  v_cur_pfc_id   uuid;
  v_est          RECORD;
  v_restante     numeric := COALESCE(p_monto, 0);
  v_aplicar      numeric;
  v_origen_nuevo text := 'manual';
  c_permitidos   public.app_role[] := ARRAY[
    'admin', 'super_admin', 'admin_org', 'contador', 'auxiliar_contable', 'tesorero'
  ]::public.app_role[];
BEGIN
  -- Idempotencia: si ya se procesó este client_request_id, devolvemos lo
  -- creado (nunca fallamos con 23505 en un reintento legítimo).
  IF p_client_request_id IS NOT NULL THEN
    SELECT id INTO v_concepto_id
      FROM public.conceptos_costo
     WHERE client_request_id = p_client_request_id
       AND deleted_at IS NULL;
    IF v_concepto_id IS NOT NULL THEN
      SELECT id INTO v_pfc_id
        FROM public.proveedor_facturas_conceptos
       WHERE concepto_costo_id = v_concepto_id
       LIMIT 1;
      RETURN jsonb_build_object(
        'concepto_id', v_concepto_id, 'pfc_id', v_pfc_id, 'reintento', true
      );
    END IF;
  END IF;

  SELECT organization_id INTO v_org_factura
    FROM public.proveedor_facturas
   WHERE id = p_factura_id AND deleted_at IS NULL;
  IF v_org_factura IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_FACTURA_NO_EXISTE: la factura de proveedor no existe o fue eliminada'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT organization_id INTO v_org_embarque
    FROM public.embarques
   WHERE id = p_embarque_id AND deleted_at IS NULL;
  IF v_org_embarque IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_EMBARQUE_NO_EXISTE: el embarque no existe o fue eliminado'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_org_factura IS DISTINCT FROM v_org_embarque THEN
    RAISE EXCEPTION 'LC_CXP_ORG_MISMATCH: la factura y el embarque pertenecen a organizaciones distintas'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_uid IS NOT NULL AND auth.role() <> 'service_role' THEN
    v_rol := public.rol_efectivo(v_uid, v_org_factura);
    IF NOT (v_rol = ANY (c_permitidos)
            OR public.has_role(v_uid, 'admin'::app_role)
            OR public.has_role(v_uid, 'super_admin'::app_role)
            OR public.has_role(v_uid, 'admin_org'::app_role)
            OR public.has_role(v_uid, 'contador'::app_role)
            OR public.has_role(v_uid, 'auxiliar_contable'::app_role)
            OR public.has_role(v_uid, 'tesorero'::app_role)) THEN
      RAISE EXCEPTION 'LC_CXP_ROL_NO_AUTORIZADO: tu rol no puede vincular costos de factura de proveedor'
        USING ERRCODE = '42501';
    END IF;
    IF v_org_factura IS DISTINCT FROM public.current_user_org_id()
       AND NOT public.has_role(v_uid, 'super_admin'::app_role) THEN
      RAISE EXCEPTION 'LC_CXP_ORG_MISMATCH: la factura pertenece a otra organización'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- F2: Reconcilia contra costos estimados pendientes del mismo proveedor y
  -- moneda en el embarque antes de crear un renglón nuevo (evita duplicar en P&L).
  IF v_restante > 0 AND p_proveedor_id IS NOT NULL THEN
    FOR v_est IN
      SELECT cc.id, cc.concepto, cc.monto
        FROM public.conceptos_costo cc
       WHERE cc.embarque_id = p_embarque_id
         AND cc.organization_id = v_org_factura
         AND cc.deleted_at IS NULL
         AND cc.proveedor_id = p_proveedor_id
         AND cc.moneda = p_moneda::moneda
         AND cc.estado_liquidacion = 'Pendiente'::estado_liquidacion
         AND COALESCE(cc.origen, '') <> 'ajuste_factura_proveedor'
         AND cc.monto > 0
         AND NOT EXISTS (
           SELECT 1
             FROM public.proveedor_facturas_conceptos pfc
             JOIN public.proveedor_facturas pf ON pf.id = pfc.proveedor_factura_id
            WHERE pfc.concepto_costo_id = cc.id
              AND pf.deleted_at IS NULL
              AND pf.estado::text <> 'Cancelada'
              AND pfc.monto > 0
         )
       ORDER BY cc.created_at ASC, cc.id ASC
       FOR UPDATE OF cc
    LOOP
      EXIT WHEN v_restante <= 0;
      v_aplicar := LEAST(v_restante, v_est.monto);
      INSERT INTO public.proveedor_facturas_conceptos (
        proveedor_factura_id, organization_id, concepto_costo_id, descripcion,
        cantidad, monto
      ) VALUES (
        p_factura_id, v_org_factura, v_est.id,
        COALESCE(NULLIF(btrim(v_est.concepto), ''), p_concepto),
        1, v_aplicar
      )
      RETURNING id INTO v_cur_pfc_id;
      IF v_concepto_id IS NULL THEN
        v_concepto_id := v_est.id;
        v_pfc_id := v_cur_pfc_id;
      END IF;
      v_restante := round(v_restante - v_aplicar, 2);
    END LOOP;
  END IF;

  IF v_concepto_id IS NOT NULL AND v_restante <= 0 THEN
    IF p_client_request_id IS NOT NULL THEN
      BEGIN
        UPDATE public.conceptos_costo
           SET client_request_id = p_client_request_id
         WHERE id = v_concepto_id
           AND client_request_id IS NULL;
      EXCEPTION WHEN unique_violation THEN
        NULL;
      END;
    END IF;
  ELSE
    IF v_concepto_id IS NOT NULL THEN
      v_origen_nuevo := 'ajuste_factura_proveedor';
    END IF;
    BEGIN
      INSERT INTO public.conceptos_costo (
        embarque_id, organization_id, proveedor_id, proveedor_nombre, concepto,
        monto, moneda, estado_liquidacion, fecha_pago, referencia_pago,
        origen, client_request_id
      ) VALUES (
        p_embarque_id, v_org_factura, p_proveedor_id, p_proveedor_nombre, p_concepto,
        v_restante, p_moneda::moneda, 'Pagado'::estado_liquidacion, p_fecha_emision, p_folio,
        v_origen_nuevo, p_client_request_id
      )
      RETURNING id INTO v_cur_pfc_id;
    EXCEPTION WHEN unique_violation THEN
      -- Carrera con otro submit de la misma llave: reutiliza lo ya creado.
      SELECT id INTO v_concepto_id
        FROM public.conceptos_costo
       WHERE client_request_id = p_client_request_id AND deleted_at IS NULL;
      IF v_concepto_id IS NULL THEN RAISE; END IF;
      SELECT id INTO v_pfc_id
        FROM public.proveedor_facturas_conceptos
       WHERE concepto_costo_id = v_concepto_id
       LIMIT 1;
      RETURN jsonb_build_object(
        'concepto_id', v_concepto_id, 'pfc_id', v_pfc_id, 'reintento', true
      );
    END;

    INSERT INTO public.proveedor_facturas_conceptos (
      proveedor_factura_id, organization_id, concepto_costo_id, descripcion,
      cantidad, monto
    ) VALUES (
      p_factura_id, v_org_factura, v_cur_pfc_id, p_concepto, 1, v_restante
    )
    RETURNING id INTO v_pfc_id;

    IF v_concepto_id IS NULL THEN
      v_concepto_id := v_cur_pfc_id;
    END IF;
  END IF;

  UPDATE public.proveedor_facturas pf
     SET embarque_id = p_embarque_id
   WHERE pf.id = p_factura_id
     AND pf.embarque_id IS NULL
     AND NOT EXISTS (
       SELECT 1
         FROM public.proveedor_facturas_conceptos pfc
         JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id AND cc.deleted_at IS NULL
        WHERE pfc.proveedor_factura_id = pf.id
          AND pfc.monto > 0
          AND cc.embarque_id IS DISTINCT FROM p_embarque_id
     );

  RETURN jsonb_build_object(
    'concepto_id', v_concepto_id, 'pfc_id', v_pfc_id, 'reintento', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.crear_concepto_costo_y_vincular_atomico(
  uuid, uuid, uuid, text, text, numeric, text, text, date, uuid
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crear_concepto_costo_y_vincular_atomico(
  uuid, uuid, uuid, text, text, numeric, text, text, date, uuid
) TO authenticated;

-- Auto-poblar proveedor_facturas.embarque_id cuando todos los conceptos vinculados pertenecen al mismo embarque
CREATE OR REPLACE FUNCTION public._trg_pfc_sync_factura_embarque()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fac_id uuid;
  v_embarque_ids uuid[];
BEGIN
  FOR v_fac_id IN
    SELECT DISTINCT proveedor_factura_id
      FROM new_rows
     WHERE concepto_costo_id IS NOT NULL
       AND COALESCE(monto, 0) > 0
  LOOP
    SELECT array_agg(DISTINCT cc.embarque_id)
      INTO v_embarque_ids
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc
        ON cc.id = pfc.concepto_costo_id
       AND cc.deleted_at IS NULL
     WHERE pfc.proveedor_factura_id = v_fac_id
       AND pfc.monto > 0;

    IF array_length(v_embarque_ids, 1) = 1 THEN
      UPDATE public.proveedor_facturas
         SET embarque_id = v_embarque_ids[1]
       WHERE id = v_fac_id
         AND embarque_id IS NULL;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public._trg_pfc_sync_factura_embarque() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._trg_pfc_sync_factura_embarque() TO service_role;

DROP TRIGGER IF EXISTS trg_pfc_sync_factura_embarque_ins ON public.proveedor_facturas_conceptos;
CREATE TRIGGER trg_pfc_sync_factura_embarque_ins
AFTER INSERT ON public.proveedor_facturas_conceptos
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public._trg_pfc_sync_factura_embarque();

DROP TRIGGER IF EXISTS trg_pfc_sync_factura_embarque_upd ON public.proveedor_facturas_conceptos;
CREATE TRIGGER trg_pfc_sync_factura_embarque_upd
AFTER UPDATE ON public.proveedor_facturas_conceptos
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public._trg_pfc_sync_factura_embarque();
