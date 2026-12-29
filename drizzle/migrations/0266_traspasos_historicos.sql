-- Dos movimientos históricos probados por dos renglones BBVA vigentes. Ninguna
-- excepción al control de saldo de registrar_traspaso_bancario ni a las ACL de Tesorería.
CREATE TABLE public.fx_traspasos (
 traspaso uuid PRIMARY KEY REFERENCES public.traspasos_bancarios(id),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 cargo uuid NOT NULL REFERENCES public.banco_evidencias(id),
 abono uuid NOT NULL REFERENCES public.banco_evidencias(id),
 solicitud uuid NOT NULL UNIQUE,
 actor uuid NOT NULL,
 peticion text NOT NULL,
 vista jsonb NOT NULL,
 acuse jsonb,
 creado timestamptz NOT NULL DEFAULT now(),
 revertido timestamptz,
 reversor uuid,
 motivo text,
 CHECK (cargo<>abono),
 CHECK (num_nonnulls(revertido,reversor,motivo) IN (0,3))
);
ALTER TABLE public.fx_traspasos ENABLE ROW LEVEL SECURITY;
CREATE POLICY fx_traspasos_scope ON public.fx_traspasos AS RESTRICTIVE TO authenticated
 USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON TABLE public.fx_traspasos FROM PUBLIC,anon,authenticated,service_role;
CREATE UNIQUE INDEX fx_cargo ON public.fx_traspasos(cargo);
CREATE UNIQUE INDEX fx_abono ON public.fx_traspasos(abono);
CREATE INDEX fx_empresa ON public.fx_traspasos(organization_id);
--> statement-breakpoint
-- La marca sólo se inserta al completar ambas aplicaciones. Antes de la
-- reversión conjunta se registra su motivo en esta misma transacción. Las RPC
-- ordinarias no pueden separar el par ni cancelar una de sus patas.
CREATE FUNCTION public._fx_proteger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE llave uuid; linea uuid; baja boolean:=false;
BEGIN
 IF TG_TABLE_NAME='banco_revision' OR TG_TABLE_NAME='banco_aplicaciones' THEN
   linea:=NEW.evidencia_id;
   IF EXISTS (SELECT FROM public.fx_traspasos f WHERE linea IN (f.cargo,f.abono) AND f.revertido IS NULL)
   THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
   RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='traspasos_bancarios' THEN
   llave:=OLD.id;
   IF TG_OP='UPDATE' THEN
     baja:=OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND NEW.estado='Cancelado';
   END IF;
 ELSE
   IF TG_OP<>'DELETE' AND NEW.traspaso_id IS NOT NULL AND
     (TG_OP='INSERT' OR OLD.traspaso_id IS DISTINCT FROM NEW.traspaso_id)
     AND EXISTS(SELECT FROM public.fx_traspasos f WHERE f.traspaso=NEW.traspaso_id)
   THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
   IF TG_OP='INSERT' THEN RETURN NEW; END IF;
   llave:=OLD.traspaso_id;
   IF TG_OP='UPDATE' THEN baja:=OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL; END IF;
 END IF;
 IF llave IS NOT NULL AND EXISTS(SELECT FROM public.fx_traspasos f WHERE f.traspaso=llave
   AND (f.revertido IS NULL OR NOT baja))
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._fx_proteger() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fx_proteger_traspaso BEFORE UPDATE OR DELETE ON public.traspasos_bancarios FOR EACH ROW EXECUTE FUNCTION public._fx_proteger();
CREATE TRIGGER fx_proteger_apunte BEFORE INSERT OR UPDATE OR DELETE ON public.bbva_movimientos FOR EACH ROW EXECUTE FUNCTION public._fx_proteger();
CREATE TRIGGER fx_proteger_par BEFORE INSERT ON public.banco_revision FOR EACH ROW EXECUTE FUNCTION public._fx_proteger();
CREATE TRIGGER fx_proteger_aplicacion BEFORE INSERT ON public.banco_aplicaciones FOR EACH ROW EXECUTE FUNCTION public._fx_proteger();
--> statement-breakpoint
-- Tomar exclusivamente la versión vigente del PDF, con identidad, fecha,
-- signo, importe y referencia del renglón. No usar importaciones auxiliares.
CREATE FUNCTION public._fx_lineas(p_org uuid,p_inicio date,p_fin date)
RETURNS SETOF public.banco_evidencias LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT e.* FROM public.banco_evidencias e
 JOIN public.cuentas_bancarias c ON c.id=e.cuenta_id AND c.organization_id=p_org
   AND c.moneda::text=e.moneda AND c.activa AND c.deleted_at IS NULL
   AND upper(btrim(c.banco)) ~ '^BBVA( |$)'
 JOIN public.banco_estados d ON d.cuenta_id=c.id AND d.organization_id=p_org AND d.moneda=e.moneda
   AND d.digest=e.origen AND d.motivo_retiro IS NULL AND e.fecha BETWEEN d.desde AND d.hasta
 JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
 WHERE e.organization_id=p_org AND e.fecha BETWEEN p_inicio AND p_fin AND e.moneda IN ('USD','MXN')
   AND e.referencia ~ '^[0-9]+[.]0177[.]01$'
   AND e.concepto=CASE WHEN e.importe<0 THEN 'E62 TRASPASO ENTRE CUENTAS' ELSE 'E57 TRASPASO ENTRE CUENTAS' END
   AND (SELECT count(*)=1 AND bool_and(l.date=e.fecha AND l.amount=e.importe
       AND l.reference=e.referencia AND l.description=e.concepto) FROM
     jsonb_to_recordset(v.lectura->'lines') l(id uuid,date date,amount numeric,reference text,description text) WHERE l.id=e.id)
