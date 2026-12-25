-- Sólo el operador del despliegue habilita la empresa. Una vinculación nueva nace deshabilitada.
ALTER TABLE public.lp_connections ADD COLUMN conciliacion_2027 boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.conciliacion_habilitada(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (SELECT FROM public.lp_connections c WHERE c.org=p_org AND c.org=public.org_scope()
   AND c.conciliacion_2027 AND auth.uid() IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.conciliacion_habilitada(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.conciliacion_habilitada(uuid) TO authenticated;
--> statement-breakpoint
-- Recepción independiente. Ningún trigger bancario ni movimiento nuevo en el auxiliar.
-- Para este piloto acotado, los originales privados y las líneas se reciben en una transacción.
CREATE TABLE public.banco_originales (
 cuenta_id uuid NOT NULL REFERENCES public.cuentas_bancarias(id),
 digest text NOT NULL, contenido bytea NOT NULL CHECK(octet_length(contenido) BETWEEN 1 AND 8388608),
 archivo text NOT NULL, autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(cuenta_id,digest)
);
ALTER TABLE public.banco_originales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.banco_originales FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.banco_evidencias (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 cuenta_id uuid NOT NULL REFERENCES public.cuentas_bancarias(id),
 moneda text NOT NULL, fecha date NOT NULL,
 referencia text NOT NULL, concepto text NOT NULL,
 importe numeric(19,2) NOT NULL CHECK (importe <> 0), saldo numeric(19,2),
 archivo text NOT NULL, huella text NOT NULL, ocurrencia int NOT NULL CHECK(ocurrencia > 0),
 autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
 origen text NOT NULL, FOREIGN KEY(cuenta_id,origen) REFERENCES public.banco_originales(cuenta_id,digest),
 UNIQUE(cuenta_id, huella, ocurrencia)
);
CREATE INDEX banco_evidencias_periodo ON public.banco_evidencias(cuenta_id,fecha,id);
CREATE TABLE public.banco_aplicaciones (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 evidencia_id uuid NOT NULL REFERENCES public.banco_evidencias(id),
 movimiento_id uuid NOT NULL REFERENCES public.bbva_movimientos(id),
 importe numeric(19,2) NOT NULL CHECK (importe > 0),
 motivo text NOT NULL, autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
 reverso uuid UNIQUE REFERENCES public.banco_aplicaciones(id),
 solicitud uuid NOT NULL, UNIQUE(solicitud,evidencia_id,movimiento_id)
);
CREATE INDEX banco_aplicaciones_mov ON public.banco_aplicaciones(movimiento_id);
CREATE INDEX banco_aplicaciones_ev ON public.banco_aplicaciones(evidencia_id);
CREATE TABLE public.banco_revision (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 evidencia_id uuid NOT NULL REFERENCES public.banco_evidencias(id),
 naturaleza text NOT NULL CHECK (naturaleza IN ('Cobro','Costo','Gasto','Anticipo','Activo','Préstamo','Capital','Traspaso','Terceros','Reintegro','Impuesto','Otro','Por identificar')),
 soporte text NOT NULL CHECK(soporte IN ('CFDI','Invoice extranjera','Nota relacionada','Contrato','Orden bancaria','Acta','Pedimento','Otro','Por revisar')),
 aclaracion boolean NOT NULL, detalle text NOT NULL,
 autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX banco_revision_ev ON public.banco_revision(evidencia_id,id DESC);
CREATE TABLE public.invoice_expediente (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 factura_id uuid NOT NULL REFERENCES public.proveedor_facturas(id),
 pais text NOT NULL, identificacion text NOT NULL, beneficiario text NOT NULL,
 transporte text NOT NULL, fin_servicio date NOT NULL, comprobante text NOT NULL,
 remesa text NOT NULL, notas text NOT NULL,
 autor uuid NOT NULL, creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_expediente_factura ON public.invoice_expediente(factura_id,id DESC);
ALTER TABLE public.banco_evidencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banco_aplicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banco_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_expediente ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.banco_evidencias,public.banco_aplicaciones,public.banco_revision,public.invoice_expediente FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.banco_operar(p_cuenta uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE
 org uuid:=public.org_scope(); actor uuid:=auth.uid(); divisa text; cierre date;
 inicio date; fin date; cantidad int; fila jsonb; importe numeric; motivo text;
 ev public.banco_evidencias; mov public.bbva_movimientos; original public.banco_aplicaciones;
 binario bytea; fuente text; req uuid; ref text; n int; aplicado numeric; disponible numeric; archivo text;
BEGIN
 IF actor IS NULL OR org IS NULL OR NOT public.conciliacion_habilitada(org) OR NOT EXISTS (
   SELECT FROM public.organization_members om WHERE om.organization_id=org AND om.user_id=actor
   AND om.role::text IN ('admin','admin_org','contador','tesorero','super_admin')
 ) THEN RAISE EXCEPTION 'LC_BANCO_PERMISO'; END IF;
 -- Un mismo orden de bloqueo para importación, confirmación y contrapartida.
 SELECT c.moneda::text INTO STRICT divisa FROM public.cuentas_bancarias c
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
   RETURN jsonb_build_object('moneda',divisa,'cierre',cierre,
     'filas',coalesce((SELECT jsonb_agg(to_jsonb(b)-'autor'-'organization_id'-'huella'||
       jsonb_build_object('revision',r.info,'vinculos',coalesce(a.info,'[]')) ORDER BY b.fecha,b.creado,b.id)
       FROM public.banco_evidencias b
       LEFT JOIN LATERAL (SELECT to_jsonb(v)-'autor' info FROM public.banco_revision v WHERE v.evidencia_id=b.id ORDER BY v.id DESC LIMIT 1) r ON true
       LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',z.id,'movimiento',z.movimiento_id,'importe',z.importe,'motivo',z.motivo)) info
         FROM public.banco_aplicaciones z WHERE z.evidencia_id=b.id AND z.reverso IS NULL
         AND NOT EXISTS (SELECT FROM public.banco_aplicaciones t WHERE t.reverso=z.id)) a ON true
       WHERE b.organization_id=org AND b.cuenta_id=p_cuenta AND b.fecha BETWEEN inicio AND fin),'[]'),
     'movimientos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'fecha',m.fecha,'referencia',coalesce(m.referencia,''),
       'concepto',coalesce(m.concepto,''),'importe',m.abono-m.cargo,'aplicado',coalesce(u.total,0),'version',m.xmin::text) ORDER BY m.fecha,m.id)
       FROM public.bbva_movimientos m LEFT JOIN LATERAL (
         SELECT sum(CASE WHEN x.reverso IS NULL THEN x.importe ELSE -x.importe END) total
         FROM public.banco_aplicaciones x WHERE x.movimiento_id=m.id) u ON true
       WHERE m.organization_id=org AND m.cuenta_bancaria_id=p_cuenta AND m.deleted_at IS NULL
         AND m.fecha BETWEEN inicio-3 AND fin+3 AND (cierre IS NULL OR m.fecha>cierre)
         AND abs(m.abono-m.cargo)>coalesce(u.total,0)),'[]'));
 ELSIF p_accion='clasificar' THEN
   SELECT * INTO STRICT ev FROM public.banco_evidencias WHERE id=(p_datos->>'linea')::uuid AND cuenta_id=p_cuenta AND organization_id=org;
   IF ev.fecha<=cierre THEN RAISE EXCEPTION 'LC_PERIODO_CERRADO'; END IF;
   INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(ev.id,p_datos->>'naturaleza',p_datos->>'soporte',(p_datos->>'aclaracion')::boolean,nullif(trim(p_datos->>'detalle'),''),actor);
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
       IF aplicado+importe>abs(ev.importe) OR importe>disponible THEN RAISE EXCEPTION 'LC_BANCO_EXCESO'; END IF;
       IF coalesce((SELECT r.aclaracion FROM public.banco_revision r WHERE r.evidencia_id=ev.id ORDER BY r.id DESC LIMIT 1),false)
         THEN RAISE EXCEPTION 'LC_BANCO_ACLARACION'; END IF;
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
REVOKE ALL ON FUNCTION public.banco_operar(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.banco_operar(uuid,text,jsonb) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.invoice_documentar(p_factura uuid,p_datos jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid:=public.org_scope(); f public.proveedor_facturas; actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR NOT public.conciliacion_habilitada(org) OR NOT EXISTS(SELECT FROM public.organization_members m WHERE m.organization_id=org AND m.user_id=actor
   AND m.role::text IN ('admin','admin_org','contador','super_admin')) THEN RAISE EXCEPTION 'LC_CXP_PERMISO'; END IF;
 SELECT x.* INTO STRICT f FROM public.proveedor_facturas x JOIN public.proveedores t
 ON t.id=x.proveedor_id AND t.organization_id=org AND t.origen_proveedor='Extranjero'
 WHERE x.organization_id=org AND x.id=p_factura AND x.deleted_at IS NULL FOR UPDATE OF x;
 IF p_datos IS NOT NULL THEN
   IF f.fecha_emision<=public.cierre_periodo_fecha(org) OR f.estado='Cancelada' THEN RAISE EXCEPTION 'LC_CXP_CERRADA'; END IF;
   INSERT INTO public.invoice_expediente(factura_id,pais,identificacion,beneficiario,transporte,fin_servicio,comprobante,remesa,notas,autor)
   VALUES(f.id,nullif(trim(p_datos->>'pais'),''),nullif(trim(p_datos->>'identificacion'),''),
     nullif(trim(p_datos->>'beneficiario'),''),nullif(trim(p_datos->>'transporte'),''),
     (p_datos->>'fin_servicio')::date,nullif(trim(p_datos->>'comprobante'),''),
     coalesce(p_datos->>'remesa',''),coalesce(p_datos->>'notas',''),actor);
 END IF;
 RETURN (SELECT to_jsonb(i)-'autor' FROM public.invoice_expediente i WHERE i.factura_id=f.id ORDER BY id DESC LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION public.invoice_documentar(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_documentar(uuid,jsonb) TO authenticated;
--> statement-breakpoint
-- Solo adjuntar metadatos al generar la siguiente versión normal del evento.
-- No disparar contabilizaciones por una revisión bancaria ni enviar localizadores de archivos.
ALTER FUNCTION public.lp_source(uuid,text,text,date) RENAME TO lp_source_before_evidence;
REVOKE ALL ON FUNCTION public.lp_source_before_evidence(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.lp_source(p_org uuid,p_kind text,p_source text,p_cutoff date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE data jsonb:=public.lp_source_before_evidence(p_org,p_kind,p_source,p_cutoff);
  info jsonb; origin_id uuid;
BEGIN
 IF NOT EXISTS(SELECT FROM public.lp_connections WHERE org=p_org AND conciliacion_2027) THEN RETURN data; END IF;
 IF data->>'state' IS DISTINCT FROM 'active' OR p_source !~* '^(lot:)?[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN RETURN data; END IF;
 origin_id:=replace(p_source,'lot:','')::uuid;
 IF p_kind='purchase' AND data->>'foreign'='true' THEN
   SELECT jsonb_build_object('serviceEnd',i.fin_servicio,'version',i.id::text,
     'capturedOn',(f.created_at AT TIME ZONE 'America/Mexico_City')::date,
     'documentState',CASE WHEN nullif(f.archivo_pdf_url,'') IS NULL THEN 'pending' ELSE 'supported' END)
   INTO info FROM public.invoice_expediente i JOIN public.proveedor_facturas f ON f.id=i.factura_id
    WHERE i.factura_id=origin_id AND f.organization_id=p_org ORDER BY i.id DESC LIMIT 1;
   IF info IS NOT NULL THEN RETURN data||jsonb_build_object('invoiceReview',info); END IF;
 ELSIF p_kind IN ('receipt','payment') THEN
   SELECT jsonb_agg(jsonb_build_object('line',e.id,'allocation',a.id,'amount',a.importe,
     'date',e.fecha,'currency',e.moneda) ORDER BY a.id) INTO info
   FROM public.bbva_movimientos b JOIN public.banco_aplicaciones a ON a.movimiento_id=b.id
   JOIN public.banco_evidencias e ON e.id=a.evidencia_id AND e.cuenta_id=b.cuenta_bancaria_id AND e.organization_id=p_org
   WHERE b.organization_id=p_org AND b.deleted_at IS NULL AND a.reverso IS NULL
     AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id)
     AND origin_id=CASE WHEN p_kind='receipt' THEN CASE WHEN p_source LIKE 'lot:%' THEN b.pago_factura_lote_id ELSE b.pago_factura_id END
                        ELSE CASE WHEN p_source LIKE 'lot:%' THEN b.pago_proveedor_lote_id ELSE b.pago_proveedor_id END END;
   IF info IS NOT NULL THEN RETURN data||jsonb_build_object('bankEvidence',info); END IF;
 END IF;
 RETURN data;
END $fn$;
REVOKE ALL ON FUNCTION public.lp_source(uuid,text,text,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lp_source(uuid,text,text,date) TO service_role;
