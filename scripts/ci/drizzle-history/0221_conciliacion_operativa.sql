-- Las clasificaciones y sus rectificaciones son aditivas. Nunca crean cargos, cobros, REP ni pólizas.
ALTER TABLE public.banco_revision
 ADD COLUMN contraparte uuid REFERENCES public.banco_evidencias(id),
 ADD COLUMN tipo_cambio numeric,
 ADD COLUMN historica boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT banco_revision_par CHECK (contraparte IS NULL OR
   (contraparte<>evidencia_id AND naturaleza='Traspaso' AND NOT historica AND NOT aclaracion)),
 DROP CONSTRAINT banco_revision_naturaleza_check,
 ADD CONSTRAINT banco_revision_naturaleza_check CHECK (naturaleza IN
   ('Cobro','Costo','Gasto','Anticipo','Activo','Préstamo','Capital','Traspaso','Terceros','Reintegro',
    'Impuesto','Otro','Por identificar','Comisión bancaria','IVA bancario'));
--> statement-breakpoint
-- xmin del apunte no cambia cuando se distribuye su saldo disponible desde otra sesión.
CREATE FUNCTION public.banco_version_saldo(m public.bbva_movimientos, aplicado numeric)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(m.id,m.cuenta_bancaria_id,m.fecha,m.referencia,
   m.concepto,m.saldo,m.abono,m.cargo,m.pago_factura_id,m.pago_proveedor_id,m.pago_factura_lote_id,
   m.pago_proveedor_lote_id,m.traspaso_id,m.anticipo_proveedor_id,round(aplicado,2))::text,'UTF8')),'hex')
$$;
CREATE FUNCTION public.banco_version_linea(e public.banco_evidencias, omitir uuid DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(e.id,e.fecha,e.cuenta_id,e.moneda,e.importe,e.saldo,
   e.origen,e.referencia,e.concepto,(SELECT max(r.id) FROM public.banco_revision r WHERE r.evidencia_id=e.id),
   (SELECT count(*) FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id AND a.solicitud IS DISTINCT FROM omitir))::text,'UTF8')),'hex')
