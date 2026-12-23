-- Corrección acotada al piloto en pausa. La versión calculada en la vista previa
-- amarra cobro, apunte y cuentas a la misma decisión. Nunca corrige un PDF.
CREATE FUNCTION public.banco_corregir_cobro(p_pago uuid, p_cuenta uuid, p_version text, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  org_id uuid:=public.org_scope(); actor uuid:=auth.uid(); perfil text;
  cobro public.pagos_factura; mov public.bbva_movimientos; destino public.cuentas_bancarias;
  anterior public.cuentas_bancarias; origen uuid; version_actual text; resultado jsonb;
  estado_embarque text; cierre date; mov_id uuid; n int; despues public.pagos_factura;
BEGIN
  SELECT om.role::text INTO perfil FROM public.organization_members om
    WHERE om.organization_id=org_id AND om.user_id=actor
      AND om.role::text IN ('admin','admin_org','contador','tesorero') FOR SHARE;
  IF actor IS NULL OR org_id IS NULL OR perfil IS NULL OR public.rls_tenant_scope_ok(org_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'LC_COBRO_PERMISO' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.lp_connections c WHERE c.org=org_id AND c.conciliacion_2027
    AND c.state='paused' AND c.history_month IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_COBRO_PAUSA'; END IF;
  SELECT p.* INTO cobro FROM public.pagos_factura p
    WHERE p.id=p_pago AND p.organization_id=org_id AND p.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR cobro.lote_id IS NOT NULL OR cobro.rep_cancelado_en IS NOT NULL
     OR cobro.estado_rep NOT IN ('Timbrado','NoAplica','Pendiente')
     OR cobro.facturapi_rep_claim_at IS NOT NULL OR cobro.facturapi_rep_pendiente_id IS NOT NULL
     OR cobro.rep_cancellation_status<>'none' OR lower(btrim(cobro.forma_pago)) IN ('01','efectivo')
     OR cobro.fecha_pago>public.fecha_negocio_mx() OR NOT EXISTS (
       SELECT FROM public.facturas f WHERE f.id=cobro.factura_id AND f.organization_id=org_id
       AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Sustituida','Borrador','Por timbrar')
     ) THEN RAISE EXCEPTION 'LC_COBRO_INCOMPATIBLE'; END IF;
  -- Una edición de cobro también dispara el autocierre del embarque. Evitar ese
  -- efecto ajeno a una corrección de banco y serializar con el cambio de estado.
  SELECT e.estado::text INTO estado_embarque FROM public.facturas f JOIN public.embarques e ON e.id=f.embarque_id AND e.organization_id=f.organization_id
    WHERE f.organization_id=org_id AND f.id=cobro.factura_id FOR SHARE OF f,e;
  IF estado_embarque='Por liquidar' THEN RAISE EXCEPTION 'LC_COBRO_EMBARQUE'; END IF;
  cierre:=public.cierre_periodo_fecha(org_id);
  IF cobro.fecha_pago<=cierre THEN RAISE EXCEPTION 'LC_COBRO_CERRADO'; END IF;
  origen:=cobro.cuenta_bancaria_id;
  PERFORM 1 FROM public.cuentas_bancarias c WHERE c.organization_id=org_id
    AND c.id IN (origen,p_cuenta) ORDER BY c.id FOR UPDATE;
  SELECT c.* INTO destino FROM public.cuentas_bancarias c WHERE c.id=p_cuenta
    AND c.organization_id=org_id AND c.activa AND c.deleted_at IS NULL AND c.moneda=cobro.moneda;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_COBRO_DESTINO'; END IF;
  IF origen IS NOT NULL THEN
    SELECT c.* INTO anterior FROM public.cuentas_bancarias c WHERE c.id=origen
      AND c.organization_id=org_id AND c.activa AND c.deleted_at IS NULL AND c.moneda=cobro.moneda;
    IF NOT FOUND THEN RAISE EXCEPTION 'LC_COBRO_ORIGEN'; END IF;
  END IF;
  IF cobro.fecha_pago<destino.fecha_saldo_inicial OR cobro.fecha_pago<anterior.fecha_saldo_inicial
    THEN RAISE EXCEPTION 'LC_COBRO_APERTURA'; END IF;
  -- Nunca reasignar una aplicación de extracto, una transferencia o un espejo ambiguo.
  FOR mov IN SELECT m.* FROM public.bbva_movimientos m WHERE m.organization_id=org_id
      AND (m.pago_factura_id=p_pago OR m.hash_dedupe='cobro-'||p_pago::text)
      ORDER BY m.id FOR UPDATE
  LOOP
    IF mov_id IS NOT NULL OR mov.deleted_at IS NOT NULL OR origen IS NULL
       OR mov.origen<>'sistema' OR mov.estado_conciliacion<>'Conciliado'
       OR mov.pago_factura_id IS DISTINCT FROM p_pago OR mov.hash_dedupe<>'cobro-'||p_pago::text
       OR mov.cuenta_bancaria_id<>origen OR mov.fecha<>cobro.fecha_pago OR mov.abono<>cobro.monto
       OR mov.cargo<>0 OR mov.saldo IS NOT NULL OR num_nonnulls(mov.pago_proveedor_id,
         mov.pago_proveedor_lote_id,mov.pago_factura_lote_id,mov.traspaso_id,mov.anticipo_proveedor_id)>0
       OR EXISTS (SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=mov.id
         AND a.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id))
       THEN RAISE EXCEPTION 'LC_COBRO_VINCULO'; END IF;
    mov_id:=mov.id;
  END LOOP;
  IF (origen IS NULL)<>(mov_id IS NULL) THEN RAISE EXCEPTION 'LC_COBRO_VINCULO'; END IF;
  IF origen=p_cuenta THEN
    RETURN jsonb_build_object('estado','sin_cambios','movimiento',mov_id);
  END IF;
  IF EXISTS (SELECT FROM public.bbva_movimientos m WHERE m.organization_id=org_id
      AND m.cuenta_bancaria_id=p_cuenta AND m.deleted_at IS NULL AND m.fecha=cobro.fecha_pago
      AND m.abono=cobro.monto AND m.origen='estado_cuenta') THEN RAISE EXCEPTION 'LC_COBRO_IMPORTADO'; END IF;
  PERFORM 1 FROM public.lp_outbox q WHERE q.org=org_id AND q.kind IN ('receipt','rep') AND q.source=p_pago::text
    AND (q.attempts<>0 OR q.status<>'queued' OR q.payload IS NOT NULL OR q.poliza_id IS NOT NULL) FOR UPDATE;
  IF FOUND THEN RAISE EXCEPTION 'LC_COBRO_ENVIADO'; END IF;
  version_actual:=encode(sha256(convert_to(jsonb_build_array(actor,perfil,cobro,mov,anterior,destino)::text,'UTF8')),'hex');
  IF p_version IS NULL THEN
    RETURN jsonb_build_object('estado','propuesta','version',version_actual,'origen',origen,
      'movimiento',mov_id,'fecha',cobro.fecha_pago,'importe',cobro.monto,'moneda',cobro.moneda);
  END IF;
  IF p_version<>version_actual THEN RAISE EXCEPTION 'LC_COBRO_VERSION'; END IF;
  IF coalesce(length(btrim(p_motivo)),0) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'LC_COBRO_MOTIVO'; END IF;
  UPDATE public.pagos_factura SET cuenta_bancaria_id=p_cuenta WHERE id=p_pago AND organization_id=org_id
    RETURNING * INTO STRICT despues;
  IF (to_jsonb(cobro)-'cuenta_bancaria_id'-'updated_at') IS DISTINCT FROM
     (to_jsonb(despues)-'cuenta_bancaria_id'-'updated_at') OR despues.cuenta_bancaria_id IS DISTINCT FROM p_cuenta
     THEN RAISE EXCEPTION 'LC_COBRO_INCOMPATIBLE'; END IF;
  IF mov_id IS NULL THEN
    resultado:=public.asegurar_movimiento_cobro_factura(p_pago);
    IF (resultado->>'creado') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'LC_COBRO_VINCULO'; END IF;
    mov_id:=(resultado->>'movimiento_id')::uuid;
  ELSE
    -- Conservar identidad y fecha. Dar de baja hoy y recrear con fecha pasada
    -- duplicaría el saldo de cierre en lp_bank_at.
    UPDATE public.bbva_movimientos SET cuenta_bancaria_id=p_cuenta WHERE id=mov_id AND organization_id=org_id;
  END IF;
  SELECT count(*) INTO n FROM public.bbva_movimientos m WHERE m.organization_id=org_id
    AND m.deleted_at IS NULL AND (m.pago_factura_id=p_pago OR m.hash_dedupe='cobro-'||p_pago::text);
  IF n<>1 OR NOT EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.id=mov_id AND m.pago_factura_id=p_pago
    AND m.organization_id=org_id AND m.cuenta_bancaria_id=p_cuenta AND m.origen='sistema'
    AND m.deleted_at IS NULL AND m.abono=cobro.monto AND m.fecha=cobro.fecha_pago)
    THEN RAISE EXCEPTION 'LC_COBRO_VINCULO'; END IF;
  -- La bitácora general permite advertencias sin abortar. Aquí la evidencia es obligatoria.
  INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
  VALUES(org_id,actor,'corregir_cuenta_cobro','tesoreria',p_pago,'Cuenta de cobro',
    jsonb_build_object('anterior',origen,'nueva',p_cuenta,'fecha',cobro.fecha_pago,'motivo',btrim(p_motivo),
      'perfil',perfil,'movimiento',mov_id,'version',version_actual));
  RETURN jsonb_build_object('estado','registrado','movimiento',mov_id);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.banco_corregir_cobro(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_corregir_cobro(uuid,uuid,text,text) TO authenticated;
