-- Corte operativo por servicio contratado. No cambia estados, facturas, devengo,
-- fechas del puente, cierres o pólizas. Una corrección conserva todas las versiones.
CREATE TABLE public.embarque_terminaciones (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 embarque_id uuid NOT NULL REFERENCES public.embarques(id),
 revision int NOT NULL CHECK (revision>0),
 fecha date NOT NULL,
 documento_id uuid NOT NULL REFERENCES public.documentos_embarque(id),
 documento text NOT NULL, huella text NOT NULL, alcance text NOT NULL, motivo text NOT NULL,
 autor uuid NOT NULL, registrado timestamptz NOT NULL DEFAULT clock_timestamp(),
 solicitud uuid NOT NULL, UNIQUE(organization_id,solicitud), UNIQUE(embarque_id,revision)
);
CREATE INDEX embarque_terminaciones_mes ON public.embarque_terminaciones(organization_id,fecha,embarque_id);
ALTER TABLE public.embarque_terminaciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.embarque_terminaciones FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Validar el slot recibido y la versión real del objeto privado. Las dos rutas
-- admitidas corresponden al alta inicial por expediente y a la carga por id.
CREATE FUNCTION public._embarque_soporte(p_org uuid,p_embarque uuid,p_documento uuid)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(d.id,d.archivo,o.id,to_jsonb(o)->>'version',
   o.metadata->>'eTag',o.metadata->>'size',extract(epoch FROM o.updated_at))::text,'UTF8')),'hex')
 FROM public.embarques e JOIN public.documentos_embarque d ON d.embarque_id=e.id AND d.organization_id=e.organization_id
 JOIN storage.objects o ON o.name=d.archivo AND o.bucket_id='documentos'
 WHERE e.organization_id=p_org AND e.id=p_embarque AND e.deleted_at IS NULL
 AND d.id=p_documento AND d.deleted_at IS NULL AND d.estado IN ('Recibido','Validado')
 AND o.metadata->>'size' ~ '^[1-9][0-9]*$'
 AND ((split_part(d.archivo,'/',1)='embarques' AND split_part(d.archivo,'/',2)=e.id::text
   AND split_part(d.archivo,'/',3)=d.id::text AND split_part(d.archivo,'/',4)<>'' AND array_length(string_to_array(d.archivo,'/'),1)=4)
 OR (split_part(d.archivo,'/',1)=p_org::text AND split_part(d.archivo,'/',2)='embarques'
   AND split_part(d.archivo,'/',3)=e.expediente AND split_part(d.archivo,'/',5)<>'' AND array_length(string_to_array(d.archivo,'/'),1)=5))
