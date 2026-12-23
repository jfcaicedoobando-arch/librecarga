-- Evitar que el editor anterior dé de baja hoy un cargo y vuelva a sumarlo en el mismo corte pasado.
-- Mantener las demás validaciones, firmas y permisos de la RPC de edición.
DO $edicion$
DECLARE
 cuerpo text:=pg_get_functiondef('public.actualizar_pago_proveedor_atomico(uuid,date,numeric,text,numeric,text,text,uuid,text,numeric,timestamptz)'::regprocedure);
 punto text:='  UPDATE public.pagos_proveedor SET';
BEGIN
 IF array_length(string_to_array(cuerpo,punto),1)<>2 THEN RAISE EXCEPTION 'LC_PAGO_EDICION_INESPERADA'; END IF;
 EXECUTE replace(cuerpo,punto,$nuevo$
  IF v_pago.cuenta_bancaria_id IS NOT NULL AND EXISTS (
    SELECT FROM public.lp_connections c WHERE c.org=v_org AND c.conciliacion_2027 FOR SHARE
  ) THEN RAISE EXCEPTION 'LC_PAGO_CORRECCION_BANCARIA: Abre la corrección bancaria en el detalle de la factura.'; END IF;
$nuevo$ || punto);
END $edicion$;
--> statement-breakpoint
-- La política de escritura general no puede saltarse la vista previa mediante UPDATE directo.
-- INVOKER permite distinguir ese acceso de las RPC financieras que ejecuta el propietario.
CREATE FUNCTION public._banco_guard_edicion_directa()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user NOT IN ('postgres','supabase_admin','service_role')
   AND public.conciliacion_habilitada(OLD.organization_id)
   THEN RAISE EXCEPTION 'LC_PAGO_CORRECCION_BANCARIA' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._banco_guard_edicion_directa() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER banco_guard_edicion_pago BEFORE UPDATE OF cuenta_bancaria_id,fecha_pago,monto,moneda
 ON public.pagos_proveedor FOR EACH ROW WHEN (OLD.cuenta_bancaria_id IS NOT NULL AND
   (OLD.cuenta_bancaria_id,OLD.fecha_pago,OLD.monto,OLD.moneda) IS DISTINCT FROM
   (NEW.cuenta_bancaria_id,NEW.fecha_pago,NEW.monto,NEW.moneda)) EXECUTE FUNCTION public._banco_guard_edicion_directa();
CREATE TRIGGER banco_guard_edicion_cobro BEFORE UPDATE OF cuenta_bancaria_id,fecha_pago,monto,moneda
 ON public.pagos_factura FOR EACH ROW WHEN (
   (OLD.cuenta_bancaria_id,OLD.fecha_pago,OLD.monto,OLD.moneda) IS DISTINCT FROM
   (NEW.cuenta_bancaria_id,NEW.fecha_pago,NEW.monto,NEW.moneda)) EXECUTE FUNCTION public._banco_guard_edicion_directa();
CREATE TRIGGER banco_guard_edicion_movimiento BEFORE UPDATE OF cuenta_bancaria_id,fecha,cargo,abono
 ON public.bbva_movimientos FOR EACH ROW WHEN ((OLD.pago_proveedor_id IS NOT NULL OR OLD.pago_factura_id IS NOT NULL)
   AND (OLD.cuenta_bancaria_id,OLD.fecha,OLD.cargo,OLD.abono) IS DISTINCT FROM
   (NEW.cuenta_bancaria_id,NEW.fecha,NEW.cargo,NEW.abono)) EXECUTE FUNCTION public._banco_guard_edicion_directa();
--> statement-breakpoint
-- Una corrección bancaria no concilia, no sustituye apuntes ni cambia la factura o el importe.
CREATE FUNCTION public.banco_corregir_pago_proveedor(p_pago uuid,p_cuenta uuid,p_fecha date,p_version text,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 IF p_fecha IS NULL OR p_fecha<factura.fecha_emision OR greatest(pago.fecha_pago,p_fecha)>public.fecha_negocio_mx()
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.banco_corregir_pago_proveedor(uuid,uuid,date,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_corregir_pago_proveedor(uuid,uuid,date,text,text) TO authenticated;
