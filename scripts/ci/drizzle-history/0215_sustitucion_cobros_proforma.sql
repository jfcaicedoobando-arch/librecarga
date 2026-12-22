-- La sustitución directa no mueve cobros. El asistente de refacturación
-- conserva su paso de reasignación después de la cancelación confirmada.
-- Los cambios de estado no deben desplazar la factura de la otra moneda.
-- Se preservan ACL, identidad y reglas fiscales de reconocimiento vigentes.
CREATE OR REPLACE FUNCTION public.duplicar_factura_para_sustitucion(p_factura_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_old public.facturas%ROWTYPE;
  v_sust_estado text;
  v_new_id uuid := gen_random_uuid();
  v_new_numero text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_old FROM public.facturas
  WHERE id = p_factura_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'factura_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_old.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_old.organization_id)
     OR NOT public.has_any_role_in_org_exact(
       v_caller,
       ARRAY['admin_org','admin','super_admin','contador','auxiliar_contable','tesorero']::public.app_role[],
       v_old.organization_id
     ) THEN
    RAISE EXCEPTION 'forbidden: requiere rol admin, contador o tesorero' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(btrim(v_old.uuid_fiscal), '') IS NULL THEN
    RAISE EXCEPTION 'factura_sin_uuid: sólo se puede sustituir un CFDI timbrado' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.sustituida_por IS NOT NULL THEN
    SELECT estado::text INTO v_sust_estado
      FROM public.facturas
     WHERE id = v_old.sustituida_por
       AND deleted_at IS NULL;
    IF v_sust_estado IS NOT NULL AND v_sust_estado NOT IN ('Cancelada','Sustituida') THEN
      RAISE EXCEPTION 'factura_ya_sustituida' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF v_old.estado = 'Cancelada' THEN
    RAISE EXCEPTION 'factura_ya_cancelada' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.estado IN ('Sustituida','Borrador','Por timbrar')
     OR v_old.cancellation_status IN ('pending','verifying','accepted') THEN
    RAISE EXCEPTION 'factura_no_sustituible' USING ERRCODE = 'P0001';
  END IF;
  -- El bloqueo de la factura serializa este guard con el alta de cobros.
  -- Aun con el REP cancelado, reasignar el cobro es una operación explícita.
  IF v_old.estado IN ('Pagada','Parcialmente pagada') OR EXISTS (
    SELECT 1 FROM public.pagos_factura p WHERE p.factura_id = v_old.id AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'LC_FAC_SUSTITUCION_CON_PAGOS: revisa los cobros antes de sustituir o usa la refacturación para reasignarlos'
      USING ERRCODE = '23514';
  END IF;
  IF v_old.proforma_id IS NOT NULL THEN
    -- La factura original conserva la conversión única por proforma y moneda.
    PERFORM 1 FROM public.proformas p
     WHERE p.id = v_old.proforma_id AND p.organization_id = v_old.organization_id
       AND p.cliente_id = v_old.cliente_id AND p.deleted_at IS NULL
       AND p.estado_proforma = 'facturada' AND p.estado_cliente = 'aceptada'
       AND v_old.id IN (p.factura_id, p.factura_secundaria_id)
       AND p.evaluacion_fiscal IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_SUSTITUCION_PROFORMA_NO_VIGENTE' USING ERRCODE = '23514';
    END IF;
  END IF;
  v_new_numero := v_old.numero || '-R';
  WHILE EXISTS (SELECT 1 FROM public.facturas WHERE organization_id = v_old.organization_id AND numero = v_new_numero) LOOP
    v_new_numero := v_new_numero || '1';
  END LOOP;
  INSERT INTO public.facturas (
    id, organization_id, cliente_id, cliente_nombre, expediente,
    cotizacion_id, embarque_id, proforma_id,
    numero, serie, serie_id,
    fecha_emision, fecha_vencimiento, dias_credito,
    moneda, tipo_cambio, subtotal, iva, ret_isr, ret_iva, total,
    metodo_pago, forma_pago, uso_cfdi, rfc_cliente,
    notas, referencia_bl,
    snapshot_emision,
    estado, origen,
    sustituye_a
  ) VALUES (
    v_new_id, v_old.organization_id, v_old.cliente_id, v_old.cliente_nombre, v_old.expediente,
    v_old.cotizacion_id, v_old.embarque_id, NULL,
    v_new_numero, v_old.serie, v_old.serie_id,
    CURRENT_DATE, CURRENT_DATE + COALESCE(v_old.dias_credito, 0), v_old.dias_credito,
    v_old.moneda, v_old.tipo_cambio, v_old.subtotal, v_old.iva, v_old.ret_isr, v_old.ret_iva, v_old.total,
    v_old.metodo_pago, v_old.forma_pago, v_old.uso_cfdi, v_old.rfc_cliente,
    COALESCE(v_old.notas, '') || E'\n[Sustituye a ' || v_old.numero || ']',
    v_old.referencia_bl,
    NULL,
    'Borrador', v_old.origen,
    v_old.id
  );
  UPDATE public.facturas SET sustituida_por = v_new_id WHERE id = v_old.id;
  PERFORM public._copiar_conceptos_factura_reemplazo(v_new_id,v_old.id,NULL);
  IF v_old.proforma_id IS NOT NULL THEN
    -- Las conversiones antiguas podían tener sólo el vínculo de cabecera.
    UPDATE public.conceptos_factura SET proforma_id_origen = v_old.proforma_id
     WHERE factura_id = v_new_id AND organization_id = v_old.organization_id
       AND proforma_id_origen IS NULL AND deleted_at IS NULL;
  END IF;
  INSERT INTO public.factura_embarques (factura_id, embarque_id, organization_id, activa)
  SELECT v_new_id, embarque_id, organization_id, true
  FROM public.factura_embarques
  WHERE factura_id = v_old.id AND organization_id = v_old.organization_id AND activa
  ON CONFLICT DO NOTHING;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  ) VALUES (
    v_old.organization_id,
    v_caller,
    COALESCE((SELECT email FROM auth.users WHERE id = v_caller), ''),
    'factura_duplicada_para_sustitucion',
    'facturacion',
    v_new_id,
    COALESCE(v_new_numero, ''),
    jsonb_build_object('factura_original_id', v_old.id, 'factura_original_uuid', v_old.uuid_fiscal, 'numero_nuevo', v_new_numero)
  );
  RETURN v_new_id;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.assert_factura_viva_para_pago()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_estado text;
  v_cancel text;
  v_total numeric;
  v_fecha_emision date;
  v_sustituida_por uuid;
  v_pagos_otros numeric;
  v_ncs numeric;
  v_saldo_disponible_previo numeric;
  v_saldo_post numeric;
  v_solo_metadatos boolean := false;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- FIX-63: un UPDATE que NO toca el dinero (p. ej. sincronizar el estatus del
  -- REP ante el SAT, adjuntar PDF/XML o marcar el acuse) es mantenimiento
  -- documental, no un cobro nuevo. Esos updates deben pasar aunque la factura
  -- esté cancelada o con cancelación en trámite.
  IF TG_OP = 'UPDATE' THEN
    v_solo_metadatos := (
      NEW.factura_id IS NOT DISTINCT FROM OLD.factura_id
      AND NEW.monto IS NOT DISTINCT FROM OLD.monto
      AND NEW.monto_aplicado_factura IS NOT DISTINCT FROM OLD.monto_aplicado_factura
      AND NEW.moneda IS NOT DISTINCT FROM OLD.moneda
      AND NEW.tipo_cambio IS NOT DISTINCT FROM OLD.tipo_cambio
      AND NEW.ret_isr IS NOT DISTINCT FROM OLD.ret_isr
      AND NEW.ret_iva IS NOT DISTINCT FROM OLD.ret_iva
      -- FIX3 (M-4): un cambio de fecha ya no es "sólo metadatos".
      AND NEW.fecha_pago IS NOT DISTINCT FROM OLD.fecha_pago
      AND OLD.deleted_at IS NULL
    );
    IF v_solo_metadatos THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Ola 1: espejo de LC_LOTE_FECHA_FUTURA (cobro en lote). Un cobro con fecha
  -- futura ensucia aging, REP y reportes de flujo.
  -- FIX3 (M-4): aplica también en UPDATE.
  IF NEW.fecha_pago IS NOT NULL AND NEW.fecha_pago > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_FUTURA: la fecha del cobro no puede ser futura'
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object('fecha_pago', NEW.fecha_pago)::text;
  END IF;

  -- FIX-23: bloquear la factura padre para serializar pagos concurrentes.
  PERFORM 1 FROM public.facturas WHERE id = NEW.factura_id FOR UPDATE;

  SELECT estado::text, COALESCE(total, 0), COALESCE(cancellation_status, 'none'),
         fecha_emision, sustituida_por
    INTO v_estado, v_total, v_cancel, v_fecha_emision, v_sustituida_por
  FROM public.facturas
  WHERE id = NEW.factura_id;

  IF v_estado IN ('Cancelada','Sustituida','Borrador') THEN
    RAISE EXCEPTION 'LC_PAGO_FACTURA_NO_VIVA: la factura está en estado % y no admite pagos', v_estado
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object('estado_factura', v_estado)::text;
  END IF;

  IF v_cancel IN ('pending','verifying') THEN
    RAISE EXCEPTION 'LC_FACTURA_EN_CANCELACION: la factura tiene una cancelación en trámite ante el SAT y no admite cobros'
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object('cancellation_status', v_cancel)::text;
  END IF;

  -- La original deja de ser cobrable desde que se crea el reemplazo vivo.
  IF v_sustituida_por IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.facturas s WHERE s.id = v_sustituida_por
      AND s.sustituye_a = NEW.factura_id AND s.deleted_at IS NULL
      AND s.estado NOT IN ('Cancelada','Sustituida')
  ) THEN
    RAISE EXCEPTION 'LC_PAGO_FACTURA_EN_SUSTITUCION: la factura tiene una sustituta activa y no admite cobros'
      USING ERRCODE = '23514';
  END IF;

  -- FIX3 (M-4): paridad con el lote CxC — el cobro no puede ser anterior a la
  -- emisión de la factura. Facturas sin fecha_emision quedan fuera de la regla.
  IF NEW.fecha_pago IS NOT NULL
     AND v_fecha_emision IS NOT NULL
     AND NEW.fecha_pago < v_fecha_emision THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_PREVIA_EMISION: la fecha del cobro no puede ser anterior a la emisión de la factura'
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object(
              'fecha_pago', NEW.fecha_pago,
              'fecha_emision', v_fecha_emision
            )::text;
  END IF;

  -- N7 (v13.823.390): un pago cuyo REP quedó CANCELADO ante el SAT está
  -- ANULADO y NO consume saldo (mismo predicado canónico que
  -- public._saldo_factura_calc y cartera_pendiente). Sin este filtro, tras
  -- cancelar un REP la UI mostraba saldo pero la BD rechazaba el cobro de
  -- reemplazo como sobrepago.
  SELECT COALESCE(SUM(pf.monto_aplicado_factura), 0) INTO v_pagos_otros
  FROM public.pagos_factura pf
  WHERE pf.factura_id = NEW.factura_id
    AND pf.deleted_at IS NULL
    AND NOT public.pago_rep_anulado(pf.estado_rep)
    AND pf.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

  -- Ola 1: NC convertidas a la moneda de la factura (antes SUM(monto) crudo).
  v_ncs := public.nc_aplicadas_en_moneda_factura(NEW.factura_id);

  v_saldo_disponible_previo := v_total - v_pagos_otros - v_ncs;
  v_saldo_post := v_saldo_disponible_previo - COALESCE(NEW.monto_aplicado_factura, 0);

  IF v_saldo_post < -0.005 THEN
    RAISE EXCEPTION 'LC_PAGO_SOBREPAGO: el pago excede el saldo pendiente'
      USING ERRCODE = 'check_violation',
            HINT    = json_build_object(
              'saldo_disponible', v_saldo_disponible_previo,
              'monto_intentado', NEW.monto_aplicado_factura,
              'notas_credito_aplicadas', v_ncs
            )::text;
  END IF;

  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.tg_facturas_link_proforma() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_estado_proforma text;