$$;
REVOKE ALL ON FUNCTION public._embarque_soporte(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.embarque_terminacion(p_org uuid,p_embarque uuid,p_datos jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=auth.uid(); estado_actual text; anterior public.embarque_terminaciones; soporte text; nombre_doc text;
 fecha_fin date; doc uuid; req uuid; servicio text; razon text; numero int;
BEGIN
 IF actor IS NULL OR public.org_scope() IS DISTINCT FROM p_org OR NOT public.conciliacion_habilitada(p_org)
   OR NOT public.has_any_role_efectivo(actor,ARRAY['operador','admin','super_admin']::public.app_role[])
   OR NOT EXISTS(SELECT FROM public.organization_members m WHERE m.user_id=actor AND m.organization_id=p_org
     AND m.role::text IN ('admin','admin_org','operador','coordinador_logistico','gerente_operaciones'))
 THEN RAISE EXCEPTION 'LC_SERVICIO_PERMISO' USING ERRCODE='42501'; END IF;
 SELECT e.estado::text INTO estado_actual FROM public.embarques e
  WHERE e.organization_id=p_org AND e.id=p_embarque AND e.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR estado_actual IN ('Cotización','Borrador','Cancelado') THEN RAISE EXCEPTION 'LC_SERVICIO_ESTADO'; END IF;
 SELECT * INTO anterior FROM public.embarque_terminaciones WHERE embarque_id=p_embarque AND organization_id=p_org ORDER BY revision DESC LIMIT 1;
 IF p_datos IS NOT NULL THEN
   fecha_fin:=(p_datos->>'fecha')::date; doc:=(p_datos->>'documento')::uuid; req:=(p_datos->>'solicitud')::uuid;
   servicio:=trim(p_datos->>'alcance'); razon:=trim(p_datos->>'motivo'); numero:=coalesce(anterior.revision,0);
   IF fecha_fin IS NULL OR NOT isfinite(fecha_fin) OR fecha_fin>public.fecha_negocio_mx() OR req IS NULL OR doc IS NULL
      OR coalesce(length(servicio),0) NOT BETWEEN 1 AND 400 OR coalesce(length(razon),0) NOT BETWEEN 1 AND 400
   THEN RAISE EXCEPTION 'LC_SERVICIO_DATOS'; END IF;
   SELECT d.nombre INTO nombre_doc FROM public.documentos_embarque d
    WHERE d.organization_id=p_org AND d.embarque_id=p_embarque AND d.id=doc AND d.deleted_at IS NULL FOR SHARE;
   soporte:=public._embarque_soporte(p_org,p_embarque,doc);
   IF nombre_doc IS NULL OR soporte IS NULL THEN RAISE EXCEPTION 'LC_SERVICIO_SOPORTE'; END IF;
   IF anterior.solicitud=req THEN
     IF ROW(anterior.autor,anterior.fecha,anterior.documento_id,anterior.huella,anterior.alcance,anterior.motivo)
       IS DISTINCT FROM ROW(actor,fecha_fin,doc,soporte,servicio,razon) THEN RAISE EXCEPTION 'LC_SERVICIO_CAMBIO'; END IF;
   ELSE
     IF (p_datos->>'revision')::int IS DISTINCT FROM numero THEN RAISE EXCEPTION 'LC_SERVICIO_CAMBIO'; END IF;
     INSERT INTO public.embarque_terminaciones(organization_id,embarque_id,revision,fecha,documento_id,documento,huella,alcance,motivo,autor,solicitud)
       VALUES(p_org,p_embarque,numero+1,fecha_fin,doc,nombre_doc,soporte,servicio,razon,actor,req) RETURNING * INTO anterior;
   END IF;
 END IF;
 RETURN jsonb_build_object('vigente',anterior.huella IS NOT NULL AND anterior.huella IS NOT DISTINCT FROM
     public._embarque_soporte(p_org,p_embarque,anterior.documento_id),
   'historial',coalesce((SELECT jsonb_agg(to_jsonb(t)-ARRAY['organization_id','huella','solicitud'] ORDER BY t.revision DESC)
     FROM public.embarque_terminaciones t WHERE t.organization_id=p_org AND t.embarque_id=p_embarque),'[]'));
END $$;
REVOKE ALL ON FUNCTION public.embarque_terminacion(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.embarque_terminacion(uuid,uuid,jsonb) TO authenticated;
--> statement-breakpoint
-- Un P&L por embarque, sin multiplicarlo al unir recibos, REP o facturas.
-- El informe refleja información disponible al consultar, no un cierre histórico.
CREATE FUNCTION public.embarque_margen_servicio(p_org uuid,p_mes date,p_pagina int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); resultado jsonb; pendientes jsonb;
BEGIN
 IF actor IS NULL OR public.org_scope() IS DISTINCT FROM p_org OR NOT public.conciliacion_habilitada(p_org)
   OR NOT public.puede_ver_costos_cotizacion(actor)
   OR NOT EXISTS(SELECT FROM public.organization_members m WHERE m.user_id=actor AND m.organization_id=p_org
     AND m.role::text IN ('admin','admin_org','contador','tesorero','gerente_operaciones','gerente_visor','gerente_comercial'))
 THEN RAISE EXCEPTION 'LC_SERVICIO_PERMISO' USING ERRCODE='42501'; END IF;
 IF p_mes IS NULL OR NOT isfinite(p_mes) OR extract(day FROM p_mes)<>1 OR p_pagina IS NULL OR p_pagina NOT BETWEEN 0 AND 9999
 THEN RAISE EXCEPTION 'LC_SERVICIO_MES'; END IF;
 WITH sin_fecha AS MATERIALIZED (
   SELECT e.id,e.expediente FROM public.embarques e
   WHERE e.organization_id=p_org AND e.deleted_at IS NULL AND e.estado NOT IN ('Cotización','Borrador','Cancelado')
     AND NOT EXISTS (SELECT FROM public.embarque_terminaciones a WHERE a.embarque_id=e.id AND a.organization_id=p_org)
 )
 SELECT jsonb_build_object('cantidad',(SELECT count(*) FROM sin_fecha),'filas',coalesce((SELECT jsonb_agg(to_jsonb(s))
   FROM (SELECT * FROM sin_fecha ORDER BY expediente,id LIMIT 25 OFFSET p_pagina*25) s),'[]')) INTO pendientes;
 WITH servicios AS MATERIALIZED (
   SELECT e.id,e.expediente,t.fecha,t.documento,t.alcance,t.revision,
     public._embarque_soporte(p_org,e.id,t.documento_id) IS NOT DISTINCT FROM t.huella AS vigente
   FROM public.embarque_terminaciones t JOIN public.embarques e ON e.id=t.embarque_id AND e.organization_id=t.organization_id
   WHERE t.organization_id=p_org AND t.fecha>=p_mes AND t.fecha<p_mes+interval '1 month'
     AND e.deleted_at IS NULL AND e.estado NOT IN ('Cotización','Borrador','Cancelado')
     AND NOT EXISTS(SELECT FROM public.embarque_terminaciones n WHERE n.embarque_id=e.id AND n.revision>t.revision)
 ), calculo AS MATERIALIZED (
   SELECT s.*,CASE WHEN s.vigente THEN public.pnl_financiero_embarque(s.id) END AS pnl FROM servicios s
 ), validado AS (
   SELECT c.*,CASE WHEN NOT c.vigente THEN 'soporte'
    WHEN coalesce((pnl#>>'{ingresos_documentacion,facturas}')::int,0)=0 THEN 'sin_factura'
    WHEN pnl->>'estado_ingresos' IS DISTINCT FROM 'completo' OR pnl->>'estado_costos' IS DISTINCT FROM 'completo'
      OR pnl->>'utilidad_mxn' IS NULL THEN 'incompleto'
    ELSE 'completo' END AS estado
   FROM calculo c
 ), filas AS (
   SELECT v.id,v.expediente,v.fecha,v.documento,v.alcance,v.revision,v.estado,
     CASE WHEN v.estado='completo' THEN (v.pnl->>'utilidad_mxn')::numeric END AS utilidad,
     CASE WHEN v.estado='completo' THEN (v.pnl#>>'{venta,real_mxn}')::numeric END AS venta,
     CASE WHEN v.estado='completo' THEN (v.pnl#>>'{costo,real_mxn}')::numeric END AS costo,
     coalesce(h.emisiones,'{}') AS facturacion,coalesce(h.cobros,'{}') AS cobros,coalesce(h.banco,'{}') AS banco,coalesce(h.rep,'{}') AS rep
   FROM validado v LEFT JOIN LATERAL (
    SELECT array_agg(DISTINCT f.fecha_emision ORDER BY f.fecha_emision) FILTER(WHERE f.fecha_emision IS NOT NULL) AS emisiones,
      array_agg(DISTINCT p.fecha_pago ORDER BY p.fecha_pago) FILTER(WHERE p.fecha_pago IS NOT NULL) AS cobros,
      array_agg(DISTINCT b.fecha ORDER BY b.fecha) FILTER(WHERE b.fecha IS NOT NULL) AS banco,
      array_agg(DISTINCT (p.timbrado_rep_en AT TIME ZONE 'America/Mexico_City')::date
        ORDER BY (p.timbrado_rep_en AT TIME ZONE 'America/Mexico_City')::date)
        FILTER(WHERE p.timbrado_rep_en IS NOT NULL AND p.rep_cancelado_en IS NULL) AS rep
    FROM public.facturas f LEFT JOIN public.pagos_factura p ON p.factura_id=f.id AND p.organization_id=p_org
      AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
    LEFT JOIN public.bbva_movimientos m ON m.pago_factura_id=p.id AND m.organization_id=p_org AND m.deleted_at IS NULL
    LEFT JOIN public.banco_aplicaciones a ON a.movimiento_id=m.id AND a.reverso IS NULL
      AND NOT EXISTS(SELECT FROM public.banco_aplicaciones r WHERE r.reverso=a.id)
    LEFT JOIN public.banco_evidencias b ON b.id=a.evidencia_id AND b.organization_id=p_org AND b.cuenta_id=m.cuenta_bancaria_id
    WHERE f.organization_id=p_org AND f.deleted_at IS NULL AND f.estado NOT IN ('Borrador','Por timbrar','Cancelada','Sustituida')
      AND (f.embarque_id=v.id OR EXISTS(SELECT FROM public.conceptos_factura cf WHERE cf.factura_id=f.id
        AND cf.embarque_id=v.id AND cf.organization_id=p_org AND cf.deleted_at IS NULL))
   ) h ON true
 )
 SELECT jsonb_build_object('pendientes',pendientes,'filas',coalesce(jsonb_agg(to_jsonb(filas) ORDER BY fecha,expediente,id),'[]'),
   'utilidad',CASE WHEN count(*)=count(utilidad) THEN sum(utilidad) END,
   'margen',CASE WHEN count(*)=count(utilidad) AND sum(venta)>0 THEN round(100*sum(utilidad)/sum(venta),2) END)
 INTO resultado FROM filas;
 RETURN resultado;
END $$;
REVOKE ALL ON FUNCTION public.embarque_margen_servicio(uuid,date,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.embarque_margen_servicio(uuid,date,int) TO authenticated;