$$;
REVOKE ALL ON FUNCTION public.banco_version_saldo(public.bbva_movimientos,numeric),
 public.banco_version_linea(public.banco_evidencias,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Cada relación ocupa dos revisiones simétricas en la misma transacción. Las cuentas se bloquean en orden de UUID.
CREATE FUNCTION public.banco_traspaso(ev public.banco_evidencias, accion text, datos jsonb, cierre date)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE otra public.banco_evidencias; par_a uuid; par_b uuid; historica_a boolean; historica_b boolean;
 tc numeric; mxn numeric; usd numeric; razon text:=nullif(trim(datos->>'detalle'),''); separar boolean:=accion='separar';
BEGIN
 IF ev.fecha<=cierre THEN RAISE EXCEPTION 'LC_PERIODO_CERRADO'; END IF;
 IF accion='contrapartes' THEN
   RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
     'id',b.id,'fecha',b.fecha,'referencia',b.referencia,'concepto',b.concepto,'importe',b.importe,
     'moneda',b.moneda,'cuenta',c.alias,'versionLinea',public.banco_version_linea(b)) ORDER BY abs(b.fecha-ev.fecha),b.fecha,b.id),'[]')
   FROM public.banco_evidencias b
   JOIN public.cuentas_bancarias c ON c.id=b.cuenta_id AND c.organization_id=ev.organization_id
     AND c.activa AND c.deleted_at IS NULL AND c.moneda::text=b.moneda
   LEFT JOIN LATERAL (SELECT r.contraparte,r.historica FROM public.banco_revision r
     WHERE r.evidencia_id=b.id ORDER BY r.id DESC LIMIT 1) v ON true
   WHERE b.organization_id=ev.organization_id AND b.cuenta_id<>ev.cuenta_id AND sign(b.importe)<>sign(ev.importe)
     AND (b.moneda<>ev.moneda OR b.importe=-ev.importe)
     AND (cierre IS NULL OR b.fecha>cierre) AND v.contraparte IS NULL AND NOT coalesce(v.historica,false));
 END IF;
 SELECT b.* INTO otra FROM public.banco_evidencias b
 JOIN public.cuentas_bancarias c ON c.id=b.cuenta_id AND c.organization_id=ev.organization_id
   AND c.activa AND c.deleted_at IS NULL AND c.moneda::text=b.moneda
 WHERE b.organization_id=ev.organization_id AND b.cuenta_id<>ev.cuenta_id AND b.id=(datos->>'contraparte')::uuid;
 IF NOT FOUND OR razon IS NULL OR sign(otra.importe)=sign(ev.importe)
   THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
 IF otra.fecha<=cierre THEN RAISE EXCEPTION 'LC_PERIODO_CERRADO'; END IF;
 IF datos->>'versionLinea' IS DISTINCT FROM public.banco_version_linea(ev) OR
    (NOT separar AND datos->>'versionOtra' IS DISTINCT FROM public.banco_version_linea(otra)) THEN
   RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
 SELECT r.contraparte,r.historica INTO par_a,historica_a FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1;
 SELECT r.contraparte,r.historica INTO par_b,historica_b FROM public.banco_revision r WHERE r.evidencia_id=otra.id ORDER BY r.id DESC LIMIT 1;
 IF separar THEN
   IF par_a IS DISTINCT FROM otra.id OR par_b IS DISTINCT FROM ev.id THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
   INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(ev.id,'Traspaso','Por revisar',true,razon,auth.uid()),(otra.id,'Traspaso','Por revisar',true,razon,auth.uid());
 ELSE
   IF par_a IS NOT NULL OR par_b IS NOT NULL OR historica_a OR historica_b THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
   -- Un cobro o pago de un tercero no puede quedar etiquetado como traspaso propio.
   IF EXISTS(SELECT FROM public.banco_aplicaciones a JOIN public.bbva_movimientos m ON m.id=a.movimiento_id
       WHERE a.evidencia_id IN (ev.id,otra.id) AND a.reverso IS NULL
       AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id)
       AND num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id,m.pago_proveedor_id,
         m.pago_proveedor_lote_id,m.anticipo_proveedor_id)>0)
     THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
   IF ev.moneda=otra.moneda THEN
     IF ev.importe<>-otra.importe THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
   ELSE
     tc:=(datos->>'tipoCambio')::numeric;
     mxn:=abs(CASE WHEN ev.moneda='MXN' THEN ev.importe ELSE otra.importe END);
     usd:=abs(CASE WHEN ev.moneda='USD' THEN ev.importe ELSE otra.importe END);
     IF ev.moneda NOT IN ('USD','MXN') OR otra.moneda NOT IN ('USD','MXN') OR tc IS NULL OR tc<=0 OR
       tc>=100000 OR tc<>round(tc,8) OR round(usd*tc,2)<>mxn THEN RAISE EXCEPTION 'LC_BANCO_TC'; END IF;
   END IF;
   INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor,contraparte,tipo_cambio)
   VALUES(ev.id,'Traspaso','Orden bancaria',false,razon,auth.uid(),otra.id,tc),
     (otra.id,'Traspaso','Orden bancaria',false,razon,auth.uid(),ev.id,tc);
 END IF;
 RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.banco_traspaso(public.banco_evidencias,text,jsonb,date)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.banco_operar(p_cuenta uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE
 org uuid:=public.org_scope(); actor uuid:=auth.uid(); divisa text; cierre date;
 inicio date; fin date; corte date; saldo_inicial numeric; cantidad int; fila jsonb; importe numeric; motivo text;
 ev public.banco_evidencias; mov public.bbva_movimientos; original public.banco_aplicaciones;
 binario bytea; fuente text; req uuid; ref text; n int; aplicado numeric; disponible numeric; archivo text;
BEGIN
 IF actor IS NULL OR org IS NULL OR NOT public.conciliacion_habilitada(org) OR NOT EXISTS (
   SELECT FROM public.organization_members om WHERE om.organization_id=org AND om.user_id=actor
   AND om.role::text IN ('admin','admin_org','contador','tesorero')
 ) THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 -- Un mismo orden de bloqueo para importación, confirmación y contrapartida.
 IF p_accion IN ('traspasar','separar') THEN
   PERFORM 1 FROM public.cuentas_bancarias c WHERE c.organization_id=org AND (
     c.id=p_cuenta OR c.id=(SELECT b.cuenta_id FROM public.banco_evidencias b
       WHERE b.id=(p_datos->>'contraparte')::uuid AND b.organization_id=org))
   ORDER BY c.id FOR UPDATE;
 END IF;
 SELECT c.moneda::text,c.fecha_saldo_inicial,c.saldo_inicial INTO STRICT divisa,corte,saldo_inicial FROM public.cuentas_bancarias c
 WHERE c.id=p_cuenta AND c.organization_id=org AND c.deleted_at IS NULL AND c.activa FOR UPDATE;
 cierre:=public.cierre_periodo_fecha(org);
 inicio:=(p_datos->>'inicio')::date; fin:=(p_datos->>'fin')::date;
 IF p_accion IN ('recibir','revisar') AND (inicio IS NULL OR fin IS NULL OR fin-inicio NOT BETWEEN 0 AND 92)
 THEN RAISE EXCEPTION 'LC_BANCO_RANGO'; END IF;
 IF p_accion='original' THEN
   SELECT encode(a.contenido,'base64') INTO STRICT ref FROM public.banco_originales a
     JOIN public.banco_evidencias b ON b.cuenta_id=a.cuenta_id AND b.origen=a.digest
     WHERE b.id=(p_datos->>'linea')::uuid AND b.cuenta_id=p_cuenta AND b.organization_id=org;
   RETURN to_jsonb(ref);
 ELSIF p_accion='recibir' THEN
   IF EXISTS(SELECT FROM public.banco_estados d WHERE d.organization_id=org AND d.cuenta_id=p_cuenta
       AND d.motivo_retiro IS NULL AND d.desde<=fin AND d.hasta>=inicio) THEN RAISE EXCEPTION 'LC_PDF_DUPLICADO'; END IF;
   archivo:=nullif(btrim(p_datos->>'archivo'),'');
   IF archivo IS NULL OR length(archivo)>255 OR coalesce(jsonb_array_length(p_datos->'filas'),0) NOT BETWEEN 1 AND 5000
   THEN RAISE EXCEPTION 'LC_BANCO_ARCHIVO'; END IF;
   IF p_datos->>'moneda' IS DISTINCT FROM divisa OR inicio<=cierre THEN RAISE EXCEPTION 'LC_BANCO_MONEDA_O_CIERRE'; END IF;
   IF EXISTS(SELECT FROM jsonb_to_recordset(p_datos->'filas') x(fecha date,cargo numeric,abono numeric,saldo numeric)
     WHERE x.fecha IS NULL OR x.fecha NOT BETWEEN inicio AND fin OR x.cargo IS NULL OR x.abono IS NULL
     OR x.cargo<0 OR x.abono<0 OR (x.cargo>0)=(x.abono>0)
     OR x.cargo<>round(x.cargo,2) OR x.abono<>round(x.abono,2) OR x.saldo<>round(x.saldo,2)
     OR x.cargo::text='NaN' OR x.abono::text='NaN' OR x.saldo::text='NaN')
   THEN RAISE EXCEPTION 'LC_BANCO_FILA_INVALIDA'; END IF;
   IF archivo !~* '[.](xlsx|csv)$' OR coalesce(length(p_datos->>'original'),0) NOT BETWEEN 1 AND 11184812
     THEN RAISE EXCEPTION 'LC_BANCO_ORIGINAL'; END IF;
   binario:=decode(p_datos->>'original','base64');
   fuente:=encode(sha256(binario),'hex');
   INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(p_cuenta,fuente,binario,archivo,actor)
   ON CONFLICT DO NOTHING;
   WITH datos AS (
     SELECT x.*,o.i,encode(sha256(convert_to(jsonb_build_array(x.fecha,trim(x.concepto),trim(x.referencia),
       round(x.abono-x.cargo,2))::text,'UTF8')),'hex') AS firma
     FROM jsonb_array_elements(p_datos->'filas') WITH ORDINALITY o(v,i)
     CROSS JOIN LATERAL jsonb_to_record(o.v) x(fecha date,concepto text,referencia text,cargo numeric,abono numeric,saldo numeric)
   )
   INSERT INTO public.banco_evidencias(organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,archivo,huella,ocurrencia,autor,origen)
   SELECT org,p_cuenta,divisa,d.fecha,d.referencia,d.concepto,d.abono-d.cargo,d.saldo,archivo,d.firma,
     row_number() OVER(PARTITION BY d.firma ORDER BY d.i),actor,fuente FROM datos d
   ON CONFLICT(cuenta_id,huella,ocurrencia) DO NOTHING;
   GET DIAGNOSTICS cantidad=ROW_COUNT;
   RETURN jsonb_build_object('nuevas',cantidad,'repetidas',jsonb_array_length(p_datos->'filas')-cantidad);
 ELSIF p_accion='revisar' THEN
   IF EXISTS(SELECT FROM public.banco_evidencias b WHERE b.organization_id=org AND b.cuenta_id=p_cuenta
     AND b.fecha BETWEEN inicio AND fin AND b.moneda<>divisa) THEN RAISE EXCEPTION 'LC_BANCO_CUENTA_MONEDA'; END IF;
   RETURN jsonb_build_object('moneda',divisa,'cierre',cierre,'corte',corte,
     'aperturas',coalesce((SELECT jsonb_agg(jsonb_build_object('desde',d.desde,
       'banco',(v.lectura->>'opening')::numeric,'auxiliar',CASE WHEN d.desde>=corte THEN
       saldo_inicial+coalesce((SELECT sum(m.abono-m.cargo) FROM public.bbva_movimientos m
         WHERE m.organization_id=org AND m.cuenta_bancaria_id=p_cuenta AND m.deleted_at IS NULL
           AND m.fecha>=corte AND m.fecha<d.desde),0) END) ORDER BY d.desde)
       FROM public.banco_estados d JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version
       WHERE d.organization_id=org AND d.cuenta_id=p_cuenta AND d.moneda=divisa AND v.estado='verified'
         AND d.desde BETWEEN inicio AND fin),'[]'),
     'filas',coalesce((SELECT jsonb_agg(to_jsonb(b)-'autor'-'organization_id'-'huella'||
       jsonb_build_object('versionLinea',public.banco_version_linea(b),'revision',r.info,
         'vinculos',coalesce(a.info,'[]'),'historial',coalesce(a.historial,'[]')) ORDER BY b.fecha,b.creado,b.id)
       FROM public.banco_evidencias b
       LEFT JOIN LATERAL (SELECT to_jsonb(v)-'autor'||jsonb_build_object('otraCuenta',c.alias,'otraFecha',o.fecha,
         'otraMoneda',o.moneda,'otroImporte',o.importe) info
         FROM public.banco_revision v LEFT JOIN public.banco_evidencias o ON o.id=v.contraparte AND o.organization_id=org
         LEFT JOIN public.cuentas_bancarias c ON c.id=o.cuenta_id AND c.organization_id=org
         WHERE v.evidencia_id=b.id ORDER BY v.id DESC LIMIT 1) r ON true
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('id',z.id,'movimiento',z.movimiento_id,'importe',z.importe,'motivo',z.motivo))
           FILTER(WHERE z.reverso IS NULL AND NOT EXISTS (SELECT FROM public.banco_aplicaciones t WHERE t.reverso=z.id)) info,
           jsonb_agg(jsonb_build_object('id',z.id,'movimiento',z.movimiento_id,'importe',z.importe,'motivo',z.motivo,
             'reverso',z.reverso,'fecha',m.fecha,'referencia',m.referencia,'autor',z.autor,'creado',z.creado,
             'cobros',coalesce((SELECT jsonb_agg(jsonb_build_object('fechaPago',p.fecha_pago,'estadoRep',p.estado_rep,
               'timbrado',p.timbrado_rep_en) ORDER BY p.fecha_pago,p.id) FROM public.pagos_factura p
               WHERE p.organization_id=org AND p.deleted_at IS NULL
                 AND (p.id=m.pago_factura_id OR p.lote_id=m.pago_factura_lote_id)),'[]'))
             ORDER BY z.creado,z.id) historial
         FROM public.banco_aplicaciones z LEFT JOIN public.bbva_movimientos m ON m.id=z.movimiento_id
           AND m.organization_id=org AND m.cuenta_bancaria_id=p_cuenta
         WHERE z.evidencia_id=b.id) a ON true
       WHERE b.organization_id=org AND b.cuenta_id=p_cuenta AND b.fecha BETWEEN inicio AND fin),'[]'),
     'movimientos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'fecha',m.fecha,'referencia',coalesce(m.referencia,''),
       'concepto',coalesce(m.concepto,''),'importe',m.abono-m.cargo,'aplicado',coalesce(u.total,0),'version',m.xmin::text,
       'versionSaldo',public.banco_version_saldo(m,coalesce(u.total,0)),'repeticiones',k.n) ORDER BY m.fecha,m.id)
       FROM public.bbva_movimientos m LEFT JOIN LATERAL (
         SELECT sum(CASE WHEN x.reverso IS NULL THEN x.importe ELSE -x.importe END) total
         FROM public.banco_aplicaciones x WHERE x.movimiento_id=m.id) u ON true
       JOIN (SELECT x.fecha,x.abono-x.cargo neto,lower(trim(x.referencia)) referencia,count(*) n
         FROM public.bbva_movimientos x WHERE x.organization_id=org AND x.cuenta_bancaria_id=p_cuenta
           AND x.deleted_at IS NULL AND x.fecha BETWEEN inicio-3 AND fin+3
         GROUP BY x.fecha,x.abono-x.cargo,lower(trim(x.referencia))) k
         ON k.fecha=m.fecha AND k.neto=m.abono-m.cargo AND k.referencia=lower(trim(m.referencia))
       WHERE m.organization_id=org AND m.cuenta_bancaria_id=p_cuenta AND m.deleted_at IS NULL
         AND m.fecha BETWEEN inicio-3 AND fin+3 AND (cierre IS NULL OR m.fecha>cierre)
         AND abs(m.abono-m.cargo)>coalesce(u.total,0)),'[]'));
 ELSIF p_accion IN ('clasificar','contrapartes','traspasar','separar') THEN
   SELECT * INTO ev FROM public.banco_evidencias WHERE id=(p_datos->>'linea')::uuid AND cuenta_id=p_cuenta AND organization_id=org;
   IF NOT FOUND OR ev.moneda<>divisa THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
   IF ev.fecha<=cierre THEN RAISE EXCEPTION 'LC_PERIODO_CERRADO'; END IF;
   IF p_accion<>'clasificar' THEN RETURN public.banco_traspaso(ev,p_accion,p_datos,cierre); END IF;
   IF p_datos?'versionLinea' AND p_datos->>'versionLinea' IS DISTINCT FROM public.banco_version_linea(ev)
     THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
   IF (SELECT r.contraparte FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1) IS NOT NULL
      OR (p_datos->>'naturaleza'='Traspaso' AND (p_datos->>'aclaracion')::boolean IS NOT TRUE)
     THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
   IF coalesce((p_datos->>'historica')::boolean,false) AND EXISTS (
       SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=ev.id AND a.reverso IS NULL
        AND NOT EXISTS (SELECT FROM public.banco_aplicaciones t WHERE t.reverso=a.id))
     THEN RAISE EXCEPTION 'LC_BANCO_HISTORICA'; END IF;
   INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor,historica)
   VALUES(ev.id,p_datos->>'naturaleza',p_datos->>'soporte',(p_datos->>'aclaracion')::boolean,
     nullif(trim(p_datos->>'detalle'),''),actor,coalesce((p_datos->>'historica')::boolean,false));
   RETURN jsonb_build_object('ok',true);
 ELSIF p_accion IN ('confirmar','revertir') THEN
   req:=(p_datos->>'solicitud')::uuid; n:=jsonb_array_length(p_datos->'partidas');
   IF req IS NULL OR n IS NULL OR n NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'LC_BANCO_SOLICITUD'; END IF;
   FOR fila IN SELECT value FROM jsonb_array_elements(p_datos->'partidas') LOOP
     motivo:=nullif(trim(fila->>'motivo'),'');
     IF motivo IS NULL THEN RAISE EXCEPTION 'LC_BANCO_MOTIVO'; END IF;
     IF p_accion='revertir' THEN
       SELECT * INTO STRICT original FROM public.banco_aplicaciones WHERE id=(fila->>'vinculo')::uuid AND reverso IS NULL;
       importe:=original.importe;
     ELSE
       importe:=(fila->>'importe')::numeric;
       IF importe IS NULL OR importe<=0 OR importe<>round(importe,2) OR importe::text='NaN' THEN RAISE EXCEPTION 'LC_BANCO_IMPORTE'; END IF;
     END IF;
     SELECT * INTO STRICT ev FROM public.banco_evidencias WHERE organization_id=org AND cuenta_id=p_cuenta
       AND id=coalesce(original.evidencia_id,(fila->>'linea')::uuid);
     SELECT * INTO STRICT mov FROM public.bbva_movimientos WHERE organization_id=org AND cuenta_bancaria_id=p_cuenta
       AND id=coalesce(original.movimiento_id,(fila->>'movimiento')::uuid) FOR UPDATE;
     IF ev.fecha<=cierre OR mov.fecha<=cierre THEN RAISE EXCEPTION 'LC_PERIODO_CERRADO'; END IF;
     IF EXISTS(SELECT FROM public.banco_aplicaciones WHERE solicitud=req AND evidencia_id=ev.id AND movimiento_id=mov.id
       AND banco_aplicaciones.importe=importe AND reverso IS NOT DISTINCT FROM original.id AND autor=actor AND banco_aplicaciones.motivo=motivo)
     THEN CONTINUE; END IF;
     IF p_accion='confirmar' THEN
       IF mov.deleted_at IS NOT NULL OR sign(mov.abono-mov.cargo)<>sign(ev.importe) OR ev.moneda<>divisa
         OR NOT EXISTS(SELECT FROM public.bbva_movimientos WHERE id=mov.id AND xmin::text=fila->>'version')
       THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
       SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0) INTO aplicado
       FROM public.banco_aplicaciones a WHERE a.evidencia_id=ev.id;
       SELECT abs(mov.abono-mov.cargo)-coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
       INTO disponible FROM public.banco_aplicaciones a WHERE a.movimiento_id=mov.id;
       IF (fila?'versionLinea' AND public.banco_version_linea(ev,req) IS DISTINCT FROM fila->>'versionLinea')
          OR (fila?'versionSaldo' AND public.banco_version_saldo(mov,abs(mov.abono-mov.cargo)-disponible)
             IS DISTINCT FROM fila->>'versionSaldo')
         THEN RAISE EXCEPTION 'LC_BANCO_REVISAR'; END IF;
       IF coalesce((SELECT r.historica FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1),false)
         THEN RAISE EXCEPTION 'LC_BANCO_HISTORICA'; END IF;
       IF aplicado+importe>abs(ev.importe) OR importe>disponible THEN RAISE EXCEPTION 'LC_BANCO_EXCESO'; END IF;
       IF coalesce((SELECT r.aclaracion FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1),false)
         THEN RAISE EXCEPTION 'LC_BANCO_ACLARACION'; END IF;
       IF num_nonnulls(mov.pago_factura_id,mov.pago_factura_lote_id,mov.pago_proveedor_id,
         mov.pago_proveedor_lote_id,mov.anticipo_proveedor_id)>0
         AND (SELECT r.contraparte FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1) IS NOT NULL
       THEN RAISE EXCEPTION 'LC_BANCO_TRASPASO'; END IF;
       IF coalesce(p_datos->>'modo','')<>'remesa' THEN
         ref:=lower(trim(ev.referencia));
         IF ref='' OR ref IS DISTINCT FROM lower(trim(mov.referencia)) OR ev.fecha<>mov.fecha OR importe<>abs(ev.importe)
           OR importe<>abs(mov.abono-mov.cargo)
           OR (SELECT count(*) FROM public.bbva_movimientos x WHERE x.cuenta_bancaria_id=p_cuenta AND x.deleted_at IS NULL
             AND x.fecha=ev.fecha AND x.abono-x.cargo=ev.importe AND lower(trim(x.referencia))=ref)<>1
           OR (SELECT count(*) FROM public.banco_evidencias x WHERE x.cuenta_id=p_cuenta AND x.fecha=ev.fecha
             AND x.importe=ev.importe AND lower(trim(x.referencia))=ref)<>1
         THEN RAISE EXCEPTION 'LC_BANCO_AMBIGUA'; END IF;
       ELSIF (p_datos->'partidas'->0->>'linea')::uuid IS DISTINCT FROM ev.id THEN
         RAISE EXCEPTION 'LC_BANCO_REMESA';
       END IF;
     END IF;
     INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,reverso,solicitud)
       VALUES(ev.id,mov.id,importe,motivo,actor,original.id,req);
   END LOOP;
   RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'LC_BANCO_ACCION';
END $$;
REVOKE ALL ON FUNCTION public.banco_operar(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_operar(uuid,text,jsonb) TO authenticated;
