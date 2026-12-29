-- Decisión de negocio 2026-12-29: un pago a proveedor puede registrarse con fecha
-- anterior a la emisión de la factura. Se quita el mismo límite en la ejecución del
-- pago programado y en la corrección bancaria del pago. Se conservan la prohibición
-- de fechas futuras, el periodo cerrado, la fecha de apertura de la cuenta, la moneda,
-- la evidencia bancaria, la autorización y el saldo.
CREATE OR REPLACE FUNCTION public.ejecutar_pago_programado(p_factura_id uuid, p_cuenta_bancaria_id uuid, p_fecha date, p_monto numeric, p_metodo_pago text DEFAULT 'Transferencia'::text, p_referencia text DEFAULT ''::text, p_request_id uuid DEFAULT NULL::uuid, p_tipo_cambio numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_factura public.proveedor_facturas;
  v_cuenta public.cuentas_bancarias;
  v_saldo_cuenta numeric;
  v_pago public.pagos_proveedor;
  v_mov_id uuid;
  v_resp jsonb;
  v_cached jsonb;
  v_pago_revertido boolean;
  v_efectivo boolean := lower(btrim(COALESCE(p_metodo_pago, ''))) IN ('efectivo', '01');
  v_tc numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 OR p_monto::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'LC_PAGO_MONTO_INVALIDO: El monto del pago no es válido.';
  END IF;
  SELECT * INTO v_factura
    FROM public.proveedor_facturas
    WHERE id = p_factura_id AND deleted_at IS NULL
    FOR UPDATE;
  IF v_factura.id IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: La factura de proveedor no existe o fue eliminada.';
  END IF;
  v_org := v_factura.organization_id;
  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','tesorero']::public.app_role[], v_org
  ) THEN
    RAISE EXCEPTION 'LC_SOD_VIOLATION: Tu rol no puede ejecutar pagos programados en esta organización.'
      USING ERRCODE = '42501';
  END IF;
  v_cached := public.idempotency_claim(p_request_id, 'ejecutar_pago_programado');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_PAGO_PROGRAMADO_EN_PROCESO: Este pago programado ya está en proceso; espera unos segundos y verifica antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    IF (v_cached ? 'organization_id') AND (v_cached->>'organization_id')::uuid IS DISTINCT FROM v_org THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la llave de idempotencia pertenece a otra organización.' USING ERRCODE = '42501';
    END IF;
    -- A replay confirms only the original payment, including legacy cached results.
    -- La reversión bloquea la factura antes de modificar el pago.
    SELECT p.deleted_at IS NOT NULL INTO v_pago_revertido
      FROM public.pagos_proveedor p
      WHERE p.id = (v_cached->>'pago_id')::uuid AND p.organization_id = v_org
        AND p.proveedor_factura_id = p_factura_id AND p.monto = p_monto
        AND p.fecha_pago = p_fecha AND p.metodo_pago IS NOT DISTINCT FROM p_metodo_pago
        AND COALESCE(p.referencia, '') = COALESCE(p_referencia, '')
        AND p.cuenta_bancaria_id IS NOT DISTINCT FROM (CASE WHEN v_efectivo THEN NULL ELSE p_cuenta_bancaria_id END)
        AND p.tipo_cambio_usd IS NOT DISTINCT FROM (CASE WHEN v_factura.moneda = 'MXN' THEN NULL ELSE p_tipo_cambio END)
    ;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: El intento corresponde a otro pago. Verifica el registro original.' USING ERRCODE = '22023';
    END IF;
    IF v_pago_revertido THEN
      RAISE EXCEPTION 'LC_PAGO_INTENTO_REVERTIDO: El pago de este intento ya fue revertido. Revisa el saldo antes de registrar un pago nuevo.'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_cached - 'organization_id';
  END IF;
  IF v_factura.fecha_programada_pago IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_SIN_PROGRAMACION: la factura no tiene fecha programada de pago; prográmala antes de ejecutarla.'
      USING ERRCODE = 'P0001';
  END IF;
  IF p_fecha IS NULL
     OR p_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_INVALIDA: la fecha del pago (%) no puede ser futura a hoy (%).',
      p_fecha, public.fecha_negocio_mx() USING ERRCODE = 'P0001';
  END IF;
  -- La valuación del pago es explícita: no se copia silenciosamente del documento.
  IF v_factura.moneda <> 'MXN'::public.moneda AND
     (p_tipo_cambio IS NULL OR p_tipo_cambio <= 0
       OR p_tipo_cambio::text IN ('NaN', 'Infinity', '-Infinity')) THEN
    RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: captura un tipo de cambio MXN por % válido y mayor que cero.', v_factura.moneda;
  END IF;
  v_tc := CASE WHEN v_factura.moneda = 'MXN'::public.moneda THEN NULL ELSE p_tipo_cambio END;
  -- Caja/efectivo no exige ni utiliza banco, incluso si el cliente conservó una cuenta previa.
  IF NOT v_efectivo THEN
    SELECT * INTO v_cuenta
      FROM public.cuentas_bancarias
      WHERE id = p_cuenta_bancaria_id AND deleted_at IS NULL
      FOR UPDATE;
    IF v_cuenta.id IS NULL THEN
      RAISE EXCEPTION 'LC_CUENTA_NO_EXISTE: La cuenta bancaria no existe o fue eliminada.';
    END IF;
    IF v_cuenta.organization_id <> v_org THEN
      RAISE EXCEPTION 'LC_CUENTA_ORG_MISMATCH: La cuenta bancaria pertenece a otra organización.';
    END IF;
    IF NOT COALESCE(v_cuenta.activa, false) THEN
      RAISE EXCEPTION 'LC_CUENTA_INACTIVA: La cuenta bancaria está inactiva.';
    END IF;
    IF v_cuenta.moneda <> v_factura.moneda THEN
      RAISE EXCEPTION 'LC_PAGO_MONEDA_CUENTA_MISMATCH: La moneda de la cuenta (%) no coincide con la de la factura (%).',
        v_cuenta.moneda, v_factura.moneda;
    END IF;
    v_saldo_cuenta := public.saldo_cuenta_bancaria(v_cuenta.id);
    IF (p_fecha >= v_cuenta.fecha_saldo_inicial OR v_cuenta.fecha_saldo_inicial IS NULL)
       AND p_monto > v_saldo_cuenta + 0.005 THEN
      RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: El saldo de la cuenta (%) es insuficiente para pagar %.',
        round(v_saldo_cuenta, 2), round(p_monto, 2);
    END IF;
  END IF;
  INSERT INTO public.pagos_proveedor (
    organization_id, proveedor_factura_id, fecha_pago, monto, moneda,
    metodo_pago, referencia, cuenta_bancaria_id, notas, created_by, tipo_cambio_usd
  ) VALUES (
    v_org, p_factura_id, p_fecha, p_monto, v_factura.moneda,
    p_metodo_pago, COALESCE(p_referencia, ''), v_cuenta.id,
    'Ejecución de pago programado', v_uid, v_tc
  )
  RETURNING * INTO v_pago;
  IF NOT v_efectivo THEN
    INSERT INTO public.bbva_movimientos (
      organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
      cargo, abono, saldo, hash_dedupe, estado_conciliacion,
      pago_proveedor_id, conciliado_por, conciliado_at, importado_por
    ) VALUES (
      v_org, v_cuenta.id, p_fecha,
      'Pago programado: ' || COALESCE(v_factura.proveedor_nombre, ''),
      COALESCE(p_referencia, ''),
      p_monto, 0, CASE WHEN p_fecha < v_cuenta.fecha_saldo_inicial THEN v_saldo_cuenta ELSE v_saldo_cuenta - p_monto END,
      'pago-programado-' || v_pago.id::text,
      'Conciliado', v_pago.id, v_uid, now(), v_uid
    )
    RETURNING id INTO v_mov_id;
  END IF;
  v_resp := jsonb_build_object(
    'pago_id', v_pago.id,
    'movimiento_id', v_mov_id,
    'saldo_cuenta_restante', CASE WHEN p_fecha < v_cuenta.fecha_saldo_inicial THEN v_saldo_cuenta ELSE v_saldo_cuenta - p_monto END,
    'organization_id', v_org
  );
  PERFORM public.idempotency_store(p_request_id, v_resp);
  RETURN v_resp - 'organization_id';
