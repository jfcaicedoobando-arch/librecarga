-- Decisión de negocio 2026-12-29: un pago a proveedor puede registrarse con fecha
-- anterior a la emisión de la factura. Se conserva la prohibición de fechas
-- futuras y el resto de las validaciones (saldo, moneda, cuenta, periodo cerrado).
CREATE OR REPLACE FUNCTION public.guard_pago_proveedor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  v_fact_moneda public.moneda;
  v_fact_tc     numeric;
  v_fact_total  numeric;
  v_fact_estado public.estado_proveedor_factura;
  v_fact_deleted timestamptz;
  v_fact_emision date;
  v_hoy_mx date := public.fecha_negocio_mx();
  v_ncs         numeric;
  v_pagos       numeric;
  v_saldo       numeric;
  v_solo_metadatos boolean := false;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_solo_metadatos := (
      NEW.proveedor_factura_id IS NOT DISTINCT FROM OLD.proveedor_factura_id
      AND NEW.monto IS NOT DISTINCT FROM OLD.monto
      AND NEW.moneda IS NOT DISTINCT FROM OLD.moneda
      AND NEW.tipo_cambio_usd IS NOT DISTINCT FROM OLD.tipo_cambio_usd
      -- D4: la fecha NO es metadato; cambiarla vuelve a pasar por las
      -- validaciones de abajo.
      AND NEW.fecha_pago IS NOT DISTINCT FROM OLD.fecha_pago
      AND OLD.deleted_at IS NULL
    );
    IF v_solo_metadatos THEN
      RETURN NEW;
    END IF;
  END IF;
  -- D4: fecha requerida y nunca futura (fecha de negocio México).
  IF NEW.fecha_pago IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_INVALIDA: captura la fecha del pago'
      USING ERRCODE = '22023';
  END IF;
  IF NEW.fecha_pago > v_hoy_mx THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_FUTURA: la fecha del pago (%) no puede ser futura', NEW.fecha_pago
      USING ERRCODE = '22023';
  END IF;
  SELECT moneda, tipo_cambio_usd, COALESCE(total,0), estado, deleted_at, fecha_emision
    INTO v_fact_moneda, v_fact_tc, v_fact_total, v_fact_estado, v_fact_deleted, v_fact_emision
    FROM public.proveedor_facturas
    WHERE id = NEW.proveedor_factura_id
    FOR UPDATE;
  IF v_fact_moneda IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_PROV_NO_ENCONTRADA: factura % no existe', NEW.proveedor_factura_id
      USING ERRCODE = 'P0002';
  END IF;
  IF v_fact_estado = 'Cancelada'::public.estado_proveedor_factura
     OR v_fact_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'LC_PAGO_PROV_FACTURA_NO_VIVA: la factura de proveedor está % y no admite pagos',
      CASE WHEN v_fact_deleted IS NOT NULL THEN 'en la papelera' ELSE 'Cancelada' END
      USING ERRCODE = '23514';
  END IF;
  -- MNY P1.3: una APLICACIÓN DE ANTICIPO se valúa con la paridad DOF del día
  -- de la aplicación (contrato documentado en docs/flujo-anticipos-proveedor.md).
  -- Antes se derivaba con el TC histórico de la factura y el importe aplicado no
  -- coincidía con lo que la RPC calculaba y bitacoreaba. Los pagos DIRECTOS
  -- siguen exigiendo captura MXN<->USD (ruta histórica intacta).
  IF COALESCE(NEW.es_anticipo_aplicado, false)
     AND NEW.moneda IS DISTINCT FROM v_fact_moneda THEN
    NEW.monto_en_moneda_factura := public.convertir_monto_dof(
      NEW.monto, NEW.moneda::text, v_fact_moneda::text,
      COALESCE(NEW.fecha_pago, v_hoy_mx));
  ELSE
    NEW.monto_en_moneda_factura := public.convertir_monto_pago_a_factura(
      NEW.monto, NEW.moneda, NEW.tipo_cambio_usd, v_fact_moneda, v_fact_tc);
  END IF;
  IF NEW.moneda = 'MXN'::public.moneda
     AND v_fact_moneda = 'USD'::public.moneda
     AND NEW.tipo_cambio_usd IS NOT NULL AND NEW.tipo_cambio_usd > 0
     AND v_fact_tc IS NOT NULL AND v_fact_tc > 0 THEN
    NEW.diferencia_cambiaria_mxn :=
      ROUND(NEW.monto_en_moneda_factura * (NEW.tipo_cambio_usd - v_fact_tc), 2);
  ELSIF NEW.moneda = 'USD'::public.moneda
     AND v_fact_moneda = 'MXN'::public.moneda
     AND NEW.tipo_cambio_usd IS NOT NULL AND NEW.tipo_cambio_usd > 0
     AND v_fact_tc IS NOT NULL AND v_fact_tc > 0 THEN
    NEW.diferencia_cambiaria_mxn :=
      ROUND(NEW.monto * (NEW.tipo_cambio_usd - v_fact_tc), 2);
  ELSE
    NEW.diferencia_cambiaria_mxn := NULL;
  END IF;
  -- F4: misma conversión canónica que la vista v_proveedor_facturas_saldo.
  SELECT COALESCE(SUM(
           public.monto_pago_en_moneda_factura(
             nc.monto, nc.moneda::text, nc.tipo_cambio, v_fact_moneda::text)), 0)
    INTO v_ncs
    FROM public.proveedor_notas_credito nc
   WHERE nc.proveedor_factura_id = NEW.proveedor_factura_id
     AND nc.deleted_at IS NULL
     AND nc.estado::text = 'Aplicada';
  SELECT COALESCE(SUM(monto_en_moneda_factura),0) INTO v_pagos
    FROM public.pagos_proveedor
   WHERE proveedor_factura_id = NEW.proveedor_factura_id
     AND deleted_at IS NULL
     AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);
  v_saldo := v_fact_total - v_ncs - v_pagos;
  IF COALESCE(NEW.monto_en_moneda_factura,0) > v_saldo + 0.005 THEN
    RAISE EXCEPTION
      'LC_PAGO_EXCEDE_SALDO: pago % excede el saldo disponible % de la factura de proveedor',
      round(COALESCE(NEW.monto_en_moneda_factura,0),2), round(v_saldo,2)
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.registrar_pago_proveedor_atomico(p_factura_id uuid, p_fecha_pago date, p_monto numeric, p_moneda text, p_metodo_pago text, p_referencia text DEFAULT ''::text, p_cuenta_bancaria_id uuid DEFAULT NULL::uuid, p_notas text DEFAULT ''::text, p_tipo_cambio_usd numeric DEFAULT NULL::numeric, p_diferencia_cambiaria_mxn numeric DEFAULT NULL::numeric, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $$
DECLARE
  v_org        uuid;
  v_emision    date;
  v_hoy_mx     date := public.fecha_negocio_mx();
  v_pago_id    uuid;
  v_mov_id     uuid;
  -- Los reintentos idénticos retornan antes del alta.
  v_cta_org    uuid;
  v_cta_mon    text;
  v_cta_activa boolean;
  v_cargo      numeric;
  v_saldo_cta  numeric;
BEGIN
  IF lower(btrim(p_metodo_pago)) IN ('efectivo','01') THEN
    p_cuenta_bancaria_id := NULL;
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('cxp-pago:' || p_client_request_id::text, 0));
    SELECT id INTO v_pago_id FROM public.pagos_proveedor
     WHERE client_request_id = p_client_request_id AND deleted_at IS NULL;
    IF v_pago_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.pagos_proveedor p
        WHERE p.id = v_pago_id AND p.organization_id = public.org_scope()
          AND ROW(p.proveedor_factura_id, p.fecha_pago, p.monto, p.moneda::text,
                  p.metodo_pago, p.referencia, p.cuenta_bancaria_id, p.notas,
                  p.tipo_cambio_usd, p.diferencia_cambiaria_mxn)
          IS NOT DISTINCT FROM
              ROW(p_factura_id, p_fecha_pago, p_monto, p_moneda, p_metodo_pago,
                  coalesce(p_referencia,''), p_cuenta_bancaria_id, coalesce(p_notas,''),
                  nullif(p_tipo_cambio_usd,0), p_diferencia_cambiaria_mxn)
      ) THEN
        RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: La solicitud ya registró un pago diferente.';
      END IF;
      -- Reintento del mismo submit: devolvemos el pago ya creado y
      -- aseguramos (reparamos) su movimiento bancario. Nunca 23505.
      v_mov_id := public._asegurar_movimiento_pago_proveedor(v_pago_id);
      RETURN jsonb_build_object('pago_id', v_pago_id, 'movimiento_id', v_mov_id, 'reintento', true);
    END IF;
  END IF;

  SELECT organization_id, fecha_emision INTO v_org, v_emision
    FROM public.proveedor_facturas
   WHERE id = p_factura_id AND deleted_at IS NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: la factura de proveedor no existe o fue eliminada' USING ERRCODE = 'P0001';
  END IF;

  -- N8 + Sobregiro estricto: la cuenta bancaria debe existir, estar activa,
  -- pertenecer a la misma organización y tener saldo disponible suficiente.
  IF p_cuenta_bancaria_id IS NOT NULL THEN
    SELECT c.org_id, c.moneda_txt, c.esta_activa
      INTO v_cta_org, v_cta_mon, v_cta_activa
      FROM public._lock_cuenta_bancaria(p_cuenta_bancaria_id) c;
    IF v_cta_org IS NULL THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_INEXISTENTE: la cuenta bancaria no existe o está dada de baja' USING ERRCODE = 'P0001';
    END IF;
    IF v_cta_org <> v_org THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_OTRA_ORG: la cuenta bancaria pertenece a otra organización' USING ERRCODE = 'P0001';
    END IF;
    IF NOT v_cta_activa THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_INACTIVA: la cuenta bancaria está inactiva y no admite pagos' USING ERRCODE = 'P0001';
    END IF;

    v_cargo := p_monto;
    IF v_cta_mon IS DISTINCT FROM p_moneda THEN
      IF COALESCE(p_tipo_cambio_usd, 0) <= 0 OR p_tipo_cambio_usd::text IN ('NaN','Infinity','-Infinity') THEN
        RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: el pago es en % y la cuenta en %, pero el pago no tiene tipo de cambio registrado',
          p_moneda, v_cta_mon USING ERRCODE = 'P0001';
      END IF;
      IF p_moneda = 'USD' AND v_cta_mon = 'MXN' THEN
        v_cargo := p_monto * p_tipo_cambio_usd;
      ELSIF p_moneda = 'MXN' AND v_cta_mon = 'USD' THEN
        v_cargo := p_monto / p_tipo_cambio_usd;
      END IF;
    END IF;

    v_saldo_cta := COALESCE(public.saldo_cuenta_bancaria(p_cuenta_bancaria_id), 0);
    IF ROUND(v_cargo, 2) > ROUND(v_saldo_cta, 2) + 0.005 THEN
      RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: El saldo disponible de la cuenta (%) es insuficiente para cubrir el pago (%).',
        ROUND(v_saldo_cta, 2), ROUND(v_cargo, 2) USING ERRCODE = '22023';
    END IF;
  END IF;

  -- D4: canon de fecha de negocio México, igual que el lote.
  IF p_fecha_pago IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_INVALIDA: captura la fecha del pago' USING ERRCODE = '22023';
  END IF;
  IF p_fecha_pago > v_hoy_mx THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_FUTURA: la fecha del pago (%) no puede ser futura', p_fecha_pago
      USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO public.pagos_proveedor (
      organization_id, proveedor_factura_id, fecha_pago, monto, moneda,
      tipo_cambio_usd, metodo_pago, referencia, cuenta_bancaria_id, notas,
      diferencia_cambiaria_mxn, client_request_id, created_by
    ) VALUES (
      v_org, p_factura_id, p_fecha_pago, p_monto, p_moneda::moneda,
      NULLIF(COALESCE(p_tipo_cambio_usd, 0), 0), p_metodo_pago, COALESCE(p_referencia, ''),
      p_cuenta_bancaria_id, COALESCE(p_notas, ''), p_diferencia_cambiaria_mxn,
      p_client_request_id, auth.uid()
    )
    RETURNING id INTO v_pago_id;
  END;

  v_mov_id := public._asegurar_movimiento_pago_proveedor(v_pago_id);

  RETURN jsonb_build_object('pago_id', v_pago_id, 'movimiento_id', v_mov_id, 'reintento', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.registrar_pago_proveedor_lote(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_proveedor_id uuid := (p_payload->>'proveedor_id')::uuid;
  v_fecha date := COALESCE((p_payload->>'fecha_pago')::date, public.fecha_negocio_mx());
  v_moneda public.moneda := (p_payload->>'moneda')::public.moneda;
  v_tc numeric := NULLIF(p_payload->>'tipo_cambio_usd','')::numeric;
  -- Ola 11 · RNF-05: importe real de la transferencia (nuevo en el payload).
  v_importe numeric := NULLIF(p_payload->>'importe_recibido','')::numeric;
  v_metodo text := COALESCE(NULLIF(TRIM(p_payload->>'metodo_pago'), ''), 'Transferencia');
  v_referencia text := COALESCE(NULLIF(TRIM(p_payload->>'referencia'), ''), '');
  -- MNY P1.2: Efectivo NUNCA genera salida bancaria. Si el cliente manda una
  -- cuenta obsoleta (selector no limpiado al cambiar de método), se ignora de
  -- forma autoritativa para no crear un cargo bancario fantasma.
  v_efectivo boolean := lower(btrim(COALESCE(NULLIF(TRIM(p_payload->>'metodo_pago'), ''), 'Transferencia'))) IN ('efectivo', '01');
  v_cuenta_id uuid := CASE
    WHEN lower(btrim(COALESCE(NULLIF(TRIM(p_payload->>'metodo_pago'), ''), 'Transferencia'))) IN ('efectivo', '01')
      THEN NULL
    ELSE NULLIF(p_payload->>'cuenta_bancaria_id','')::uuid
  END;
  v_notas text := COALESCE(p_payload->>'notas','');

  -- BL-02 · idempotencia (espejo RNF-01 de registrar_pago_cliente_lote):
  -- llave opcional del cliente para deduplicar dobles submits/reintentos.
  v_request_id uuid := NULLIF(p_payload->>'request_id','')::uuid;
  v_cached jsonb;
  v_cuenta public.cuentas_bancarias;
  v_proveedor_nombre text;
  v_total numeric := 0;
  v_lote_id uuid;
  v_renglon jsonb;
  v_fecha_emision date;
  -- Ola 12 · R3BD-03: moneda de la factura para el guard de paridad.
  v_moneda_factura public.moneda;
  -- BL-03: estado de la factura para el guard de vida.
  v_estado_factura public.estado_proveedor_factura;
  v_n int := 0;
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  SELECT organization_id, nombre INTO v_org, v_proveedor_nombre
  FROM public.proveedores WHERE id = v_proveedor_id AND deleted_at IS NULL;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_LOTE_PROVEEDOR_NO_EXISTE: El proveedor no existe.';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_LOTE_PROVEEDOR_OTRA_ORG: El proveedor pertenece a otra organización.';
  END IF;

  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[],
       v_org) THEN
    RAISE EXCEPTION 'LC_LOTE_SIN_ROL: Sólo administración, contabilidad o tesorería pueden registrar pagos en lote.'
      USING ERRCODE = '42501';
  END IF;

  v_cached := public.idempotency_claim(v_request_id, 'registrar_pago_proveedor_lote');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_LOTE_EN_PROCESO: Este pago en lote ya está en proceso; espera unos segundos y verifica el historial antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    IF (v_cached ? 'organization_id') AND (v_cached->>'organization_id')::uuid IS DISTINCT FROM v_org THEN
      RAISE EXCEPTION 'LC_LOTE_PROVEEDOR_OTRA_ORG: La llave de idempotencia pertenece a otra organización.' USING ERRCODE = '42501';
    END IF;
    v_lote_id := (v_cached->>'lote_id')::uuid;
    IF NOT EXISTS (
      SELECT 1 FROM public.pagos_proveedor_lote l
      WHERE l.id = v_lote_id AND l.organization_id = v_org AND l.deleted_at IS NULL
        AND ROW(l.proveedor_id, l.fecha_pago, l.moneda, l.monto_total, l.tipo_cambio_usd,
                l.metodo_pago, l.referencia, l.cuenta_bancaria_id, l.notas)
            IS NOT DISTINCT FROM
            ROW(v_proveedor_id, v_fecha, v_moneda, round(v_importe,2), v_tc,
                v_metodo, v_referencia, v_cuenta_id, v_notas)
    ) OR (
      SELECT jsonb_agg(jsonb_build_array(p.proveedor_factura_id, p.monto) ORDER BY p.proveedor_factura_id, p.monto)
      FROM public.pagos_proveedor p WHERE p.lote_id = v_lote_id AND p.deleted_at IS NULL
    ) IS DISTINCT FROM (
      SELECT jsonb_agg(jsonb_build_array(r.factura_id, round(r.monto,2)) ORDER BY r.factura_id, r.monto)
      FROM jsonb_to_recordset(p_payload->'renglones') AS r(factura_id uuid, monto numeric)
    ) THEN
      RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: La solicitud ya registró un lote diferente.';
    END IF;
    RETURN v_lote_id;
  END IF;

  -- Ola 11 · RFE-02/RNF-03: misma regla que el pago individual.
  IF v_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_LOTE_FECHA_FUTURA: La fecha del pago no puede ser futura.'
      USING ERRCODE = '42501';
  END IF;

  -- Ola 12 · R3BD-02 (espejo del guard CxC LC_COBRO_LOTE_TC_REQUERIDO de
  -- RFE-03, 20260821030800:97-100): un lote en USD/EUR sin tipo de cambio NO
  -- se registra. Antes el payload con tipo_cambio_usd NULL pasaba y la
  -- reportería MXN hacía COALESCE(pp.tipo_cambio_usd, 1) → 1:1 silencioso.
  IF v_moneda <> 'MXN'::public.moneda AND (v_tc IS NULL OR v_tc <= 0) THEN
    RAISE EXCEPTION 'LC_LOTE_TC_REQUERIDO: No hay tipo de cambio disponible para un pago en lote en %; reintenta cuando el servicio de tipos de cambio responda.', v_moneda
      USING ERRCODE = '42501';
  END IF;

  IF v_cuenta_id IS NULL AND NOT v_efectivo THEN
    RAISE EXCEPTION 'LC_LOTE_CUENTA_REQUERIDA: Selecciona la cuenta bancaria de donde sale el pago (sólo Efectivo puede omitirla).';
  END IF;

  IF v_cuenta_id IS NOT NULL THEN
    SELECT * INTO v_cuenta FROM public.cuentas_bancarias
    WHERE id = v_cuenta_id AND deleted_at IS NULL FOR UPDATE;

    IF v_cuenta.id IS NULL THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_INVALIDA: La cuenta bancaria no existe o está dada de baja.';
    END IF;
    IF v_cuenta.organization_id <> v_org THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_OTRA_ORG: La cuenta bancaria pertenece a otra organización.';
    END IF;
    IF NOT COALESCE(v_cuenta.activa, false) THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_INACTIVA: La cuenta bancaria está inactiva.';
    END IF;
    IF v_cuenta.moneda <> v_moneda THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_DIVISA: La cuenta está en % y el pago en %.', v_cuenta.moneda, v_moneda;
    END IF;
  END IF;

  -- Ola 11 · RNF-06 (espejo RG4-6): una misma factura no puede aparecer dos veces.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) AS r
    GROUP BY (r->>'factura_id')
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'LC_LOTE_FACTURA_DUPLICADA: Hay facturas repetidas en el lote; cada factura sólo puede aparecer una vez.'
      USING ERRCODE = '42501';
  END IF;

  -- Validar renglones y calcular total.
  -- Ola 1 (espejo BL-13 de CxC): los locks se toman en orden determinista por
  -- factura_id, no en el orden del payload; dos lotes concurrentes con las
  -- mismas facturas en orden distinto hacían deadlock.
  FOR v_renglon IN
    SELECT r FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) AS r
    ORDER BY (r->>'factura_id')::uuid
  LOOP
    IF COALESCE((v_renglon->>'monto')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'LC_LOTE_MONTO_INVALIDO: Cada factura del lote debe tener un importe mayor a cero.';
    END IF;

    -- Ola 11 · RFE-02/RNF-03: el SELECT sirve doble — valida que la factura
    -- exista/sea del proveedor y trae fecha_emision para el guard de fecha.
    -- Ola 12 · R3BD-03: también trae la moneda para el guard de paridad.
    -- BL-03: también trae el estado para el guard de vida (paridad CxC).
    -- Ola 1: FOR UPDATE serializa el reparto contra pagos concurrentes.
    SELECT pf.fecha_emision, pf.moneda, pf.estado
      INTO v_fecha_emision, v_moneda_factura, v_estado_factura
    FROM public.proveedor_facturas pf
    WHERE pf.id = (v_renglon->>'factura_id')::uuid
      AND pf.deleted_at IS NULL
      AND pf.organization_id = v_org
      AND pf.proveedor_id = v_proveedor_id
    FOR UPDATE OF pf;

    IF v_fecha_emision IS NULL THEN
      RAISE EXCEPTION 'LC_LOTE_FACTURA_INVALIDA: Una de las facturas no existe o no pertenece al proveedor seleccionado.';
    END IF;

    -- BL-03: una factura Cancelada no admite pagos (el guard de aprobación
    -- no basta: cancelar_factura_proveedor conservaba estado_aprobacion).
    IF v_estado_factura = 'Cancelada'::public.estado_proveedor_factura THEN
      RAISE EXCEPTION 'LC_LOTE_FACTURA_NO_VIVA: Una de las facturas del lote está Cancelada y no admite pagos; retírala del reparto.'
        USING ERRCODE = '42501';
    END IF;

    -- Ola 12 · R3BD-03 (paridad CxC): la factura debe ser de la moneda del
    -- lote. Excepción: cruce de monedas permitido sólo con TC válido, porque
    -- el trigger convertir_monto_pago_a_factura convierte con ese TC.
    IF v_moneda_factura <> v_moneda AND (v_tc IS NULL OR v_tc <= 0) THEN
      RAISE EXCEPTION 'LC_LOTE_FACTURA_MONEDA: La factura está en % y el lote en %; captura el tipo de cambio o retira la factura del lote.', v_moneda_factura, v_moneda
        USING ERRCODE = '42501';
    END IF;


    v_total := v_total + ROUND((v_renglon->>'monto')::numeric, 2);
    v_n := v_n + 1;
  END LOOP;

  IF v_n < 2 THEN
    RAISE EXCEPTION 'LC_LOTE_MINIMO_FACTURAS: Un pago en lote requiere al menos dos facturas.';
  END IF;

  -- Ola 11 · RNF-05 (espejo RG4-5): el reparto debe cuadrar EXACTAMENTE con
  -- la transferencia. Canon RNF-02: comparación exacta tras ROUND a 2
  -- decimales (sin tolerancia), igual que promete el mensaje.
  IF v_importe IS NULL OR v_importe <= 0 THEN
    RAISE EXCEPTION 'LC_LOTE_IMPORTE_REQUERIDO: Captura el importe total de la transferencia.'
      USING ERRCODE = '42501';
  END IF;
  IF ROUND(v_importe, 2) IS DISTINCT FROM ROUND(v_total, 2) THEN
    RAISE EXCEPTION 'LC_LOTE_IMPORTE_NO_CUADRA: El reparto (%) no cuadra con el importe de la transferencia (%); no se permite sobrante sin asignar.', v_total, v_importe
      USING ERRCODE = '42501';
  END IF;

  IF v_cuenta_id IS NOT NULL AND (v_fecha >= v_cuenta.fecha_saldo_inicial OR v_cuenta.fecha_saldo_inicial IS NULL)
     AND round(v_total, 2) > public.saldo_cuenta_bancaria(v_cuenta_id) THEN
    RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: Saldo insuficiente en la cuenta seleccionada.';
  END IF;
  INSERT INTO public.pagos_proveedor_lote
    (organization_id, proveedor_id, fecha_pago, moneda, monto_total, tipo_cambio_usd,
     metodo_pago, referencia, cuenta_bancaria_id, notas, created_by)
  VALUES
    (v_org, v_proveedor_id, v_fecha, v_moneda, v_total, v_tc,
     v_metodo, v_referencia, v_cuenta_id, v_notas, v_uid)
  RETURNING id INTO v_lote_id;

  FOR v_renglon IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) LOOP
    INSERT INTO public.pagos_proveedor
      (organization_id, proveedor_factura_id, fecha_pago, monto, moneda, tipo_cambio_usd,
       metodo_pago, referencia, cuenta_bancaria_id, notas, created_by, lote_id)
    VALUES
      (v_org, (v_renglon->>'factura_id')::uuid, v_fecha,
       ROUND((v_renglon->>'monto')::numeric, 2), v_moneda, v_tc,
       v_metodo, v_referencia, v_cuenta_id, v_notas, v_uid, v_lote_id);
  END LOOP;

  IF v_cuenta_id IS NOT NULL THEN
    INSERT INTO public.bbva_movimientos
      (organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
       cargo, abono, hash_dedupe, estado_conciliacion,
       pago_proveedor_lote_id, conciliado_por, conciliado_at, importado_por)
    VALUES
      (v_org, v_cuenta_id, v_fecha,
       'Pago en lote (' || v_n || ' facturas) — ' || COALESCE(v_proveedor_nombre, 'proveedor'),
       v_referencia, v_total, 0, 'lote-' || v_lote_id::text, 'Conciliado',
       v_lote_id, v_uid, now(), v_uid);
  END IF;

  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_org, v_uid, COALESCE(v_email,''), 'registrar_pago_proveedor_lote', 'cxp',
            v_lote_id, 'Pago en lote ' || v_lote_id::text,
            jsonb_build_object('proveedor_id', v_proveedor_id, 'monto_total', v_total,
                               'importe_recibido', v_importe,
                               'moneda', v_moneda, 'facturas', v_n,
                               'cuenta_bancaria_id', v_cuenta_id, 'referencia', v_referencia));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en registrar_pago_proveedor_lote: % %', SQLSTATE, SQLERRM;
  END;

  -- BL-02: almacena la respuesta para los reintentos con la misma llave
  -- (no-op cuando request_id viene NULL).
  PERFORM public.idempotency_store(v_request_id,
    jsonb_build_object('lote_id', v_lote_id, 'monto_total', v_total, 'facturas', v_n, 'organization_id', v_org));

  RETURN v_lote_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.programar_pago_proveedor(p_factura_id uuid, p_fecha date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_factura  public.proveedor_facturas;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LC_NO_AUTENTICADO: inicia sesión para programar el pago' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_factura
    FROM public.proveedor_facturas
   WHERE id = p_factura_id AND deleted_at IS NULL
   FOR UPDATE;

  IF v_factura.id IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: la factura de proveedor no existe o fue eliminada' USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_factura.organization_id)
     OR v_factura.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización' USING ERRCODE = '42501';
  END IF;

  -- Roles EXACTOS y dentro de la organización de la factura (sin jerarquías).
  IF NOT public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','tesorero','contador','super_admin']::public.app_role[], v_factura.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_SOD_VIOLATION: tu rol no puede programar pagos en esta organización' USING ERRCODE = '42501';
  END IF;

  IF v_factura.estado = 'Cancelada'::estado_proveedor_factura THEN
    RAISE EXCEPTION 'LC_CXP_CANCELADA: no se puede programar el pago de una factura cancelada' USING ERRCODE = 'P0001';
  END IF;


  UPDATE public.proveedor_facturas
     SET fecha_programada_pago = p_fecha, updated_at = now()
   WHERE id = p_factura_id;

  RETURN p_factura_id;
END;
$$;