$$;
REVOKE ALL ON FUNCTION public._fx_lineas(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_extremo(e public.banco_evidencias) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('cuenta',c.id,'alias',c.alias,'moneda',e.moneda,'linea',e.id,'importe',abs(e.importe),
   'statementId',d.id,'version',d.version,'pendiente',abs(e.importe)-coalesce((
    SELECT sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END)
    FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id),0))
 FROM public.cuentas_bancarias c JOIN public.banco_estados d ON d.cuenta_id=c.id AND d.organization_id=c.organization_id
 WHERE d.digest=e.origen AND c.id=e.cuenta_id AND c.organization_id=e.organization_id
$$;
REVOKE ALL ON FUNCTION public._fx_extremo(public.banco_evidencias) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Los saldos del auxiliar se muestran a hoy, sin mover el corte de apertura.
CREATE FUNCTION public._fx_periodo(p_org uuid,p_fecha date,p_origen uuid,p_destino uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_fecha<public.fecha_negocio_mx() AND p_fecha>coalesce(public.cierre_periodo_fecha(p_org),'-infinity'::date)
   AND EXISTS(SELECT FROM public.lp_connections l WHERE l.org=p_org AND l.conciliacion_2027
     AND l.state='paused' AND l.history_month IS NULL AND p_fecha>=l.cutoff)
   AND (SELECT count(*)=2 FROM public.cuentas_bancarias c WHERE c.organization_id=p_org
     AND c.id IN(p_origen,p_destino) AND c.activa AND c.deleted_at IS NULL AND c.fecha_saldo_inicial<=p_fecha)
$$;
REVOKE ALL ON FUNCTION public._fx_periodo(uuid,date,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_par(e public.banco_evidencias) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 grupo uuid[]; otro public.banco_evidencias; sale public.banco_evidencias; entra public.banco_evidencias;
 a jsonb; b jsonb; tc numeric; ficha public.fx_traspasos; folio text;
 estado text:='disponible'; aviso text; apuntes int; ref text:=e.referencia;
 candidatos uuid[]; previo uuid;
BEGIN
 SELECT array_agg(x.id ORDER BY x.id) INTO grupo FROM public._fx_lineas(e.organization_id,e.fecha,e.fecha) x
   WHERE x.referencia=ref;
 IF cardinality(grupo)=2 THEN
   SELECT * INTO otro FROM public.banco_evidencias x WHERE x.id=ANY(grupo) AND x.id<>e.id
     AND x.organization_id=e.organization_id AND x.cuenta_id<>e.cuenta_id
     AND sign(x.importe)<>sign(e.importe) AND x.moneda<>e.moneda;
 END IF;
 IF otro.id IS NULL THEN
   IF cardinality(grupo)=2 AND EXISTS(SELECT FROM public.banco_evidencias x WHERE x.id=ANY(grupo)
     AND x.id<>e.id AND x.moneda=e.moneda) THEN RETURN NULL; END IF;
   RETURN jsonb_build_object('cuenta',e.cuenta_id,'linea',e.id,'contraparte',NULL,'fecha',e.fecha,
     'referencia',ref,'origen',public._fx_extremo(e),'destino',NULL,'tipoCambio',NULL,
     'estado',CASE WHEN cardinality(grupo)=1 THEN 'parcial' ELSE 'ambiguo' END,
     'aviso','Se necesita una sola salida y una sola entrada con la misma fecha y referencia.');
 END IF;
 IF e.importe<0 THEN sale:=e; entra:=otro; ELSE sale:=otro; entra:=e; END IF;
 a:=public._fx_extremo(sale); b:=public._fx_extremo(entra);
 tc:=round(CASE WHEN sale.moneda='USD' THEN entra.importe/-sale.importe ELSE -sale.importe/entra.importe END,8);
 SELECT * INTO ficha FROM public.fx_traspasos f WHERE f.organization_id=e.organization_id AND f.cargo=sale.id AND f.abono=entra.id;
 -- También cuentan los ignorados. No generar una segunda salida o entrada
 -- por no encontrar un vínculo al PDF o por estar sin conciliar.
 SELECT count(DISTINCT m.cuenta_bancaria_id) INTO apuntes FROM public.bbva_movimientos m
   WHERE m.organization_id=e.organization_id AND m.deleted_at IS NULL
   AND ((m.cuenta_bancaria_id=sale.cuenta_id AND m.cargo=-sale.importe AND abs(m.fecha-e.fecha)<=4)
     OR (m.cuenta_bancaria_id=entra.cuenta_id AND m.abono=entra.importe AND abs(m.fecha-e.fecha)<=4)
     OR (m.cuenta_bancaria_id IN (sale.cuenta_id,entra.cuenta_id) AND btrim(m.referencia)=ref));
 -- Una transferencia puede haber sido capturada en una fecha contigua. Su
 -- identidad exige ambas cuentas y ambos importes. Dos apuntes sueltos de
 -- terceros, aunque coincidan, jamás acreditan que exista tal transferencia.
 SELECT array_agg(t.id ORDER BY t.id) INTO candidatos FROM public.traspasos_bancarios t
   WHERE t.organization_id=e.organization_id AND t.deleted_at IS NULL AND t.estado='Registrado'
     AND t.cuenta_origen_id=sale.cuenta_id AND t.cuenta_destino_id=entra.cuenta_id
     AND t.moneda_origen::text=sale.moneda AND t.moneda_destino::text=entra.moneda
     AND t.monto_origen=-sale.importe AND t.monto_destino=entra.importe
     AND (btrim(t.referencia)=ref OR abs(t.fecha-e.fecha)<=4);
 IF ficha.traspaso IS NOT NULL THEN
   SELECT t.folio INTO folio FROM public.traspasos_bancarios t WHERE t.id=ficha.traspaso AND t.organization_id=e.organization_id;
   estado:=CASE WHEN ficha.revertido IS NULL THEN 'registrado' ELSE 'revertido' END;
   previo:=ficha.traspaso;
 ELSIF cardinality(candidatos)=1 THEN
   previo:=candidatos[1];
   SELECT t.folio INTO folio FROM public.traspasos_bancarios t WHERE t.id=previo AND t.organization_id=e.organization_id;
   estado:='existente'; aviso:='Ya hay un traspaso con ambas cuentas e importes. Revisa su fecha y las aplicaciones.';
 ELSIF cardinality(candidatos)>1 OR apuntes=2 OR EXISTS(
   SELECT FROM public.traspasos_bancarios t WHERE t.organization_id=e.organization_id AND t.deleted_at IS NULL
     AND t.estado='Registrado' AND (t.cuenta_origen_id IN(sale.cuenta_id,entra.cuenta_id)
       OR t.cuenta_destino_id IN(sale.cuenta_id,entra.cuenta_id)) AND btrim(t.referencia)=ref) THEN
   estado:='ambiguo'; aviso:='Existen registros coincidentes. Hay que verificar su origen y la contraparte.';
 ELSIF apuntes=1 OR (a->>'pendiente')::numeric<>-sale.importe OR (b->>'pendiente')::numeric<>entra.importe THEN
   estado:='parcial'; aviso:='Hay un movimiento o vínculo previo. Revisa las dos cuentas.';
 ELSIF NOT public._fx_periodo(e.organization_id,e.fecha,sale.cuenta_id,entra.cuenta_id) THEN
   estado:='bloqueado'; aviso:='Revisa el periodo, las aperturas y la pausa de sincronización.';
 ELSIF tc NOT BETWEEN 5 AND 40 OR
   (sale.moneda='USD' AND round(-sale.importe*tc,2)<>entra.importe) OR
   (sale.moneda='MXN' AND (round(entra.importe*tc,2)<>-sale.importe OR round(-sale.importe/tc,2)<>entra.importe)) THEN
   estado:='ambiguo'; aviso:='No se reproducen los dos importes al centavo con una paridad de hasta ocho decimales.';
 ELSIF EXISTS (SELECT FROM unnest(grupo) g(id) CROSS JOIN LATERAL (
    SELECT * FROM public.banco_revision r WHERE r.evidencia_id=g.id ORDER BY r.id DESC LIMIT 1
   ) u WHERE u.historica OR u.aclaracion OR u.contraparte IS NOT NULL OR u.naturaleza NOT IN ('Traspaso','Por identificar')) THEN
   estado:='ambiguo'; aviso:='Revisa la clasificación o la contraparte previa.';
 END IF;
 RETURN jsonb_build_object('cuenta',e.cuenta_id,'linea',e.id,'contraparte',otro.id,'fecha',e.fecha,'referencia',ref,
   'origen',a,'destino',b,'tipoCambio',tc,'estado',estado,'traspaso',previo,'folio',folio,'aviso',aviso);
END $$;
REVOKE ALL ON FUNCTION public._fx_par(public.banco_evidencias) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_pares(p_org uuid,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE cuenta uuid:=(p_datos->>'cuenta')::uuid; linea uuid:=(p_datos->>'linea')::uuid;
 inicio date:=(p_datos->>'inicio')::date; fin date:=(p_datos->>'fin')::date; pares jsonb;
BEGIN
 IF inicio IS NULL OR fin IS NULL OR fin-inicio NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 IF NOT EXISTS(SELECT FROM public.cuentas_bancarias c WHERE c.id=cuenta AND c.organization_id=p_org
   AND c.activa AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 WITH filas AS MATERIALIZED (
   SELECT public._fx_par(x) par,x.fecha,x.id FROM public._fx_lineas(p_org,inicio,fin) x
   WHERE x.cuenta_id=cuenta AND (linea IS NULL OR x.id=linea) ORDER BY x.fecha,x.id LIMIT 101
 )
 SELECT coalesce(jsonb_agg(par ORDER BY fecha,id),'[]') INTO pares FROM filas WHERE par IS NOT NULL;
 RETURN jsonb_build_object('pares',pares-100,'truncado',jsonb_array_length(pares)>100);
EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'LC_FX_DATOS';
END $$;
REVOKE ALL ON FUNCTION public._fx_pares(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_vista(p_org uuid,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 dia date; e public.banco_evidencias; par jsonb; x public.banco_evidencias; lado text; saldo numeric; foto jsonb:='[]';
BEGIN
 SELECT fecha INTO dia FROM public.banco_evidencias WHERE organization_id=p_org AND id=(p_datos->>'linea')::uuid
   AND cuenta_id=(p_datos->>'cuenta')::uuid;
 SELECT * INTO e FROM public._fx_lineas(p_org,dia,dia) l WHERE l.id=(p_datos->>'linea')::uuid;
 IF e.id IS NULL THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 par:=public._fx_par(e);
 IF par IS NULL OR par->>'contraparte' IS NULL OR (par->>'contraparte')::uuid IS DISTINCT FROM (p_datos->>'contraparte')::uuid
   OR par->>'estado'='ambiguo' THEN RAISE EXCEPTION 'LC_FX_AMBIGUA'; END IF;
 IF par->>'estado'='bloqueado' THEN RAISE EXCEPTION 'LC_FX_PERIODO'; END IF;
 IF par->>'estado' IS DISTINCT FROM 'disponible' THEN RAISE EXCEPTION 'LC_FX_EXISTENTE'; END IF;
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   SELECT * INTO STRICT x FROM public.banco_evidencias b WHERE b.organization_id=p_org AND b.id=(par->lado->>'linea')::uuid;
   saldo:=public.saldo_cuenta_bancaria(x.cuenta_id);
   IF saldo IS NULL THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
   par:=jsonb_set(par,ARRAY[lado],(par->lado)||jsonb_build_object('saldo',saldo,'proyectado',saldo+x.importe));
   foto:=foto||jsonb_build_array(public.banco_version_linea(x),
     (SELECT c.fecha_saldo_inicial FROM public.cuentas_bancarias c WHERE c.id=x.cuenta_id));
 END LOOP;
 IF (par#>>'{origen,proyectado}')::numeric<0 THEN
   par:=par||jsonb_build_object('aviso','El saldo del auxiliar quedará negativo. El banco ya ejecutó la operación. Revisa los ingresos pendientes.');
 END IF;
 RETURN par||jsonb_build_object('version',encode(sha256(convert_to(
    jsonb_build_array(p_org,par,foto,public.cierre_periodo_fecha(p_org),
      (SELECT l.cutoff FROM public.lp_connections l WHERE l.org=p_org))::text,'UTF8')),'hex'));
EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'LC_FX_DATOS';
END $$;
REVOKE ALL ON FUNCTION public._fx_vista(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_bloquear(p_org uuid,p_cargo uuid,p_abono uuid)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR p_org IS NULL OR public.org_scope() IS DISTINCT FROM p_org
   OR NOT EXISTS(SELECT FROM public.organization_members m WHERE m.organization_id=p_org AND m.user_id=auth.uid()
     AND m.role::text IN ('admin','admin_org','tesorero','contador') FOR SHARE)
 THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM l.org FROM public.lp_connections l WHERE l.org=p_org AND l.conciliacion_2027
   AND l.state='paused' AND l.history_month IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_FX_PERIODO'; END IF;
 -- Mismo orden por cuenta que banco_operar y registrar_traspaso_bancario.
 PERFORM c.id FROM public.cuentas_bancarias c WHERE c.organization_id=p_org AND c.id IN
   (SELECT b.cuenta_id FROM public.banco_evidencias b WHERE b.organization_id=p_org AND b.id IN(p_cargo,p_abono))
   ORDER BY c.id FOR UPDATE;
 PERFORM d.id FROM public.banco_estados d JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version
   JOIN public.banco_evidencias e ON e.cuenta_id=d.cuenta_id AND d.digest=e.origen AND e.organization_id=p_org
   WHERE d.organization_id=p_org AND e.id IN(p_cargo,p_abono) ORDER BY d.id FOR SHARE OF d,v,e;
END $$;
REVOKE ALL ON FUNCTION public._fx_bloquear(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_detalle(p_org uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE f public.fx_traspasos; t public.traspasos_bancarios; lado text; par jsonb; e public.banco_evidencias;
 m public.bbva_movimientos; saldo numeric; previo numeric; aplicacion numeric; foto jsonb:='[]'; aviso text;
BEGIN
 SELECT * INTO f FROM public.fx_traspasos x WHERE x.organization_id=p_org AND x.traspaso=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT t FROM public.traspasos_bancarios x WHERE x.organization_id=p_org AND x.id=p_id;
 IF f.revertido IS NULL AND NOT public._fx_periodo(p_org,t.fecha,t.cuenta_origen_id,t.cuenta_destino_id)
 THEN aviso:='Revisa el periodo, las aperturas y la pausa de sincronización.'; END IF;
 par:=(f.vista-'version')||jsonb_build_object('cuenta',t.cuenta_origen_id,'linea',f.cargo,'contraparte',f.abono,
   'traspaso',t.id,'folio',t.folio,'estado',CASE WHEN f.revertido IS NULL THEN 'registrado' ELSE 'revertido' END);
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   SELECT * INTO STRICT e FROM public.banco_evidencias x WHERE x.organization_id=p_org AND x.id=(par->lado->>'linea')::uuid;
   SELECT * INTO STRICT m FROM public.bbva_movimientos x WHERE x.organization_id=p_org AND x.traspaso_id=t.id AND x.cuenta_bancaria_id=e.cuenta_id;
   saldo:=public.saldo_cuenta_bancaria(e.cuenta_id);
   previo:=CASE WHEN f.revertido IS NULL THEN saldo-e.importe ELSE saldo END;
   SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0) INTO aplicacion
     FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
   IF f.revertido IS NULL THEN
     IF m.deleted_at IS NOT NULL OR m.abono-m.cargo<>e.importe OR aplicacion<>abs(e.importe)
       OR NOT EXISTS(SELECT FROM public._fx_lineas(p_org,t.fecha,t.fecha) b
        JOIN public.banco_estados d ON d.cuenta_id=b.cuenta_id AND d.digest=b.origen AND d.organization_id=p_org
        WHERE b.id=e.id AND d.id=(par->lado->>'statementId')::uuid AND d.version=(par->lado->>'version')::int)
     THEN aviso:='Cambió el soporte bancario. Revisa ambas cuentas.'; END IF;
     IF previo<least(0,saldo) THEN aviso:='La cuenta destino ya utilizó los fondos del traspaso.'; END IF;
   END IF;
   par:=jsonb_set(par,ARRAY[lado],(par->lado)||jsonb_build_object('saldo',saldo,'proyectado',previo,
     'movimiento',m.id,'pendiente',abs(e.importe)-aplicacion));
   foto:=foto||jsonb_build_array(public.banco_version_linea(e),m.hash_dedupe);
 END LOOP;
 par:=par||jsonb_build_object('aviso',aviso);
 RETURN par||jsonb_build_object('version',encode(sha256(convert_to(jsonb_build_array(p_org,par,foto)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public._fx_detalle(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_aplicar(p_org uuid,p_datos jsonb,p_version text,p_clave uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE pet text; f public.fx_traspasos; actor_id uuid:=auth.uid(); motivo text:=btrim(p_datos->>'motivo');
 vista jsonb; salida jsonb; entrada jsonb; lado text; e public.banco_evidencias; m public.bbva_movimientos;
 tr uuid; folio text; tc numeric; res jsonb; concepto text:='Traspaso histórico entre cuentas propias';
BEGIN
 IF actor_id IS NULL OR p_org IS NULL OR public.org_scope() IS DISTINCT FROM p_org THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_clave IS NULL OR p_version IS NULL OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
   OR length(motivo) NOT BETWEEN 20 AND 400 THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 pet:=encode(sha256(convert_to(jsonb_build_array(p_org,actor_id,p_datos->>'cuenta',p_datos->>'linea',
   p_datos->>'contraparte',p_version,motivo)::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('fx:'||p_clave,0));
 SELECT * INTO f FROM public.fx_traspasos x WHERE x.solicitud=p_clave;
 IF FOUND THEN
   IF f.organization_id IS DISTINCT FROM p_org OR f.actor<>actor_id OR f.peticion<>pet OR f.acuse IS NULL
   THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
   RETURN f.acuse;
 END IF;
 PERFORM public._fx_bloquear(p_org,(p_datos->>'linea')::uuid,(p_datos->>'contraparte')::uuid);
 vista:=public._fx_vista(p_org,p_datos);
 IF vista->>'version' IS DISTINCT FROM p_version OR EXISTS(SELECT FROM public.traspasos_bancarios t WHERE t.client_request_id=p_clave)
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 salida:=vista->'origen'; entrada:=vista->'destino'; tc:=(vista->>'tipoCambio')::numeric;
 folio:=public.siguiente_folio_traspaso(p_org);
 -- El cargo y el abono ya ocurrieron. Tomar los importes del banco sin
 -- reconstruirlos con un TC de cuatro decimales ni inventar comisiones.
 INSERT INTO public.traspasos_bancarios(organization_id,folio,cuenta_origen_id,cuenta_destino_id,fecha,
   monto_origen,moneda_origen,monto_destino,moneda_destino,tipo_cambio,comision,concepto,referencia,created_by,client_request_id)
 VALUES(p_org,folio,(salida->>'cuenta')::uuid,(entrada->>'cuenta')::uuid,(vista->>'fecha')::date,
   (salida->>'importe')::numeric,(salida->>'moneda')::public.moneda,(entrada->>'importe')::numeric,(entrada->>'moneda')::public.moneda,
   CASE WHEN salida->>'moneda'='USD' THEN tc ELSE 1::numeric/tc END,0,concepto,vista->>'referencia',actor_id,p_clave) RETURNING id INTO tr;
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   SELECT * INTO STRICT e FROM public.banco_evidencias x WHERE x.organization_id=p_org AND x.id=(vista->lado->>'linea')::uuid;
   INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,
     cargo,abono,hash_dedupe,estado_conciliacion,conciliado_por,conciliado_at,importado_por,traspaso_id)
   VALUES(p_org,e.cuenta_id,e.fecha,concepto||' · '||folio,e.referencia,greatest(0,-e.importe),greatest(0,e.importe),
     'traspaso-'||tr||'-'||lado,'Conciliado',actor_id,now(),actor_id,tr) RETURNING * INTO m;
   PERFORM public.banco_operar(e.cuenta_id,'confirmar',jsonb_build_object('solicitud',p_clave,
    'partidas',jsonb_build_array(jsonb_build_object('linea',e.id,'movimiento',m.id,'importe',abs(e.importe),
      'version',(SELECT b.xmin::text FROM public.bbva_movimientos b WHERE b.id=m.id),'motivo',motivo,
      'versionLinea',public.banco_version_linea(e),'versionSaldo',public.banco_version_saldo(m,0)))));
 END LOOP;
 PERFORM public.banco_operar((salida->>'cuenta')::uuid,'traspasar',jsonb_build_object(
   'linea',salida->'linea','contraparte',entrada->'linea','detalle',motivo,'tipoCambio',tc,
   'versionLinea',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=(salida->>'linea')::uuid),
   'versionOtra',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=(entrada->>'linea')::uuid)));
 INSERT INTO public.fx_traspasos(traspaso,organization_id,cargo,abono,solicitud,actor,peticion,vista)
 VALUES(tr,p_org,(salida->>'linea')::uuid,(entrada->>'linea')::uuid,p_clave,actor_id,pet,vista);
 res:=public._fx_detalle(p_org,tr);
 IF (res#>>'{origen,pendiente}')::numeric<>0 OR (res#>>'{destino,pendiente}')::numeric<>0
    OR (res#>>'{origen,saldo}')::numeric IS DISTINCT FROM (salida->>'proyectado')::numeric
    OR (res#>>'{destino,saldo}')::numeric IS DISTINCT FROM (entrada->>'proyectado')::numeric
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 UPDATE public.fx_traspasos SET acuse=res WHERE traspaso=tr;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(p_org,actor_id,'registrar_traspaso_historico','tesoreria',tr,folio,jsonb_build_object('motivo',motivo,'acuse',res,'vista',vista));
 RETURN res;
END $$;
REVOKE ALL ON FUNCTION public._fx_aplicar(uuid,jsonb,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._fx_revertir(p_org uuid,p_id uuid,p_version text,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE f public.fx_traspasos; v jsonb; lado text; a public.banco_aplicaciones; motivo_texto text:=btrim(p_motivo);
 req uuid:=gen_random_uuid(); res jsonb;
BEGIN
 IF p_motivo IS NULL OR length(motivo_texto) NOT BETWEEN 20 AND 400 OR p_version IS NULL
 THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 SELECT * INTO f FROM public.fx_traspasos x WHERE x.organization_id=p_org AND x.traspaso=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM public._fx_bloquear(p_org,f.cargo,f.abono);
 v:=public._fx_detalle(p_org,p_id);
 IF f.revertido IS NOT NULL OR v->>'version' IS DISTINCT FROM p_version OR v->>'aviso' IS NOT NULL
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 UPDATE public.fx_traspasos SET revertido=now(),reversor=auth.uid(),motivo=motivo_texto WHERE traspaso=p_id;
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   SELECT * INTO STRICT a FROM public.banco_aplicaciones x WHERE x.evidencia_id=(v->lado->>'linea')::uuid
     AND x.movimiento_id=(v->lado->>'movimiento')::uuid AND x.solicitud=f.solicitud AND x.reverso IS NULL;
   PERFORM public.banco_operar((v->lado->>'cuenta')::uuid,'revertir',jsonb_build_object('solicitud',req,
     'partidas',jsonb_build_array(jsonb_build_object('vinculo',a.id,'motivo',motivo_texto))));
 END LOOP;
 PERFORM public.banco_operar((v#>>'{origen,cuenta}')::uuid,'separar',jsonb_build_object('linea',f.cargo,
   'contraparte',f.abono,'detalle',motivo_texto,
   'versionLinea',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=f.cargo)));
 PERFORM public.cancelar_traspaso_bancario(p_id,motivo_texto);
 res:=public._fx_detalle(p_org,p_id);
 IF (res#>>'{origen,pendiente}')::numeric<>(v#>>'{origen,importe}')::numeric
    OR (res#>>'{destino,pendiente}')::numeric<>(v#>>'{destino,importe}')::numeric
    OR (res#>>'{origen,saldo}')::numeric IS DISTINCT FROM (v#>>'{origen,proyectado}')::numeric
    OR (res#>>'{destino,saldo}')::numeric IS DISTINCT FROM (v#>>'{destino,proyectado}')::numeric
    OR EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.traspaso_id=p_id AND b.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(p_org,auth.uid(),'revertir_traspaso_historico','tesoreria',p_id,v->>'folio',jsonb_build_object('motivo',motivo_texto,'antes',v,'acuse',res));
 RETURN res;
END $$;
REVOKE ALL ON FUNCTION public._fx_revertir(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