END;
$$;

CREATE OR REPLACE FUNCTION public.banco_corregir_pago_proveedor(p_pago uuid, p_cuenta uuid, p_fecha date, p_version text, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
 org_id uuid:=public.org_scope(); actor uuid:=auth.uid(); perfil text; inicio date; cierre date;
 pago public.pagos_proveedor; despues public.pagos_proveedor; factura public.proveedor_facturas;
 anterior public.cuentas_bancarias; destino public.cuentas_bancarias; origen uuid;
 mov public.bbva_movimientos; cargo public.bbva_movimientos; corregido public.bbva_movimientos;
 evidencia public.banco_evidencias; revision public.banco_revision; huella text; corte date;
 saldo_a numeric; saldo_b numeric; historico_a numeric; historico_b numeric; variacion numeric; n int;
BEGIN
 SELECT om.role::text INTO perfil FROM public.organization_members om
   WHERE om.organization_id=org_id AND om.user_id=actor
   AND om.role::text IN ('admin','admin_org','contador','tesorero') FOR SHARE;
 IF actor IS NULL OR org_id IS NULL OR perfil IS NULL OR public.rls_tenant_scope_ok(org_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'LC_PAGO_PERMISO' USING ERRCODE='42501';
 END IF;
 SELECT c.cutoff INTO inicio FROM public.lp_connections c WHERE c.org=org_id AND c.conciliacion_2027
   AND c.state='paused' AND c.history_month IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_PAGO_PAUSA'; END IF;
 SELECT p.* INTO pago FROM public.pagos_proveedor p WHERE p.organization_id=org_id AND p.id=p_pago
   AND p.deleted_at IS NULL FOR UPDATE;
 origen:=pago.cuenta_bancaria_id;
 IF origen IS NULL OR pago.lote_id IS NOT NULL OR pago.es_ajuste OR pago.es_anticipo_aplicado
   OR lower(btrim(pago.metodo_pago)) IN ('01','efectivo') OR pago.monto<=0
   OR EXISTS(SELECT FROM public.anticipos_aplicaciones a WHERE a.pago_proveedor_id=p_pago AND a.deleted_at IS NULL)
   THEN RAISE EXCEPTION 'LC_PAGO_INCOMPATIBLE'; END IF;
 PERFORM 1 FROM public.cuentas_bancarias c WHERE c.organization_id=org_id AND c.id IN (origen,p_cuenta)
   ORDER BY c.id FOR UPDATE;
 SELECT c.* INTO anterior FROM public.cuentas_bancarias c WHERE c.organization_id=org_id AND c.id=origen
   AND c.activa AND c.deleted_at IS NULL AND c.moneda=pago.moneda;
 SELECT c.* INTO destino FROM public.cuentas_bancarias c WHERE c.organization_id=org_id AND c.id=p_cuenta
   AND c.activa AND c.deleted_at IS NULL AND c.moneda=pago.moneda;
 IF anterior.id IS NULL OR destino.id IS NULL THEN RAISE EXCEPTION 'LC_PAGO_CUENTA'; END IF;
 cierre:=public.cierre_periodo_fecha(org_id);
 IF least(pago.fecha_pago,p_fecha)<=cierre THEN RAISE EXCEPTION 'LC_PAGO_CERRADO'; END IF;
 IF pago.fecha_pago<anterior.fecha_saldo_inicial OR p_fecha<destino.fecha_saldo_inicial
   OR least(pago.fecha_pago,p_fecha)<inicio THEN RAISE EXCEPTION 'LC_PAGO_APERTURA'; END IF;
 SELECT f.* INTO factura FROM public.proveedor_facturas f WHERE f.id=pago.proveedor_factura_id AND f.organization_id=org_id
   AND f.deleted_at IS NULL AND f.estado<>'Cancelada' AND f.estado_aprobacion='aprobada' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_PAGO_INCOMPATIBLE'; END IF;
 IF p_fecha IS NULL OR greatest(pago.fecha_pago,p_fecha)>public.fecha_negocio_mx()
   OR (p_fecha<>pago.fecha_pago AND (pago.moneda<>'MXN' OR factura.moneda<>'MXN'))
   THEN RAISE EXCEPTION 'LC_PAGO_FECHA'; END IF;
 IF EXISTS(SELECT FROM public.embarques e WHERE e.id=factura.embarque_id
   AND e.organization_id=org_id AND e.estado='Por liquidar' FOR SHARE) THEN RAISE EXCEPTION 'LC_PAGO_EMBARQUE'; END IF;
 FOR mov IN SELECT m.* FROM public.bbva_movimientos m WHERE m.organization_id=org_id
   AND (m.pago_proveedor_id=p_pago OR m.hash_dedupe='pago-'||p_pago::text) ORDER BY m.id FOR UPDATE
 LOOP
   IF cargo.id IS NOT NULL OR mov.deleted_at IS NOT NULL OR mov.origen<>'sistema' OR mov.estado_conciliacion<>'Conciliado'
     OR mov.pago_proveedor_id IS DISTINCT FROM p_pago OR mov.hash_dedupe<>'pago-'||p_pago::text
     OR mov.cuenta_bancaria_id<>origen OR mov.fecha<>pago.fecha_pago OR mov.cargo<>pago.monto
     OR mov.abono<>0 OR mov.saldo IS NOT NULL OR num_nonnulls(mov.pago_factura_id,
       mov.pago_proveedor_lote_id,mov.pago_factura_lote_id,mov.traspaso_id,mov.anticipo_proveedor_id)>0
     OR EXISTS (SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=mov.id
       AND a.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id))
     THEN RAISE EXCEPTION 'LC_PAGO_VINCULO'; END IF;
   cargo:=mov;
 END LOOP;
 IF cargo.id IS NULL THEN RAISE EXCEPTION 'LC_PAGO_VINCULO'; END IF;
 IF origen=p_cuenta AND pago.fecha_pago=p_fecha THEN
   RETURN jsonb_build_object('estado','sin_cambios','movimiento',cargo.id);
 END IF;
 IF EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.organization_id=org_id AND m.id<>cargo.id
   AND m.cuenta_bancaria_id=p_cuenta AND m.fecha=p_fecha AND m.cargo=pago.monto
   AND (m.deleted_at IS NULL OR public.lp_day(m.deleted_at)>p_fecha)) THEN RAISE EXCEPTION 'LC_PAGO_DUPLICADO'; END IF;
 -- Exigir un único cargo de PDF verificado, por entidad, moneda, importe y fecha exactos.
 BEGIN
   SELECT b.* INTO STRICT evidencia FROM public.banco_evidencias b
     JOIN public.banco_estados d ON d.organization_id=org_id AND d.cuenta_id=b.cuenta_id AND d.digest=b.origen
       AND d.motivo_retiro IS NULL AND d.moneda=b.moneda AND b.fecha BETWEEN d.desde AND d.hasta
     JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
     WHERE b.organization_id=org_id AND b.cuenta_id=p_cuenta AND b.fecha=p_fecha
       AND b.moneda=pago.moneda::text AND b.importe=-pago.monto FOR SHARE OF b,d,v;
 EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'LC_PAGO_SOPORTE';
 END;
 SELECT r.* INTO revision FROM public.banco_revision r WHERE r.evidencia_id=evidencia.id ORDER BY r.id DESC LIMIT 1;
 IF NOT FOUND OR revision.historica OR revision.aclaracion OR revision.naturaleza NOT IN ('Costo','Gasto','Activo')
   OR revision.soporte NOT IN ('CFDI','Invoice extranjera','Contrato','Orden bancaria','Pedimento')
   THEN RAISE EXCEPTION 'LC_PAGO_CLASIFICACION'; END IF;
 IF EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=evidencia.id
       AND a.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id))
   THEN RAISE EXCEPTION 'LC_PAGO_VINCULO'; END IF;
 PERFORM 1 FROM public.lp_outbox q WHERE q.org=org_id AND ((q.kind='payment' AND q.source=p_pago::text)
   OR (q.kind='rep' AND q.source='supplier:'||p_pago::text))
   AND (q.attempts<>0 OR q.status<>'queued' OR q.payload IS NOT NULL OR q.poliza_id IS NOT NULL) FOR UPDATE;
 IF FOUND THEN RAISE EXCEPTION 'LC_PAGO_ENVIADO'; END IF;
 corte:=greatest(p_fecha,pago.fecha_pago);
 saldo_a:=public.saldo_cuenta_bancaria(origen); saldo_b:=public.saldo_cuenta_bancaria(p_cuenta);
 historico_a:=public.lp_bank_at(org_id,origen,corte); historico_b:=public.lp_bank_at(org_id,p_cuenta,corte);
 variacion:=CASE WHEN origen=p_cuenta THEN 0 ELSE pago.monto END;
 IF num_nonnulls(saldo_a,saldo_b,historico_a,historico_b)<>4 OR saldo_b-variacion<least(0,saldo_b)
   OR historico_b-variacion<least(0,historico_b) THEN RAISE EXCEPTION 'LC_PAGO_SALDO'; END IF;
 -- Comprobar cada corte afectado, incluidos días intermedios. Agrupar eventos evita
 -- recorrer días sin actividad. La fecha de baja deja de sumar el apunte en lp_bank_at.
 IF (origen<>p_cuenta OR p_fecha<pago.fecha_pago) AND EXISTS (
   WITH apuntes AS (
     SELECT m.fecha,m.abono-m.cargo AS neto,public.lp_day(m.deleted_at) AS baja
     FROM public.bbva_movimientos m WHERE m.organization_id=org_id AND m.cuenta_bancaria_id=p_cuenta
       AND m.fecha>=destino.fecha_saldo_inicial
   ), eventos AS (
     SELECT p_fecha AS dia,0::numeric AS vigente,0::numeric AS historico
     UNION ALL
     SELECT fecha,CASE WHEN baja IS NULL THEN neto ELSE 0 END,CASE WHEN baja IS NULL OR baja>fecha THEN neto ELSE 0 END
     FROM apuntes
     UNION ALL SELECT baja,0,-neto FROM apuntes WHERE baja>fecha
   ), cortes AS (
     SELECT dia,destino.saldo_inicial+sum(sum(vigente)) OVER (ORDER BY dia) AS saldo_vigente,
       destino.saldo_inicial+sum(sum(historico)) OVER (ORDER BY dia) AS saldo_historico
     FROM eventos GROUP BY dia
   )
   SELECT FROM cortes WHERE dia>=p_fecha AND (origen<>p_cuenta OR dia<pago.fecha_pago)
     AND least(saldo_vigente,saldo_historico)<pago.monto
 ) THEN RAISE EXCEPTION 'LC_PAGO_SALDO'; END IF;
 huella:=encode(sha256(convert_to(jsonb_build_array(actor,perfil,pago,cargo,anterior,destino,factura,
   p_fecha,evidencia,revision,saldo_a,saldo_b,historico_a,historico_b)::text,'UTF8')),'hex');
 IF p_version IS NULL THEN
   RETURN jsonb_build_object('estado','propuesta','version',huella,'origen',origen,'fecha',pago.fecha_pago,
     'factura',factura.id,'importe',pago.monto,'moneda',pago.moneda,'referencia',evidencia.referencia,
     'concepto',evidencia.concepto,'saldoOrigen',saldo_a,'saldoDestino',saldo_b);
 END IF;
 IF p_version<>huella THEN RAISE EXCEPTION 'LC_PAGO_VERSION'; END IF;
 IF coalesce(length(btrim(p_motivo)),0) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'LC_PAGO_MOTIVO'; END IF;
 UPDATE public.pagos_proveedor SET cuenta_bancaria_id=p_cuenta,fecha_pago=p_fecha
   WHERE id=p_pago AND organization_id=org_id RETURNING * INTO STRICT despues;
 UPDATE public.bbva_movimientos SET cuenta_bancaria_id=p_cuenta,fecha=p_fecha
   WHERE id=cargo.id AND organization_id=org_id RETURNING * INTO STRICT corregido;
 SELECT count(*) INTO n FROM public.bbva_movimientos m WHERE m.organization_id=org_id
   AND (m.pago_proveedor_id=p_pago OR m.hash_dedupe='pago-'||p_pago::text);
 IF n<>1 OR despues.cuenta_bancaria_id IS DISTINCT FROM p_cuenta OR despues.fecha_pago IS DISTINCT FROM p_fecha
   OR corregido.cuenta_bancaria_id IS DISTINCT FROM p_cuenta OR corregido.fecha IS DISTINCT FROM p_fecha
   OR (to_jsonb(pago)-'cuenta_bancaria_id'-'fecha_pago'-'updated_at') IS DISTINCT FROM
      (to_jsonb(despues)-'cuenta_bancaria_id'-'fecha_pago'-'updated_at')
   OR (to_jsonb(cargo)-'cuenta_bancaria_id'-'fecha'-'updated_at') IS DISTINCT FROM
      (to_jsonb(corregido)-'cuenta_bancaria_id'-'fecha'-'updated_at')
   OR public.saldo_cuenta_bancaria(origen) IS DISTINCT FROM saldo_a+variacion
   OR public.saldo_cuenta_bancaria(p_cuenta) IS DISTINCT FROM saldo_b-variacion
   OR public.lp_bank_at(org_id,origen,corte) IS DISTINCT FROM historico_a+variacion
   OR public.lp_bank_at(org_id,p_cuenta,corte) IS DISTINCT FROM historico_b-variacion
   THEN RAISE EXCEPTION 'LC_PAGO_RESULTADO'; END IF;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(org_id,actor,'corregir_pago_proveedor','tesoreria',p_pago,'Cuenta o fecha de pago',
   jsonb_build_object('anterior',origen,'nueva',p_cuenta,'fecha_anterior',pago.fecha_pago,'fecha',p_fecha,
     'motivo',btrim(p_motivo),'perfil',perfil,'movimiento',cargo.id,'version',huella,'evidencia',evidencia.id,
     'saldo_origen',saldo_a,'saldo_destino',saldo_b,'variacion',variacion));
 RETURN jsonb_build_object('estado','registrado','movimiento',cargo.id);
END $$;
