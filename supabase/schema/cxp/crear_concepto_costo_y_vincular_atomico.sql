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
