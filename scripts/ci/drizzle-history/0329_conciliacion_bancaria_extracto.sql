-- Conciliación de líneas bancarias verificadas y traspasos entre cuentas propias.

--> statement-breakpoint

-- Cotejar siempre el renglón contra la versión vigente y verificada del PDF.
CREATE OR REPLACE FUNCTION public._fx_evidencia_vigente(p_org uuid,p_inicio date,p_fin date)
RETURNS SETOF public.banco_evidencias LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT e.* FROM public.banco_evidencias e
 JOIN public.cuentas_bancarias c ON c.id=e.cuenta_id AND c.organization_id=p_org
   AND c.moneda::text=e.moneda AND c.activa AND c.deleted_at IS NULL
 JOIN public.banco_estados d ON d.cuenta_id=c.id AND d.organization_id=p_org AND d.moneda=e.moneda
   AND d.digest=e.origen AND d.motivo_retiro IS NULL AND e.fecha BETWEEN d.desde AND d.hasta
 JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
 WHERE e.organization_id=p_org AND e.fecha BETWEEN p_inicio AND p_fin
   AND e.importe<>0 AND e.moneda IN ('USD','MXN')
   AND (SELECT count(*)=1 AND bool_and(l.date=e.fecha AND l.amount=e.importe
       AND l.reference=e.referencia AND l.description=e.concepto) FROM
     jsonb_to_recordset(v.lectura->'lines') l(id uuid,date date,amount numeric,reference text,description text) WHERE l.id=e.id)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_evidencia_vigente(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Los conceptos BBVA recientes repiten referencia, folio e importe de la
-- contraparte. Mantener el lector de los conceptos E57/E62 anteriores.
CREATE OR REPLACE FUNCTION public._fx_concepto_bbva(e public.banco_evidencias)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN e.concepto=CASE WHEN e.importe<0 THEN 'E62 TRASPASO ENTRE CUENTAS' ELSE 'E57 TRASPASO ENTRE CUENTAS' END
    THEN ARRAY[e.referencia,'',NULL,NULL]
    WHEN datos[1]=e.referencia AND datos[4]=CASE WHEN e.moneda='USD' THEN 'MXP' ELSE 'USD' END
    THEN datos END
 FROM (SELECT regexp_match(e.concepto,
   '^TRASPASO ENTRE CUENTAS / ([0-9]+[.]0177[.]01) FOLIO: ([0-9]{1,20}) ([0-9]{1,12}[.][0-9]{2})(USD|MXP)$') datos
 ) lectura WHERE e.referencia ~ '^[0-9]+[.]0177[.]01$'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_concepto_bbva(public.banco_evidencias) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_contraparte_previa(p_linea uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT r.contraparte
 FROM (SELECT * FROM public.banco_revision b WHERE b.evidencia_id=p_linea ORDER BY b.id DESC LIMIT 1) r
 CROSS JOIN LATERAL (SELECT * FROM public.banco_revision b WHERE b.evidencia_id=r.contraparte ORDER BY b.id DESC LIMIT 1) o
 WHERE r.naturaleza='Traspaso' AND o.naturaleza='Traspaso' AND o.contraparte=p_linea
   AND NOT (r.historica OR o.historica OR r.aclaracion OR o.aclaracion)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_contraparte_previa(uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_lineas(p_org uuid,p_inicio date,p_fin date)
RETURNS SETOF public.banco_evidencias LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT e.* FROM public._fx_evidencia_vigente(p_org,p_inicio,p_fin) e
 JOIN public.cuentas_bancarias c ON c.id=e.cuenta_id AND c.organization_id=p_org
 WHERE (upper(btrim(c.banco)) ~ '^BBVA( |$)' AND public._fx_concepto_bbva(e) IS NOT NULL)
   OR (e.moneda='USD' AND public._fx_contraparte_previa(e.id) IS NOT NULL)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_lineas(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Un traspaso registrado sólo se recupera si sus dos apuntes activos son
-- exactos. Cada lado puede estar libre o completamente vinculado a sí mismo.
CREATE OR REPLACE FUNCTION public._fx_apunte_existente(p_traspaso uuid,e public.banco_evidencias)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('movimiento',m.id,'versionApunte',m.xmin::text,'aplicacion',a.aplicacion)
 FROM public.traspasos_bancarios t
 JOIN public.bbva_movimientos m ON m.traspaso_id=t.id AND m.organization_id=t.organization_id
   AND m.cuenta_bancaria_id=e.cuenta_id AND m.fecha=e.fecha AND m.deleted_at IS NULL
   AND m.estado_conciliacion<>'Ignorado' AND m.cargo=greatest(0,-e.importe) AND m.abono=greatest(0,e.importe)
   AND num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,m.pago_proveedor_id,m.pago_proveedor_lote_id,
     m.anticipo_proveedor_id)=0
 CROSS JOIN LATERAL (
   SELECT count(*) n,(array_agg(v.id ORDER BY v.id))[1] aplicacion,
     bool_and(v.evidencia_id=e.id AND v.movimiento_id=m.id AND v.importe=abs(e.importe)) valido
   FROM public.banco_aplicaciones v WHERE (v.evidencia_id=e.id OR v.movimiento_id=m.id)
     AND v.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=v.id)
 ) a
 WHERE t.id=p_traspaso AND t.organization_id=e.organization_id AND t.fecha=e.fecha
   AND t.comision=0 AND t.deleted_at IS NULL AND t.estado='Registrado'
   AND (SELECT count(*) FROM public.bbva_movimientos b WHERE b.traspaso_id=t.id AND b.deleted_at IS NULL)=2
   AND (lower(btrim(m.referencia))=lower(btrim(e.referencia)) OR
     (t.moneda_origen=t.moneda_destino AND lower(btrim(m.referencia))=lower(btrim(t.referencia))))
   AND (a.n=0 OR (a.n=1 AND a.valido))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_apunte_existente(uuid,public.banco_evidencias) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_par(e public.banco_evidencias) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 grupo uuid[]; otro public.banco_evidencias; sale public.banco_evidencias; entra public.banco_evidencias;
 a jsonb; b jsonb; tc numeric; ficha public.fx_traspasos; folio text;
 estado text:='disponible'; aviso text; apuntes int; ref text:=e.referencia;
 candidatos uuid[]; previo uuid; vinculo uuid:=public._fx_contraparte_previa(e.id);
 apoyo_a jsonb; apoyo_b jsonb; concepto_a text[]; concepto_b text[]; ref_previa text;
 recuperado boolean:=false; relacion_previa boolean:=false; moneda_igual boolean;
BEGIN
 -- Un SPID entre bancos puede tener referencias distintas. Sólo usar la
 -- contraparte que ya se relacionó expresamente en Tesorería.
 IF vinculo IS NOT NULL AND e.moneda='USD' THEN
   SELECT * INTO otro FROM public._fx_evidencia_vigente(e.organization_id,e.fecha,e.fecha) x
     WHERE x.id=vinculo AND x.moneda=e.moneda AND x.importe=-e.importe AND x.cuenta_id<>e.cuenta_id
       AND btrim(x.referencia)<>'' AND btrim(e.referencia)<>'';
 END IF;
 IF otro.id IS NULL THEN
   SELECT array_agg(x.id ORDER BY x.id) INTO grupo FROM public._fx_lineas(e.organization_id,e.fecha,e.fecha) x
     JOIN public.cuentas_bancarias c ON c.id=x.cuenta_id AND c.organization_id=x.organization_id
     WHERE x.referencia=ref AND upper(btrim(c.banco)) ~ '^BBVA( |$)' AND public._fx_concepto_bbva(x) IS NOT NULL;
   IF cardinality(grupo)=2 AND e.id=ANY(grupo) THEN
     SELECT * INTO otro FROM public.banco_evidencias x WHERE x.id=ANY(grupo) AND x.id<>e.id
       AND x.organization_id=e.organization_id AND x.cuenta_id<>e.cuenta_id
       AND sign(x.importe)<>sign(e.importe) AND x.moneda<>e.moneda;
   END IF;
   IF otro.id IS NULL THEN
     IF cardinality(grupo)=2 AND EXISTS(SELECT FROM public.banco_evidencias x WHERE x.id=ANY(grupo)
       AND x.id<>e.id AND x.moneda=e.moneda) THEN RETURN NULL; END IF;
     RETURN jsonb_build_object('cuenta',e.cuenta_id,'linea',e.id,'contraparte',NULL,'fecha',e.fecha,
       'referencia',ref,'origen',public._fx_extremo(e),'destino',NULL,'tipoCambio',NULL,
       'estado',CASE WHEN coalesce(cardinality(grupo),0)<=1 THEN 'parcial' ELSE 'ambiguo' END,
       'aviso','Se necesita una salida y una entrada verificadas. Revisa fecha, referencia y contraparte.');
   END IF;
 END IF;
 IF e.importe<0 THEN sale:=e; entra:=otro; ELSE sale:=otro; entra:=e; END IF;
 a:=public._fx_extremo(sale); b:=public._fx_extremo(entra);
 moneda_igual:=sale.moneda=entra.moneda;
 relacion_previa:=vinculo=otro.id;
 tc:=CASE WHEN moneda_igual THEN 1
   ELSE round(CASE WHEN sale.moneda='USD' THEN entra.importe/-sale.importe ELSE -sale.importe/entra.importe END,8)
 END;
 IF NOT moneda_igual THEN
   concepto_a:=public._fx_concepto_bbva(sale);
   concepto_b:=public._fx_concepto_bbva(entra);
 END IF;
 SELECT * INTO ficha FROM public.fx_traspasos f WHERE f.organization_id=e.organization_id AND f.cargo=sale.id AND f.abono=entra.id;
 -- Las dos cuentas y los dos importes identifican un registro existente.
 -- Los apuntes no asociados al mismo traspaso sólo sirven para bloquear un alta.
 SELECT count(DISTINCT m.cuenta_bancaria_id) INTO apuntes FROM public.bbva_movimientos m
   WHERE m.organization_id=e.organization_id AND m.deleted_at IS NULL
   AND ((m.cuenta_bancaria_id=sale.cuenta_id AND m.cargo=-sale.importe AND abs(m.fecha-e.fecha)<=4)
     OR (m.cuenta_bancaria_id=entra.cuenta_id AND m.abono=entra.importe AND abs(m.fecha-e.fecha)<=4)
     OR (m.cuenta_bancaria_id IN (sale.cuenta_id,entra.cuenta_id) AND btrim(m.referencia) IN(sale.referencia,entra.referencia)));
 SELECT array_agg(t.id ORDER BY t.id) INTO candidatos FROM public.traspasos_bancarios t
   WHERE t.organization_id=e.organization_id AND t.deleted_at IS NULL AND t.estado='Registrado'
     AND t.cuenta_origen_id=sale.cuenta_id AND t.cuenta_destino_id=entra.cuenta_id
     AND t.moneda_origen::text=sale.moneda AND t.moneda_destino::text=entra.moneda
     AND t.monto_origen=-sale.importe AND t.monto_destino=entra.importe
     AND (btrim(t.referencia) IN(sale.referencia,entra.referencia) OR abs(t.fecha-e.fecha)<=4);
 IF ficha.traspaso IS NOT NULL THEN
   SELECT t.folio INTO folio FROM public.traspasos_bancarios t WHERE t.id=ficha.traspaso AND t.organization_id=e.organization_id;
   estado:=CASE WHEN ficha.revertido IS NULL THEN 'registrado' ELSE 'revertido' END;
   previo:=ficha.traspaso;
   recuperado:=coalesce((ficha.vista->>'recuperado')::boolean,false);
   relacion_previa:=coalesce((ficha.vista->>'relacionPrevia')::boolean,false);
 ELSIF NOT moneda_igual AND (concepto_a[2] IS DISTINCT FROM concepto_b[2]
     OR (concepto_a[2]<>'' AND (concepto_a[3]::numeric<>entra.importe OR concepto_b[3]::numeric<>-sale.importe))) THEN
   estado:='ambiguo'; aviso:='Los conceptos BBVA deben repetir el mismo folio y el importe de la otra cuenta.';
 ELSIF NOT moneda_igual AND (tc NOT BETWEEN 5 AND 40
     OR (sale.moneda='USD' AND round(-sale.importe*tc,2)<>entra.importe)
     OR (sale.moneda='MXN' AND (round(entra.importe*tc,2)<>-sale.importe OR round(-sale.importe/tc,2)<>entra.importe))) THEN
   estado:='ambiguo'; aviso:='No se reproducen los dos importes al centavo con una paridad de hasta ocho decimales.';
 ELSIF EXISTS (SELECT FROM unnest(ARRAY[sale.id,entra.id]) g(id) CROSS JOIN LATERAL (
    SELECT * FROM public.banco_revision r WHERE r.evidencia_id=g.id ORDER BY r.id DESC LIMIT 1
   ) u WHERE u.historica OR u.aclaracion OR (u.contraparte IS NOT NULL AND NOT coalesce(relacion_previa,false))
     OR u.naturaleza NOT IN ('Traspaso','Por identificar')) THEN
   estado:='ambiguo'; aviso:='Revisa la clasificación o la contraparte previa.';
 ELSIF cardinality(candidatos)=1 THEN
   previo:=candidatos[1];
   SELECT t.folio,lower(btrim(t.referencia)) INTO folio,ref_previa FROM public.traspasos_bancarios t
   WHERE t.id=previo AND t.organization_id=e.organization_id;
   apoyo_a:=public._fx_apunte_existente(previo,sale);
   apoyo_b:=public._fx_apunte_existente(previo,entra);
   IF apoyo_a IS NULL OR apoyo_b IS NULL OR ((a->>'pendiente')::numeric=0 AND (b->>'pendiente')::numeric=0)
     OR (moneda_igual AND ref_previa NOT IN(lower(btrim(sale.referencia)),lower(btrim(entra.referencia)))
       AND apoyo_a->>'aplicacion' IS NULL AND apoyo_b->>'aplicacion' IS NULL) THEN
     estado:='existente'; aviso:='Ya hay un traspaso con ambas cuentas e importes. Revisa su fecha y las aplicaciones.';
   ELSIF NOT public._fx_periodo(e.organization_id,e.fecha,sale.cuenta_id,entra.cuenta_id) THEN
     estado:='bloqueado'; aviso:='Revisa el periodo, las aperturas y la pausa de sincronización.';
   ELSE
     a:=a||apoyo_a;
     b:=b||apoyo_b;
     recuperado:=true;
   END IF;
 ELSIF cardinality(candidatos)>1 OR apuntes=2 OR EXISTS(
   SELECT FROM public.traspasos_bancarios t WHERE t.organization_id=e.organization_id AND t.deleted_at IS NULL
     AND t.estado='Registrado' AND (t.cuenta_origen_id IN(sale.cuenta_id,entra.cuenta_id)
       OR t.cuenta_destino_id IN(sale.cuenta_id,entra.cuenta_id)) AND btrim(t.referencia) IN(sale.referencia,entra.referencia)) THEN
   estado:='ambiguo'; aviso:='Existen registros coincidentes. Hay que verificar su origen y la contraparte.';
 ELSIF apuntes=1 OR (a->>'pendiente')::numeric<>-sale.importe OR (b->>'pendiente')::numeric<>entra.importe THEN
   estado:='parcial'; aviso:='Hay un movimiento o vínculo previo. Revisa las dos cuentas.';
 ELSIF NOT public._fx_periodo(e.organization_id,e.fecha,sale.cuenta_id,entra.cuenta_id) THEN
   estado:='bloqueado'; aviso:='Revisa el periodo, las aperturas y la pausa de sincronización.';
 END IF;
 RETURN jsonb_build_object('cuenta',e.cuenta_id,'linea',e.id,'contraparte',otro.id,'fecha',e.fecha,'referencia',ref,
   'origen',a,'destino',b,'tipoCambio',tc,'estado',estado,'traspaso',previo,'folio',folio,'aviso',aviso,
   'referenciasIguales',sale.referencia=entra.referencia)
   || CASE WHEN recuperado THEN '{"recuperado":true}'::jsonb ELSE '{}'::jsonb END
   || CASE WHEN relacion_previa THEN '{"relacionPrevia":true}'::jsonb ELSE '{}'::jsonb END;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_par(public.banco_evidencias) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_vista(p_org uuid,p_datos jsonb) RETURNS jsonb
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
   par:=jsonb_set(par,ARRAY[lado],(par->lado)||jsonb_build_object('saldo',saldo,'proyectado',
     CASE WHEN par->>'recuperado'='true' THEN saldo ELSE saldo+x.importe END));
   foto:=foto||jsonb_build_array(public.banco_version_linea(x),
     (SELECT c.fecha_saldo_inicial FROM public.cuentas_bancarias c WHERE c.id=x.cuenta_id));
 END LOOP;
 IF par->>'recuperado' IS DISTINCT FROM 'true' AND (par#>>'{origen,proyectado}')::numeric<0 THEN
   par:=par||jsonb_build_object('aviso','El saldo del auxiliar quedará negativo. El banco ya ejecutó la operación. Revisa los ingresos pendientes.');
 END IF;
 RETURN par||jsonb_build_object('version',encode(sha256(convert_to(
    jsonb_build_array(p_org,par,foto,public.cierre_periodo_fecha(p_org),
      (SELECT l.cutoff FROM public.lp_connections l WHERE l.org=p_org))::text,'UTF8')),'hex'));
EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'LC_FX_DATOS';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_vista(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_detalle(p_org uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE f public.fx_traspasos; t public.traspasos_bancarios; lado text; par jsonb; e public.banco_evidencias;
 m public.bbva_movimientos; saldo numeric; previo numeric; aplicacion numeric; foto jsonb:='[]'; aviso text;
 recuperado boolean;
BEGIN
 SELECT * INTO f FROM public.fx_traspasos x WHERE x.organization_id=p_org AND x.traspaso=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT t FROM public.traspasos_bancarios x WHERE x.organization_id=p_org AND x.id=p_id;
 IF f.revertido IS NULL AND NOT public._fx_periodo(p_org,t.fecha,t.cuenta_origen_id,t.cuenta_destino_id)
 THEN aviso:='Revisa el periodo, las aperturas y la pausa de sincronización.'; END IF;
 par:=(f.vista-'version')||jsonb_build_object('cuenta',t.cuenta_origen_id,'linea',f.cargo,'contraparte',f.abono,
   'traspaso',t.id,'folio',t.folio,'estado',CASE WHEN f.revertido IS NULL THEN 'registrado' ELSE 'revertido' END);
 recuperado:=coalesce((f.vista->>'recuperado')::boolean,false);
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   SELECT * INTO STRICT e FROM public.banco_evidencias x WHERE x.organization_id=p_org AND x.id=(par->lado->>'linea')::uuid;
   SELECT * INTO STRICT m FROM public.bbva_movimientos x WHERE x.organization_id=p_org AND x.traspaso_id=t.id AND x.cuenta_bancaria_id=e.cuenta_id;
   saldo:=public.saldo_cuenta_bancaria(e.cuenta_id);
   previo:=CASE WHEN f.revertido IS NULL AND NOT recuperado THEN saldo-e.importe ELSE saldo END;
   SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0) INTO aplicacion
     FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
   IF f.revertido IS NULL THEN
     IF m.deleted_at IS NOT NULL OR m.abono-m.cargo<>e.importe OR aplicacion<>abs(e.importe)
       OR NOT EXISTS(SELECT FROM public._fx_lineas(p_org,t.fecha,t.fecha) b
        JOIN public.banco_estados d ON d.cuenta_id=b.cuenta_id AND d.digest=b.origen AND d.organization_id=p_org
        WHERE b.id=e.id AND d.id=(par->lado->>'statementId')::uuid AND d.version=(par->lado->>'version')::int)
     THEN aviso:='Cambió el soporte bancario. Revisa ambas cuentas.'; END IF;
     IF NOT recuperado AND previo<least(0,saldo) THEN aviso:='La cuenta destino ya utilizó los fondos del traspaso.'; END IF;
   END IF;
   par:=jsonb_set(par,ARRAY[lado],(par->lado)||jsonb_build_object('saldo',saldo,'proyectado',previo,
     'movimiento',m.id,'pendiente',abs(e.importe)-aplicacion));
   foto:=foto||jsonb_build_array(public.banco_version_linea(e),m.hash_dedupe);
 END LOOP;
 par:=par||jsonb_build_object('aviso',aviso);
 RETURN par||jsonb_build_object('version',encode(sha256(convert_to(jsonb_build_array(p_org,par,foto)::text,'UTF8')),'hex'));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_detalle(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_aplicar(p_org uuid,p_datos jsonb,p_version text,p_clave uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE pet text; f public.fx_traspasos; actor_id uuid:=auth.uid(); motivo text:=btrim(p_datos->>'motivo');
 vista jsonb; salida jsonb; entrada jsonb; lado text; e public.banco_evidencias; m public.bbva_movimientos;
 tr uuid; folio text; tc numeric; res jsonb; concepto text:='Traspaso histórico entre cuentas propias';
 recuperado boolean; relacion_previa boolean; version_apunte text;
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
 recuperado:=coalesce((vista->>'recuperado')::boolean,false);
 relacion_previa:=coalesce((vista->>'relacionPrevia')::boolean,false);
 salida:=vista->'origen'; entrada:=vista->'destino'; tc:=(vista->>'tipoCambio')::numeric;
 IF recuperado THEN
   tr:=(vista->>'traspaso')::uuid;
   SELECT t.folio INTO STRICT folio FROM public.traspasos_bancarios t
   WHERE t.id=tr AND t.organization_id=p_org FOR UPDATE;
   PERFORM b.id FROM public.bbva_movimientos b WHERE b.traspaso_id=tr AND b.organization_id=p_org ORDER BY b.id FOR UPDATE;
   IF public._fx_vista(p_org,p_datos) IS DISTINCT FROM vista THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 ELSE
   folio:=public.siguiente_folio_traspaso(p_org);
 -- El cargo y el abono ya ocurrieron. Tomar los importes del banco sin
 -- reconstruirlos con un TC de cuatro decimales ni inventar comisiones.
 INSERT INTO public.traspasos_bancarios(organization_id,folio,cuenta_origen_id,cuenta_destino_id,fecha,
   monto_origen,moneda_origen,monto_destino,moneda_destino,tipo_cambio,comision,concepto,referencia,created_by,client_request_id)
 VALUES(p_org,folio,(salida->>'cuenta')::uuid,(entrada->>'cuenta')::uuid,(vista->>'fecha')::date,
   (salida->>'importe')::numeric,(salida->>'moneda')::public.moneda,(entrada->>'importe')::numeric,(entrada->>'moneda')::public.moneda,
   CASE WHEN salida->>'moneda'='USD' THEN tc ELSE 1::numeric/tc END,0,concepto,vista->>'referencia',actor_id,p_clave) RETURNING id INTO tr;
 END IF;
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   SELECT * INTO STRICT e FROM public.banco_evidencias x WHERE x.organization_id=p_org AND x.id=(vista->lado->>'linea')::uuid;
   IF recuperado THEN
     CONTINUE WHEN (vista->lado->>'pendiente')::numeric=0;
     SELECT * INTO STRICT m FROM public.bbva_movimientos b
     WHERE b.id=(vista->lado->>'movimiento')::uuid AND b.organization_id=p_org AND b.traspaso_id=tr;
   ELSE
     INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,
     cargo,abono,hash_dedupe,estado_conciliacion,conciliado_por,conciliado_at,importado_por,traspaso_id)
   VALUES(p_org,e.cuenta_id,e.fecha,concepto||' · '||folio,e.referencia,greatest(0,-e.importe),greatest(0,e.importe),
     'traspaso-'||tr||'-'||lado,'Conciliado',actor_id,now(),actor_id,tr) RETURNING * INTO m;
   END IF;
   SELECT b.xmin::text INTO STRICT version_apunte FROM public.bbva_movimientos b WHERE b.id=m.id;
   PERFORM public.banco_operar(e.cuenta_id,'confirmar',jsonb_build_object('solicitud',p_clave,
    'modo',CASE WHEN relacion_previa AND m.referencia IS DISTINCT FROM e.referencia THEN 'remesa' ELSE 'exacto' END,
    'partidas',jsonb_build_array(jsonb_build_object('linea',e.id,'movimiento',m.id,'importe',abs(e.importe),
      'version',version_apunte,'motivo',motivo,
      'versionLinea',public.banco_version_linea(e),'versionSaldo',public.banco_version_saldo(m,0)))));
 END LOOP;
 IF NOT relacion_previa THEN
   PERFORM public.banco_operar((salida->>'cuenta')::uuid,'traspasar',jsonb_build_object(
   'linea',salida->'linea','contraparte',entrada->'linea','detalle',motivo,'tipoCambio',tc,
   'versionLinea',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=(salida->>'linea')::uuid),
   'versionOtra',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=(entrada->>'linea')::uuid)));
 END IF;
 INSERT INTO public.fx_traspasos(traspaso,organization_id,cargo,abono,solicitud,actor,peticion,vista)
 VALUES(tr,p_org,(salida->>'linea')::uuid,(entrada->>'linea')::uuid,p_clave,actor_id,pet,vista);
 res:=public._fx_detalle(p_org,tr);
 IF (res#>>'{origen,pendiente}')::numeric<>0 OR (res#>>'{destino,pendiente}')::numeric<>0
    OR (res#>>'{origen,saldo}')::numeric IS DISTINCT FROM (salida->>'proyectado')::numeric
    OR (res#>>'{destino,saldo}')::numeric IS DISTINCT FROM (entrada->>'proyectado')::numeric
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 UPDATE public.fx_traspasos SET acuse=res WHERE traspaso=tr;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(p_org,actor_id,CASE WHEN recuperado THEN 'conciliar_traspaso_existente' ELSE 'registrar_traspaso_historico' END,'tesoreria',tr,folio,jsonb_build_object('motivo',motivo,'acuse',res,'vista',vista));
 RETURN res;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_aplicar(uuid,jsonb,text,uuid) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_revertir(p_org uuid,p_id uuid,p_version text,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE f public.fx_traspasos; v jsonb; lado text; a public.banco_aplicaciones; motivo_texto text:=btrim(p_motivo);
 req uuid:=gen_random_uuid(); res jsonb; recuperado boolean; previa boolean;
BEGIN
 IF p_motivo IS NULL OR length(motivo_texto) NOT BETWEEN 20 AND 400 OR p_version IS NULL
 THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 SELECT * INTO f FROM public.fx_traspasos x WHERE x.organization_id=p_org AND x.traspaso=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM public._fx_bloquear(p_org,f.cargo,f.abono);
 v:=public._fx_detalle(p_org,p_id);
 IF f.revertido IS NOT NULL OR v->>'version' IS DISTINCT FROM p_version OR v->>'aviso' IS NOT NULL
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 recuperado:=coalesce((f.vista->>'recuperado')::boolean,false);
 previa:=coalesce((f.vista->>'relacionPrevia')::boolean,false);
 UPDATE public.fx_traspasos SET revertido=now(),reversor=auth.uid(),motivo=motivo_texto WHERE traspaso=p_id;
 FOREACH lado IN ARRAY ARRAY['origen','destino'] LOOP
   CONTINUE WHEN recuperado AND (f.vista->lado->>'pendiente')::numeric=0;
   SELECT * INTO STRICT a FROM public.banco_aplicaciones x WHERE x.evidencia_id=(v->lado->>'linea')::uuid
     AND x.movimiento_id=(v->lado->>'movimiento')::uuid AND x.solicitud=f.solicitud AND x.reverso IS NULL;
   PERFORM public.banco_operar((v->lado->>'cuenta')::uuid,'revertir',jsonb_build_object('solicitud',req,
     'partidas',jsonb_build_array(jsonb_build_object('vinculo',a.id,'motivo',motivo_texto))));
 END LOOP;
 IF NOT previa THEN
   PERFORM public.banco_operar((v#>>'{origen,cuenta}')::uuid,'separar',jsonb_build_object('linea',f.cargo,
   'contraparte',f.abono,'detalle',motivo_texto,
   'versionLinea',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=f.cargo)));
 END IF;
 IF NOT recuperado THEN PERFORM public.cancelar_traspaso_bancario(p_id,motivo_texto); END IF;
 res:=public._fx_detalle(p_org,p_id);
 IF (res#>>'{origen,pendiente}')::numeric<>
      (CASE WHEN recuperado THEN (f.vista#>>'{origen,pendiente}')::numeric ELSE (v#>>'{origen,importe}')::numeric END)
    OR (res#>>'{destino,pendiente}')::numeric<>
      (CASE WHEN recuperado THEN (f.vista#>>'{destino,pendiente}')::numeric ELSE (v#>>'{destino,importe}')::numeric END)
    OR (res#>>'{origen,saldo}')::numeric IS DISTINCT FROM (v#>>'{origen,proyectado}')::numeric
    OR (res#>>'{destino,saldo}')::numeric IS DISTINCT FROM (v#>>'{destino,proyectado}')::numeric
    OR (NOT recuperado AND EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.traspaso_id=p_id AND b.deleted_at IS NULL))
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(p_org,auth.uid(),CASE WHEN recuperado THEN 'revertir_conciliacion_traspaso' ELSE 'revertir_traspaso_historico' END,'tesoreria',p_id,v->>'folio',jsonb_build_object('motivo',motivo_texto,'antes',v,'acuse',res));
 RETURN res;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_revertir(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;


--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._fx_publicar(p_par jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
 SELECT (p_par - ARRAY['referencia','referenciasIguales','relacionPrevia'])
   #- '{origen,versionApunte}' #- '{origen,aplicacion}'
   #- '{destino,versionApunte}' #- '{destino,aplicacion}'
   || jsonb_build_object('referenciaCoincide',
   p_par->>'contraparte' IS NOT NULL AND p_par->>'estado' IN ('disponible','registrado','revertido','existente')
   AND coalesce((p_par->>'referenciasIguales')::boolean,true))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._fx_publicar(jsonb) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint

-- Vista y alta de apuntes bancarios sin aplicación a facturas.
-- El extracto vigente determina cuenta, fecha, signo, moneda e importe.
CREATE FUNCTION public._apuntes_extracto_vista(p_org uuid,p_cuenta uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 c public.cuentas_bancarias; d public.banco_estados; v public.banco_versiones;
 principal public.banco_evidencias; e public.banco_evidencias; original public.banco_evidencias;
 r public.banco_revision; m public.bbva_movimientos; a public.banco_aplicaciones;
 linea uuid:=(p_datos->>'linea')::uuid; contraparte uuid:=(p_datos->>'contraparte')::uuid;
 naturaleza text:=p_datos->>'naturaleza'; motivo text:=btrim(p_datos->>'motivo');
 cierre date:=public.cierre_periodo_fecha(p_org); fecha_max date:=public.fecha_negocio_mx();
 ids uuid[]; candidatos uuid[]; referencias text[]; partes jsonb:='[]'; vista jsonb;
 tipo text; saldo numeric; neto numeric:=0; cambio numeric:=0; abiertos int:=0;
BEGIN
 IF p_org IS NULL OR p_cuenta IS NULL OR linea IS NULL OR jsonb_typeof(p_datos) IS DISTINCT FROM 'object'
   OR p_datos-ARRAY['accion','clave','cuenta','statementId','version','linea','contraparte','naturaleza','motivo','revision','revisionConfirmada']<>'{}'
   OR (p_datos?'cuenta' AND (p_datos->>'cuenta')::uuid IS DISTINCT FROM p_cuenta)
   OR coalesce(naturaleza,'') NOT IN ('Otro','Reintegro') OR char_length(coalesce(motivo,'')) NOT BETWEEN 10 AND 400
   OR jsonb_typeof(p_datos->'version') IS DISTINCT FROM 'number' OR (p_datos->>'version')::int<1
   OR (p_datos->>'statementId')::uuid IS NULL
   OR (contraparte IS NOT NULL AND (contraparte=linea OR naturaleza<>'Reintegro'))
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b
 WHERE b.id=p_cuenta AND b.organization_id=p_org AND b.activa AND b.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM public.lp_connections l WHERE l.org=p_org AND l.conciliacion_2027)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.banco_estados b WHERE b.id=(p_datos->>'statementId')::uuid
   AND b.organization_id=p_org AND b.cuenta_id=c.id AND b.moneda=c.moneda::text AND b.motivo_retiro IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.banco_versiones b WHERE b.estado_id=d.id AND b.version=d.version
   AND b.estado='verified' FOR SHARE;
 IF NOT FOUND OR d.version IS DISTINCT FROM (p_datos->>'version')::int THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 SELECT * INTO principal FROM public.banco_evidencias b WHERE b.id=linea
   AND b.organization_id=p_org AND b.cuenta_id=c.id AND b.moneda=d.moneda AND b.origen=d.digest;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF principal.importe<=0 AND naturaleza='Reintegro' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;

 ids:=ARRAY[linea];
 IF contraparte IS NOT NULL THEN
   SELECT * INTO original FROM public.banco_evidencias b WHERE b.id=contraparte
     AND b.organization_id=p_org AND b.cuenta_id=c.id AND b.moneda=d.moneda AND b.origen=d.digest;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   referencias:=ARRAY[upper(btrim(original.referencia))];
   IF original.referencia ~ '^[0-9]+[.]0177[.]01$' THEN
     referencias:=array_append(referencias,split_part(original.referencia,'.',1)||'.01');
   END IF;
   -- Una devolución debe citar en el propio extracto la referencia bancaria
   -- del cargo. BBVA abrevia las referencias E01 al presentar la devolución.
   IF original.importe IS DISTINCT FROM -principal.importe
     OR principal.fecha-original.fecha NOT BETWEEN 0 AND 10
     OR upper(principal.concepto) !~ '(^|[^A-Z])(DEV|DEVOLUCION|DEVOLUCIÓN)([^A-Z]|$)'
     OR nullif(btrim(original.referencia),'') IS NULL
     OR NOT EXISTS(SELECT FROM regexp_split_to_table(upper(principal.concepto),'[^A-Z0-9.]+') valor
       WHERE valor=ANY(referencias))
     OR EXISTS(SELECT FROM public.banco_evidencias b WHERE b.organization_id=p_org
       AND b.cuenta_id=c.id AND b.origen=d.digest AND b.id<>original.id
       AND b.importe=original.importe AND b.fecha BETWEEN principal.fecha-10 AND principal.fecha
       AND upper(btrim(b.referencia))=referencias[1])
     OR EXISTS(SELECT FROM public.banco_evidencias b WHERE b.organization_id=p_org
       AND b.cuenta_id=c.id AND b.origen=d.digest AND b.id<>principal.id
       AND b.importe=principal.importe AND b.fecha BETWEEN original.fecha AND original.fecha+10
       AND upper(b.concepto) ~ '(^|[^A-Z])(DEV|DEVOLUCION|DEVOLUCIÓN)([^A-Z]|$)'
       AND EXISTS(SELECT FROM regexp_split_to_table(upper(b.concepto),'[^A-Z0-9.]+') valor WHERE valor=ANY(referencias)))
   THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
   ids:=ARRAY[contraparte,linea];
 END IF;

 FOR e IN SELECT b.* FROM public.banco_evidencias b WHERE b.id=ANY(ids)
   ORDER BY b.fecha,b.importe,b.id FOR SHARE LOOP
   IF e.fecha NOT BETWEEN d.desde AND d.hasta OR e.importe=0 OR e.importe<>round(e.importe,2)
     OR e.importe::text IN ('NaN','Infinity','-Infinity')
     OR NOT EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') f(id uuid,date date,amount numeric,reference text,description text)
       WHERE f.id=e.id AND f.date=e.fecha AND f.amount=e.importe
         AND coalesce(f.reference,'')=coalesce(e.referencia,'') AND f.description=e.concepto)
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   IF e.fecha<c.fecha_saldo_inicial OR e.fecha<=cierre OR e.fecha>fecha_max THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
   tipo:=CASE WHEN e.id=linea THEN naturaleza ELSE 'Otro' END;
   SELECT * INTO r FROM public.banco_revision b WHERE b.evidencia_id=e.id ORDER BY b.id DESC LIMIT 1;
   IF r.aclaracion OR r.historica OR r.contraparte IS NOT NULL
     OR coalesce(r.naturaleza,'Por identificar') NOT IN ('Por identificar',tipo)
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   SELECT array_agg(b.id) INTO candidatos FROM public.banco_aplicaciones b WHERE b.evidencia_id=e.id AND b.reverso IS NULL
     AND NOT EXISTS(SELECT FROM public.banco_aplicaciones rev WHERE rev.reverso=b.id);
   IF coalesce(cardinality(candidatos),0)>1 THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
   SELECT * INTO a FROM public.banco_aplicaciones b WHERE b.id=candidatos[1];
   IF a.id IS NOT NULL THEN
     SELECT * INTO m FROM public.bbva_movimientos b WHERE b.id=a.movimiento_id
       AND b.organization_id=p_org AND b.cuenta_bancaria_id=c.id FOR UPDATE;
     IF NOT FOUND OR a.importe<>abs(e.importe) OR r.naturaleza IS DISTINCT FROM tipo
     THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   ELSE
     -- No usar similitud para elegir un apunte. Un importe de fecha vecina
     -- con igual referencia o un apunte del mismo día exigen cotejo.
     -- Una línea repetida real puede tener su propio apunte si la otra
     -- ocurrencia ya tiene uno creado desde su propia evidencia.
     SELECT array_agg(q.id) INTO candidatos FROM (
       SELECT b.id FROM public.bbva_movimientos b WHERE b.organization_id=p_org AND b.cuenta_bancaria_id=c.id
       AND (b.hash_dedupe='manual-extracto-'||e.id::text OR (b.deleted_at IS NULL AND b.abono-b.cargo=e.importe
         AND (b.fecha=e.fecha OR (abs(b.fecha-e.fecha)<=3 AND nullif(btrim(e.referencia),'') IS NOT NULL
           AND lower(btrim(b.referencia))=lower(btrim(e.referencia))))
         AND NOT EXISTS(SELECT FROM public.banco_aplicaciones x
           WHERE x.movimiento_id=b.id AND x.evidencia_id<>e.id AND x.reverso IS NULL AND x.importe=abs(e.importe)
             AND b.hash_dedupe='manual-extracto-'||x.evidencia_id::text
             AND NOT EXISTS(SELECT FROM public.banco_aplicaciones rev WHERE rev.reverso=x.id))))
       ORDER BY b.id FOR UPDATE
     ) q;
     IF coalesce(cardinality(candidatos),0)>1 THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
     SELECT * INTO m FROM public.bbva_movimientos b WHERE b.id=candidatos[1];
     IF m.id IS NOT NULL AND m.hash_dedupe<>'manual-extracto-'||e.id::text AND EXISTS(
       SELECT FROM public.banco_evidencias b
       WHERE b.organization_id=p_org AND b.cuenta_id=c.id AND b.origen=d.digest
       AND b.id<>e.id AND b.fecha=e.fecha AND b.importe=e.importe
       AND lower(btrim(coalesce(b.referencia,'')))=lower(btrim(coalesce(e.referencia,'')))
     ) THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
     abiertos:=abiertos+1;
     IF m.id IS NULL THEN cambio:=cambio+e.importe; END IF;
   END IF;
   IF m.id IS NOT NULL THEN
     IF m.estado_conciliacion='Ignorado' THEN RAISE EXCEPTION 'MCP_IGNORADO'; END IF;
     IF m.deleted_at IS NOT NULL OR m.fecha<>e.fecha OR m.abono-m.cargo<>e.importe
       OR lower(btrim(m.referencia))<>lower(btrim(coalesce(e.referencia,'')))
       OR (nullif(btrim(coalesce(e.referencia,'')),'') IS NULL AND btrim(m.concepto)<>btrim(e.concepto))
       OR num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,m.pago_proveedor_id,
         m.pago_proveedor_lote_id,m.anticipo_proveedor_id,m.traspaso_id)>0
       OR EXISTS(SELECT FROM public.rep_agrupados g WHERE g.movimiento=m.id)
       OR EXISTS(SELECT FROM public.banco_aplicaciones x WHERE x.movimiento_id=m.id AND x.id IS DISTINCT FROM a.id
         AND x.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones rev WHERE rev.reverso=x.id))
     THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
   END IF;
   neto:=neto+e.importe;
   partes:=partes||jsonb_build_array(jsonb_build_object('linea',e.id,'fecha',e.fecha,'importe',e.importe,
     'concepto',e.concepto,'referencia',e.referencia,'naturaleza',tipo,'movimiento',m.id,'aplicacion',a.id,
     'pendiente',CASE WHEN a.id IS NULL THEN abs(e.importe) ELSE 0 END,
     'versionLinea',public.banco_version_linea(e),'versionSaldo',CASE WHEN m.id IS NOT NULL
       THEN public.banco_version_saldo(m,coalesce(a.importe,0)) END));
 END LOOP;
 saldo:=public.saldo_cuenta_bancaria(c.id);
 IF saldo IS NULL THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 vista:=jsonb_build_object('accion','apuntes_extracto','estado',CASE WHEN abiertos=0 THEN 'completo' ELSE 'disponible' END,
   'cuenta',c.id,'banco',c.banco,'linea',linea,'contraparte',contraparte,'fecha',principal.fecha,'moneda',d.moneda,
   'statementId',d.id,'versionDocumento',d.version,'naturaleza',naturaleza,'soporte','Orden bancaria',
   'empresa',(SELECT o.nombre FROM public.organizations o WHERE o.id=p_org),'motivo',motivo,
   'importe',principal.importe,'neto',neto,'saldo',saldo,'saldoFinal',saldo+cambio,'partidas',partes);
 RETURN vista||jsonb_build_object('version',encode(sha256(convert_to(vista::text,'UTF8')),'hex'));
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
 RAISE EXCEPTION 'MCP_DATOS';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._apuntes_extracto_vista(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._apuntes_extracto_aplicar(p_org uuid,p_cuenta uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 actor uuid:=auth.uid(); vista jsonb; j jsonb; v jsonb:='[]'; detalle text;
 ev public.banco_evidencias; m public.bbva_movimientos; id_vinculo uuid; rev_mov text; req uuid;
BEGIN
 IF actor IS NULL OR p_org IS DISTINCT FROM public.org_scope() OR public.rls_tenant_scope_ok(p_org) IS NOT TRUE
   OR NOT public.conciliacion_habilitada(p_org) OR NOT EXISTS(SELECT FROM public.organization_members om
     WHERE om.organization_id=p_org AND om.user_id=actor AND om.role::text IN ('admin','admin_org','contador','tesorero') FOR SHARE)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_datos->'revisionConfirmada' IS DISTINCT FROM 'true'::jsonb OR coalesce(p_datos->>'revision','') !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 vista:=public._apuntes_extracto_vista(p_org,p_cuenta,p_datos);
 -- Tras perder la respuesta, la vista completa permite recuperar los mismos
 -- enlaces. Una decisión pendiente exige que su versión siga siendo la misma.
 IF vista->>'estado'<>'completo' AND vista->>'version' IS DISTINCT FROM p_datos->>'revision'
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 detalle:=vista->>'motivo';
 IF vista->>'contraparte' IS NOT NULL THEN
   detalle:=detalle||' · Referencias de las dos líneas '||(
     SELECT string_agg(b.referencia,' / ' ORDER BY b.fecha,b.importe,b.id) FROM public.banco_evidencias b
     WHERE b.id IN ((vista->>'linea')::uuid,(vista->>'contraparte')::uuid) AND b.organization_id=p_org AND b.cuenta_id=p_cuenta);
 END IF;
 FOR j IN SELECT value FROM jsonb_array_elements(vista->'partidas') LOOP
   id_vinculo:=(j->>'aplicacion')::uuid;
   IF id_vinculo IS NULL THEN
     req:=gen_random_uuid();
     SELECT * INTO STRICT ev FROM public.banco_evidencias b WHERE b.id=(j->>'linea')::uuid
       AND b.organization_id=p_org AND b.cuenta_id=p_cuenta;
     IF j->>'movimiento' IS NULL THEN
       INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,hash_dedupe,importado_por)
       VALUES(p_org,p_cuenta,ev.fecha,ev.concepto,coalesce(ev.referencia,''),greatest(-ev.importe,0),greatest(ev.importe,0),
         'manual-extracto-'||ev.id::text,actor) RETURNING * INTO m;
     ELSE
       SELECT * INTO STRICT m FROM public.bbva_movimientos b WHERE b.id=(j->>'movimiento')::uuid
         AND b.organization_id=p_org AND b.cuenta_bancaria_id=p_cuenta FOR UPDATE;
     END IF;
     SELECT b.xmin::text INTO STRICT rev_mov FROM public.bbva_movimientos b WHERE b.id=m.id;
     PERFORM public.banco_operar(p_cuenta,'clasificar',jsonb_build_object('linea',ev.id,'versionLinea',j->'versionLinea',
       'naturaleza',j->'naturaleza','soporte','Orden bancaria','detalle',detalle,'aclaracion',false));
     PERFORM public.banco_operar(p_cuenta,'confirmar',jsonb_build_object('solicitud',req,'modo','remesa','partidas',jsonb_build_array(
       jsonb_build_object('linea',ev.id,'movimiento',m.id,'importe',abs(ev.importe),'motivo',detalle,
       'version',rev_mov,'versionLinea',public.banco_version_linea(ev),'versionSaldo',public.banco_version_saldo(m,0)))));
     SELECT b.id INTO STRICT id_vinculo FROM public.banco_aplicaciones b WHERE b.solicitud=req
       AND b.evidencia_id=ev.id AND b.movimiento_id=m.id AND b.importe=abs(ev.importe) AND b.reverso IS NULL;
     j:=j||jsonb_build_object('movimiento',m.id);
   END IF;
   v:=v||jsonb_build_array(jsonb_build_object('id',id_vinculo,'aplicacion',id_vinculo,'linea',j->'linea',
     'movimiento',j->'movimiento','importe',abs((j->>'importe')::numeric),'pendiente',0,'naturaleza',j->'naturaleza'));
 END LOOP;
 IF public.saldo_cuenta_bancaria(p_cuenta) IS DISTINCT FROM (vista->>'saldoFinal')::numeric
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF vista->>'estado'='disponible' THEN
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
   VALUES(p_org,actor,'conciliar_apuntes_extracto','tesoreria',(vista->>'linea')::uuid,'Apuntes del extracto',
     jsonb_build_object('cuenta',p_cuenta,'vinculos',v,'solicitud',p_datos->'clave'));
 END IF;
 RETURN jsonb_build_object('vinculos',v,'neto',vista->'neto','saldo',vista->'saldoFinal');
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._apuntes_extracto_aplicar(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

--> statement-breakpoint
-- Usar los mismos puntos de acceso para la vista web y las decisiones MCP.
-- mcp_servicio conserva las credenciales, el alcance, la caducidad y los acuses.
DO $apuntes_extracto$
DECLARE
 banco text:=pg_get_functiondef('public.banco_operar(uuid,text,jsonb)'::regprocedure);
 resumen text:=pg_get_functiondef('public._mcp_resumen(uuid,jsonb)'::regprocedure);
 aplicar text:=pg_get_functiondef('public._mcp_aplicar(public.mcp_solicitudes)'::regprocedure);
 erp text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 srv text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 lista text:=pg_get_functiondef('mcp_privado.solicitudes(public.mcp_accesos,jsonb)'::regprocedure);
 marca_banco text:=$m$IF p_accion IN ('traspasar','separar') THEN$m$;
 marca_resumen text:=$m$IF p_datos->>'accion' IN ('clasificar','vinculos_individuales') THEN$m$;
 marca_aplicar text:=$m$IF r->>'accion' IN ('clasificar','vinculos_individuales') THEN$m$;
 marca_erp text:=$m$IF s.datos->>'accion' IN ('clasificar','vinculos_individuales') AND ($m$;
 marca_acuse text:=$m$WHEN s.datos->>'accion' IN ('clasificar','vinculos_individuales')
     THEN s.acuse-'motivo'$m$;
 marca_publica text:=$m$WHEN s.datos->>'accion'='clasificar' THEN s.resumen-ARRAY['motivo','referencia']$m$;
 marca_conflicto text:=$m$(p_datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales')
           OR x.datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales'))$m$;
 marca_lista text:=$m$NOT IN ('clasificar','vinculos_individuales','consolidacion_embarques')$m$;
BEGIN
 IF cardinality(string_to_array(banco,marca_banco))<>2
   OR cardinality(string_to_array(resumen,marca_resumen))<>2
   OR cardinality(string_to_array(aplicar,marca_aplicar))<>2
   OR cardinality(string_to_array(erp,marca_erp))<>2
   OR cardinality(string_to_array(srv,marca_acuse))<>2
   OR cardinality(string_to_array(srv,marca_publica))<>2
   OR cardinality(string_to_array(srv,marca_conflicto))<>2
   OR cardinality(string_to_array(lista,marca_lista))<>2
 THEN RAISE EXCEPTION 'Revisar los contratos de conciliación de apuntes antes de aplicar la migración'; END IF;
 EXECUTE replace(banco,marca_banco,$s$IF p_accion='previsualizar_apuntes_extracto' THEN
   RETURN public._apuntes_extracto_vista(org,p_cuenta,p_datos);
 ELSIF p_accion='conciliar_apuntes_extracto' THEN
   RETURN public._apuntes_extracto_aplicar(org,p_cuenta,p_datos);
 END IF;
 $s$||marca_banco);
 EXECUTE replace(resumen,marca_resumen,$s$IF p_datos->>'accion'='apuntes_extracto' THEN
   IF p_datos-ARRAY['accion','clave','cuenta','statementId','version','linea','contraparte','naturaleza','motivo']<>'{}'
     OR (p_datos->>'clave')::uuid IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   r:=public._apuntes_extracto_vista(p_org,(p_datos->>'cuenta')::uuid,p_datos);
   IF r->>'estado' IS DISTINCT FROM 'disponible' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   RETURN r;
 END IF;
 $s$||marca_resumen);
 EXECUTE replace(aplicar,marca_aplicar,$s$IF r->>'accion'='apuntes_extracto' THEN
   IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
     OR p_s.cuenta IS DISTINCT FROM (r->>'cuenta')::uuid OR p_s.vence<=clock_timestamp()
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   RETURN public._apuntes_extracto_aplicar(p_s.org,p_s.cuenta,p_s.datos||jsonb_build_object(
     'revision',r->'version','revisionConfirmada',true));
 END IF;
 $s$||marca_aplicar);
 EXECUTE replace(erp,marca_erp,$s$IF s.datos->>'accion' IN ('clasificar','vinculos_individuales','apuntes_extracto') AND ($s$);
 -- Incluir las dos líneas de devoluciones en el control de propuestas simultáneas, sin usar datos del titular.
 srv:=replace(srv,marca_conflicto,$s$(p_datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales','apuntes_extracto')
           OR x.datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales','apuntes_extracto'))$s$);
 IF cardinality(string_to_array(srv,$m$jsonb_array_elements(coalesce(x.datos->'partidas',jsonb_build_array(x.datos))) previa$m$))<>2
   OR cardinality(string_to_array(srv,$m$jsonb_array_elements(coalesce(p_datos->'partidas',jsonb_build_array(p_datos))) propuesta$m$))<>2
 THEN RAISE EXCEPTION 'Revisar los contratos de conciliación de apuntes antes de aplicar la migración'; END IF;
 srv:=replace(srv,$m$jsonb_array_elements(coalesce(x.datos->'partidas',jsonb_build_array(x.datos))) previa$m$,
   $s$jsonb_array_elements(CASE WHEN x.datos->>'accion'='apuntes_extracto' THEN x.resumen->'partidas'
       ELSE coalesce(x.datos->'partidas',jsonb_build_array(x.datos)) END) previa$s$);
 srv:=replace(srv,$m$jsonb_array_elements(coalesce(p_datos->'partidas',jsonb_build_array(p_datos))) propuesta$m$,
   $s$jsonb_array_elements(CASE WHEN p_datos->>'accion'='apuntes_extracto' THEN res->'partidas'
       ELSE coalesce(p_datos->'partidas',jsonb_build_array(p_datos)) END) propuesta$s$);
 srv:=replace(srv,marca_acuse,$s$WHEN s.datos->>'accion'='apuntes_extracto' THEN s.acuse-ARRAY['motivo','autor','responsable']
     $s$||marca_acuse);
 srv:=replace(srv,marca_publica,$s$WHEN s.datos->>'accion'='apuntes_extracto' THEN jsonb_set(s.resumen-'motivo','{partidas}',
       (SELECT jsonb_agg(p-ARRAY['referencia','concepto','versionLinea','versionSaldo'] ORDER BY n)
        FROM jsonb_array_elements(s.resumen->'partidas') WITH ORDINALITY t(p,n)))
     $s$||marca_publica);
 EXECUTE srv;
 EXECUTE replace(lista,marca_lista,$s$NOT IN ('clasificar','vinculos_individuales','consolidacion_embarques','apuntes_extracto')$s$);
END $apuntes_extracto$;