BEGIN
  -- The evaluated conversion owns both currency links and publishes them atomically.
  IF NEW.evaluacion_fiscal IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.proforma_id IS NOT NULL AND NEW.deleted_at IS NULL
     AND NEW.estado NOT IN ('Cancelada'::estado_factura,'Sustituida'::estado_factura) THEN
    -- Lock de proforma: mismo orden lógico que cancelar/convertir.
    SELECT estado_proforma INTO v_estado_proforma FROM public.proformas
    WHERE id = NEW.proforma_id AND organization_id = NEW.organization_id FOR UPDATE;
    IF v_estado_proforma = 'cancelada' THEN
      IF TG_OP = 'INSERT' THEN
        RAISE EXCEPTION 'LC_PROFORMA_CANCELADA: no se puede facturar una proforma cancelada' USING ERRCODE='P0001';
      ELSIF NEW.proforma_id IS DISTINCT FROM OLD.proforma_id
         OR OLD.deleted_at IS NOT NULL
         OR OLD.estado IN ('Cancelada'::estado_factura,'Sustituida'::estado_factura) THEN
        RAISE EXCEPTION 'LC_PROFORMA_CANCELADA: no se puede reactivar la factura de una proforma cancelada' USING ERRCODE='P0001';
      END IF;
      IF OLD.estado IN ('Borrador'::estado_factura,'Por timbrar'::estado_factura)
         AND NEW.estado IS DISTINCT FROM OLD.estado THEN
        RAISE EXCEPTION 'LC_PROFORMA_CANCELADA: no se puede emitir un borrador del histórico cancelado' USING ERRCODE='P0001';
      END IF;
      -- Facturas históricas existentes conservan su vínculo sin reactivar proforma.
      RETURN NEW;
    END IF;
    UPDATE public.proformas
       SET factura_id = NEW.id
     WHERE id = NEW.proforma_id
       AND (factura_id IS NULL OR factura_id <> NEW.id)
       -- Cobrar la secundaria cambia su estado, no la moneda de la primaria.
       AND factura_secundaria_id IS DISTINCT FROM NEW.id
       AND deleted_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.cerrar_cancelacion_factura_facturapi(
  p_factura_id uuid,
  p_sustituida_por_factura_id uuid DEFAULT NULL,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_estado_actual public.estado_factura;
  v_cancellation_status_actual text;
  v_sustituida_por uuid;
  v_refacturacion boolean := false;
  v_estado_final public.estado_factura;
  v_now timestamptz := now();
  v_ya_cerrada boolean;
BEGIN
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_REQUERIDA: falta el identificador de la factura' USING ERRCODE = '22023';
  END IF;

  SELECT organization_id, estado, cancellation_status, sustituida_por
    INTO v_org, v_estado_actual, v_cancellation_status_actual, v_sustituida_por
    FROM public.facturas
   WHERE id = p_factura_id
   FOR UPDATE;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_EXISTE: la factura no existe' USING ERRCODE = 'P0002';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'LC_NO_AUTORIZADO: sesión requerida' USING ERRCODE = '42501';
    END IF;
    IF public.is_org_member(v_org) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización' USING ERRCODE = '42501';
    END IF;
    IF public.has_role(v_uid, 'super_admin'::public.app_role) IS NOT TRUE
       AND public.has_any_role_in_org(v_uid, ARRAY['admin','admin_org','contador']::public.app_role[], v_org) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ROL_INSUFICIENTE: necesitas un rol fiscal para cerrar la cancelación' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_ya_cerrada := v_estado_actual IN ('Cancelada'::public.estado_factura, 'Sustituida'::public.estado_factura)
    AND v_cancellation_status_actual = 'accepted';

  IF v_ya_cerrada AND p_sustituida_por_factura_id IS NOT NULL
     AND p_sustituida_por_factura_id IS DISTINCT FROM v_sustituida_por THEN
    RAISE EXCEPTION 'LC_SUSTITUCION_CIERRE_INCOMPATIBLE' USING ERRCODE = '23514';
  END IF;
  IF NOT v_ya_cerrada AND COALESCE(p_sustituida_por_factura_id, v_sustituida_por) IS NOT NULL THEN
    -- En la ruta 01 del asistente la reasignación explícita sigue al cierre.
    -- Sólo ese caso abierto y sus dos receptores permiten cambiar de cliente.
    PERFORM 1 FROM public.refacturaciones r
      JOIN public.facturas f ON f.id = r.factura_original_id AND f.organization_id = r.organization_id
      JOIN public.facturas s ON s.id = r.factura_nueva_id AND s.organization_id = r.organization_id
     WHERE r.organization_id = v_org AND r.ruta_fiscal = '01' AND r.estado = 'abierto'
       AND f.id = p_factura_id AND f.cliente_id = r.cliente_origen_id
       AND s.id = COALESCE(p_sustituida_por_factura_id, v_sustituida_por)
       AND s.cliente_id = r.cliente_destino_id AND s.sustituye_a = f.id AND f.sustituida_por = s.id
       AND s.deleted_at IS NULL AND s.estado IN ('Emitida','Pagada','Parcialmente pagada','Vencida')
       AND NULLIF(btrim(s.uuid_fiscal), '') IS NOT NULL
     FOR UPDATE OF r;
    v_refacturacion := FOUND;
    IF NOT v_refacturacion AND EXISTS (
      SELECT 1 FROM public.pagos_factura p WHERE p.factura_id = p_factura_id AND p.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'LC_FAC_SUSTITUCION_CON_PAGOS: revisa los cobros antes de cerrar la sustitución'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NOT v_ya_cerrada AND COALESCE(p_sustituida_por_factura_id, v_sustituida_por) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.proformas p WHERE p.organization_id = v_org
       AND p_factura_id IN (p.factura_id, p.factura_secundaria_id) AND p.deleted_at IS NULL) THEN
    -- El borrador no sustituye el vínculo. Sólo lo hereda el CFDI relacionado y timbrado.
    PERFORM 1 FROM public.facturas original JOIN public.facturas nueva ON nueva.id = original.sustituida_por
     WHERE original.id = p_factura_id AND original.deleted_at IS NULL
       AND nueva.id = COALESCE(p_sustituida_por_factura_id, v_sustituida_por)
       AND nueva.sustituye_a = original.id AND nueva.organization_id = v_org
       AND (nueva.cliente_id = original.cliente_id OR v_refacturacion)
       AND nueva.moneda = original.moneda
       AND nueva.deleted_at IS NULL AND nueva.estado IN ('Emitida','Pagada','Parcialmente pagada','Vencida')
       AND NULLIF(btrim(nueva.uuid_fiscal), '') IS NOT NULL
       AND upper(nueva.uuid_fiscal) <> upper(original.uuid_fiscal)
     FOR UPDATE OF nueva;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_SUSTITUCION_CFDI_NO_VIGENTE' USING ERRCODE = '23514';
    END IF;
    UPDATE public.proformas
       SET factura_id = CASE WHEN factura_id = p_factura_id THEN v_sustituida_por ELSE factura_id END,
           factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN v_sustituida_por ELSE factura_secundaria_id END
     WHERE organization_id = v_org AND deleted_at IS NULL AND estado_proforma = 'facturada'
       AND p_factura_id IN (factura_id, factura_secundaria_id);
  END IF;
  v_sustituida_por := COALESCE(p_sustituida_por_factura_id, v_sustituida_por);
  v_estado_final := CASE WHEN v_sustituida_por IS NOT NULL
    THEN 'Sustituida'::public.estado_factura
    ELSE 'Cancelada'::public.estado_factura END;

  UPDATE public.facturas
     SET estado = v_estado_final,
         cancellation_status = 'accepted',
         cancelacion_motivo = COALESCE(p_motivo, cancelacion_motivo),
         cancelado_en = COALESCE(cancelado_en, v_now),
         cancelacion_solicitada_en = COALESCE(cancelacion_solicitada_en, v_now),
         sustituida_por = v_sustituida_por
   WHERE id = p_factura_id;

  UPDATE public.factura_embarques
     SET activa = false
   WHERE factura_id = p_factura_id AND activa = true;

  -- Compatibilidad legacy: sólo para cancelación pura (NO sustitución), igual
  -- que el camino síncrono anterior (revertirProformasCancelacion).
  IF v_estado_final = 'Cancelada'::public.estado_factura THEN
    UPDATE public.proformas
       SET factura_id = CASE WHEN factura_id = p_factura_id THEN NULL ELSE factura_id END,
           factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN NULL ELSE factura_secundaria_id END
     WHERE factura_id = p_factura_id OR factura_secundaria_id = p_factura_id;
  END IF;

  -- Libera/revierte la proforma si ya no quedan facturas vivas apuntando a ella.
  PERFORM public.revertir_proforma_al_cancelar_sustitucion(p_factura_id);

  RETURN jsonb_build_object(
    'factura_id', p_factura_id,
    'estado', v_estado_final::text,
    'sustituida_por_factura_id', v_sustituida_por,
    'ya_cerrada', v_ya_cerrada
  );
END;
$$;
