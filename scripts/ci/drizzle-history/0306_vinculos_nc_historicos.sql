-- La nota fiscal queda intacta. El acuse interno es único por NC, para ambos canales.
CREATE TABLE mcp_privado.atribuciones_nc (
  nota uuid PRIMARY KEY REFERENCES public.factura_notas_credito(id),
  org uuid NOT NULL REFERENCES public.organizations(id),
  factura uuid NOT NULL REFERENCES public.facturas(id),
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  actor uuid NOT NULL,
  acceso uuid,
  motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 20 AND 400),
  registrada timestamptz NOT NULL DEFAULT clock_timestamp(),
  revision text NOT NULL,
  fuente jsonb NOT NULL,
  conceptos jsonb NOT NULL
);
ALTER TABLE mcp_privado.atribuciones_nc ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mcp_privado.atribuciones_nc FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

-- Una modificación del origen no puede transportar el vínculo a renglones distintos.
CREATE FUNCTION mcp_privado.fuente_nc(n public.factura_notas_credito)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_array(n.uuid_fiscal,n.moneda,n.monto,n.conceptos,f.uuid_fiscal,f.moneda,
   (SELECT jsonb_agg(jsonb_build_array(c.id,c.embarque_id,c.descripcion,c.clave_sat,c.clave_unidad,
         c.moneda,c.cantidad,c.precio_unitario,c.tipo_iva,c.tasa_iva_aplicada,c.tasa_ret_isr,c.tasa_ret_iva)
         ORDER BY c.id)
    FROM public.conceptos_factura c
    WHERE c.factura_id=f.id AND c.organization_id=f.organization_id AND c.deleted_at IS NULL))
 FROM public.facturas f WHERE f.id=n.factura_id AND f.organization_id=n.organization_id
$$;

CREATE FUNCTION mcp_privado.conceptos_nc(n public.factura_notas_credito)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE a mcp_privado.atribuciones_nc;
BEGIN
 SELECT * INTO a FROM mcp_privado.atribuciones_nc x
 WHERE x.nota=n.id AND x.org=n.organization_id AND x.factura=n.factura_id;
 IF FOUND AND a.fuente=mcp_privado.fuente_nc(n) THEN RETURN a.conceptos; END IF;
 RETURN n.conceptos;
END $$;

-- Los textos del CFDI pueden incluir el encabezado del expediente. Sólo se admite
-- el encabezado construido con los datos de ese embarque, nunca un sufijo suelto.
CREATE FUNCTION mcp_privado.texto_nc(t text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
 SELECT lower(regexp_replace(btrim(t),'[[:space:]]+',' ','g'))
$$;

CREATE FUNCTION mcp_privado.identificar_nc(f public.facturas,n public.factura_notas_credito)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
 items jsonb:=mcp_privado.conceptos_nc(n); linea jsonb; detalle jsonb:='[]'; efectivos jsonb:='[]';
 bloqueos text[]:='{}'; pos integer:=0; bruto numeric:=0; base numeric; iva numeric; isr numeric; ret numeric;
 dato text; anterior text; clave text; candidatas uuid[]; cf public.conceptos_factura; e public.embarques;
 cnt integer:=0; cfid uuid; err text; aplicada numeric; otras numeric;
BEGIN
 IF f.estado NOT IN ('Emitida','Pagada','Parcialmente pagada','Vencida')
    OR n.estado NOT IN ('Timbrada','Aplicada') OR f.cancelado_en IS NOT NULL OR n.cancelado_en IS NOT NULL
    OR lower(coalesce(f.uuid_estatus_sat,'')) LIKE 'cancelad%'
    OR coalesce(f.cancellation_status,'none') NOT IN ('none','expired','rejected')
    OR coalesce(n.cancellation_status,'none') NOT IN ('none','expired','rejected')
    OR NOT pg_input_is_valid(coalesce(f.uuid_fiscal,''),'uuid')
    OR NOT pg_input_is_valid(coalesce(n.uuid_fiscal,''),'uuid')
    OR lower(f.uuid_fiscal)=lower(n.uuid_fiscal)
 THEN bloqueos:=array_append(bloqueos,'documento_invalido'); END IF;
 IF least(n.fecha_emision,f.fecha_emision)<=public.cierre_periodo_fecha(n.organization_id)
 THEN bloqueos:=array_append(bloqueos,'periodo_cerrado'); END IF;
 IF n.moneda IS DISTINCT FROM f.moneda THEN bloqueos:=array_append(bloqueos,'moneda_distinta'); END IF;
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR items='[]'::jsonb THEN
   bloqueos:=array_append(bloqueos,'sin_conceptos'); items:='[]';
 END IF;
 FOR linea IN SELECT value FROM jsonb_array_elements(items) LOOP
   pos:=pos+1; cf:=NULL; e:=NULL; cfid:=NULL; err:=NULL;
   anterior:=lower(nullif(btrim(linea->>'concepto_factura_id'),''));
   clave:=nullif(btrim(linea->>'clave_sat'),'');
   -- Evitar que un dato ilegible o una corrección parcial se convierta en un descuento.
   FOREACH dato IN ARRAY ARRAY['cantidad','precio_unitario','tasa_iva','tasa_ret_isr','tasa_ret_iva'] LOOP
     IF (dato IN ('cantidad','precio_unitario') OR linea->>dato IS NOT NULL)
        AND coalesce(linea->>dato,'') !~ '^[0-9]{1,16}([.][0-9]{1,10})?$' THEN err:='importe_invalido'; END IF;
   END LOOP;
   IF err IS NOT NULL THEN bloqueos:=array_append(bloqueos,err); CONTINUE; END IF;
   base:=round((linea->>'cantidad')::numeric*(linea->>'precio_unitario')::numeric,2);
   SELECT array_agg(c.id ORDER BY c.id) INTO candidatas
   FROM public.conceptos_factura c
   LEFT JOIN public.embarques b ON b.id=c.embarque_id AND b.organization_id=f.organization_id
   WHERE c.factura_id=f.id AND c.organization_id=f.organization_id AND c.deleted_at IS NULL
     AND c.moneda=f.moneda AND c.clave_sat=clave AND clave ~ '^[0-9]{8}$'
     AND (nullif(linea->>'clave_unidad','') IS NULL OR c.clave_unidad=linea->>'clave_unidad')
     AND (nullif(linea->>'tipo_iva','') IS NULL OR c.tipo_iva=linea->>'tipo_iva')
     AND (anterior IS NULL OR c.id::text=anterior)
     AND nullif(btrim(c.descripcion),'') IS NOT NULL
     AND mcp_privado.texto_nc(linea->>'descripcion') IN (
       mcp_privado.texto_nc(c.descripcion),
       mcp_privado.texto_nc('['||concat_ws(' · ','Exp. '||nullif(btrim(b.expediente),''),
         'BL/M: '||nullif(btrim(b.bl_master),''),'BL/H: '||nullif(btrim(b.bl_house),''))||'] '||c.descripcion)
     );
   IF coalesce(cardinality(candidatas),0)<>1 THEN
     err:=CASE WHEN anterior IS NOT NULL THEN 'vinculo_invalido'
               WHEN cardinality(candidatas)>1 THEN 'ambiguo' ELSE 'sin_coincidencia' END;
   ELSE
     cfid:=candidatas[1];
     SELECT * INTO STRICT cf FROM public.conceptos_factura WHERE id=cfid;
     SELECT * INTO e FROM public.embarques WHERE id=cf.embarque_id AND organization_id=f.organization_id AND deleted_at IS NULL;
     IF NOT FOUND OR e.estado='Cancelado' OR nullif(btrim(e.expediente),'') IS NULL THEN err:='embarque_inactivo'; END IF;
     iva:=CASE cf.tipo_iva WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
       WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 WHEN 'tasa_0' THEN 0 END;
     isr:=coalesce((linea->>'tasa_ret_isr')::numeric,0); ret:=coalesce((linea->>'tasa_ret_iva')::numeric,0);
     IF iva IS NULL OR coalesce((linea->>'tasa_iva')::numeric,iva)<>iva
        OR coalesce(cf.tasa_iva_aplicada,iva)<>iva OR isr<>cf.tasa_ret_isr OR ret<>cf.tasa_ret_iva
        OR base<=0 OR cf.cantidad<=0 OR cf.precio_unitario<=0
     THEN err:='importe_invalido'; END IF;
     bruto:=bruto+base+round(base*iva,2)-round(base*isr,2)-round(base*ret,2);
     IF anterior IS NOT NULL THEN cnt:=cnt+1; END IF;
   END IF;
   IF err IS NOT NULL THEN bloqueos:=array_append(bloqueos,err); END IF;
   detalle:=detalle||jsonb_build_array(jsonb_build_object(
     'renglon',pos,'descripcion',coalesce(linea->>'descripcion',''),'clave',clave,'base',base::text,
     'concepto',cf.id,'descripcionFactura',cf.descripcion,'expediente',e.expediente,
     'baseFactura',round(cf.cantidad*cf.precio_unitario,2)::text,'vinculado',anterior IS NOT NULL AND cfid IS NOT NULL));
   efectivos:=efectivos||jsonb_build_array(linea||jsonb_build_object('concepto_factura_id',cfid));
 END LOOP;
 IF cardinality(bloqueos)=0 THEN
   IF bruto IS DISTINCT FROM n.monto OR n.monto<=0 OR n.monto>f.total THEN
     bloqueos:=array_append(bloqueos,'importe_invalido');
   END IF;
   -- La misma capacidad se usa en la validación de otra NC, aunque sea un borrador.
   FOR cfid,aplicada IN
     SELECT (v->>'concepto')::uuid,sum((v->>'base')::numeric)
       FROM jsonb_array_elements(detalle) v GROUP BY 1
   LOOP
     SELECT coalesce(sum(round((l->>'cantidad')::numeric*(l->>'precio_unitario')::numeric,2)
         * public._nc_factor_moneda_factura(o.moneda::text,o.tipo_cambio,f.moneda::text,f.tipo_cambio)),0)
       INTO otras FROM public.factura_notas_credito o
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.conceptos)='array'
         THEN mcp_privado.conceptos_nc(o) ELSE '[]'::jsonb END) l
       WHERE o.factura_id=f.id AND o.organization_id=f.organization_id AND o.id<>n.id
         AND o.deleted_at IS NULL AND o.estado<>'Cancelada'
         AND lower(btrim(l->>'concepto_factura_id'))=cfid::text;
     IF aplicada+otras>(SELECT round(c.cantidad*c.precio_unitario,2) FROM public.conceptos_factura c WHERE c.id=cfid)
     THEN bloqueos:=array_append(bloqueos,'excede_concepto'); END IF;
   END LOOP;
 END IF;
 RETURN jsonb_build_object('renglones',detalle,'efectivos',efectivos,
   'bloqueos',ARRAY(SELECT DISTINCT x FROM unnest(bloqueos) x ORDER BY 1),
   'estado',CASE WHEN cardinality(bloqueos)>0 THEN 'bloqueada' WHEN cnt=pos THEN 'vinculada' ELSE 'disponible' END);
END $$;
--> statement-breakpoint

-- Un solo motor. El actor y el alcance proceden de la sesión o de la conexión,
-- no de los documentos ni del cliente. La primera confirmación gana por nota.
CREATE FUNCTION mcp_privado.vinculos_nc(
 p_org uuid,p_actor uuid,p_acceso uuid,p_facultad uuid,p_factura uuid,p_nota uuid,
 p_confirmar boolean,p_revision text,p_motivo text
) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 f public.facturas; n public.factura_notas_credito; a mcp_privado.atribuciones_nc;
 vista jsonb; fuente jsonb; revision text; resultado jsonb; minuto bigint; emitida bigint;
BEGIN
 IF p_org IS NULL OR p_actor IS NULL OR public.es_escritor_financiero(p_actor) IS NOT TRUE
   OR public.has_any_role_in_org_exact(p_actor,ARRAY['admin','admin_org','contador']::public.app_role[],p_org) IS NOT TRUE
   OR NOT EXISTS(SELECT FROM public.organizations o WHERE o.id=p_org AND o.activo)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_confirmar AND (coalesce(p_revision,'') !~ '^[0-9a-f]{64}$' OR length(btrim(coalesce(p_motivo,''))) NOT BETWEEN 20 AND 400)
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;

 IF p_confirmar THEN
   -- El trigger de nuevas NC serializa con este mismo padre. Se vuelve a
   -- construir la propuesta con la factura, nota y renglones bloqueados.
   PERFORM 1 FROM public.facturas WHERE id=p_factura AND organization_id=p_org FOR UPDATE;
   PERFORM 1 FROM public.factura_notas_credito WHERE factura_id=p_factura AND organization_id=p_org
     ORDER BY id FOR UPDATE;
   PERFORM 1 FROM public.conceptos_factura WHERE factura_id=p_factura AND organization_id=p_org
     ORDER BY id FOR SHARE;
   PERFORM 1 FROM public.embarques e WHERE e.organization_id=p_org AND e.id IN
     (SELECT c.embarque_id FROM public.conceptos_factura c WHERE c.factura_id=p_factura AND c.organization_id=p_org)
     ORDER BY e.id FOR SHARE;
 END IF;
 SELECT * INTO f FROM public.facturas WHERE id=p_factura AND organization_id=p_org AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 BEGIN
   SELECT x.* INTO STRICT n FROM public.factura_notas_credito x WHERE x.factura_id=f.id
     AND x.organization_id=p_org AND x.deleted_at IS NULL AND (x.id=p_nota OR lower(x.uuid_fiscal)=p_nota::text);
 EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END;
 SELECT * INTO a FROM mcp_privado.atribuciones_nc WHERE nota=n.id;
 fuente:=mcp_privado.fuente_nc(n);
 vista:=mcp_privado.identificar_nc(f,n);
 IF a.id IS NOT NULL AND (a.fuente IS DISTINCT FROM fuente OR a.factura<>f.id OR a.org<>p_org) THEN
   vista:=vista||'{"estado":"bloqueada","bloqueos":["vinculo_invalido"]}'::jsonb;
 END IF;
 -- Revisión ligada a la conexión, las versiones, los renglones y una ventana de 15 minutos.
 minuto:=floor(extract(epoch FROM clock_timestamp())/60)::bigint;
 emitida:=CASE WHEN p_confirmar THEN ('x'||left(p_revision,8))::bit(32)::bigint ELSE minuto END;
 revision:=lpad(to_hex(emitida),8,'0')||left(encode(sha256(convert_to(jsonb_build_array(
   p_org,p_actor,p_acceso,p_facultad,emitida,f.id,f.updated_at,f.estado,f.total,n.id,n.updated_at,n.estado,fuente,vista
 )::text,'UTF8')),'hex'),56);
 IF p_confirmar AND vista->>'estado'<>'vinculada' THEN
   IF vista->>'estado'<>'disponible' THEN RAISE EXCEPTION 'MCP_BLOQUEO'; END IF;
   IF p_revision IS DISTINCT FROM revision OR minuto-emitida NOT BETWEEN 0 AND 14
   THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
   INSERT INTO mcp_privado.atribuciones_nc(nota,org,factura,actor,acceso,motivo,revision,fuente,conceptos)
     VALUES(n.id,p_org,f.id,p_actor,p_acceso,btrim(p_motivo),revision,fuente,vista->'efectivos') RETURNING * INTO a;
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
     VALUES(p_org,p_actor,'vincular_conceptos_nc','facturacion',n.id,n.folio,
       jsonb_build_object('factura',f.id,'acuse',a.id,'motivo',a.motivo,'renglones',vista->'renglones',
         'canal',CASE WHEN p_acceso IS NULL THEN 'web' ELSE 'mcp' END,'acceso',p_acceso));
   vista:=mcp_privado.identificar_nc(f,n);
   IF vista->>'estado' IS DISTINCT FROM 'vinculada' THEN RAISE EXCEPTION 'MCP_BLOQUEO'; END IF;
 END IF;
 resultado:=(vista-'efectivos')||jsonb_build_object('factura',f.id,'folio',f.numero,
   'nota',n.id,'folioNota',n.folio,'moneda',n.moneda,'uuidNota',CASE WHEN pg_input_is_valid(n.uuid_fiscal,'uuid')
   THEN lower(n.uuid_fiscal) END,'revision',revision,'acuse',a.id);
 RETURN resultado;
END $$;

REVOKE ALL ON FUNCTION mcp_privado.fuente_nc(public.factura_notas_credito),
 mcp_privado.conceptos_nc(public.factura_notas_credito),mcp_privado.texto_nc(text),
 mcp_privado.identificar_nc(public.facturas,public.factura_notas_credito),
 mcp_privado.vinculos_nc(uuid,uuid,uuid,uuid,uuid,uuid,boolean,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

CREATE FUNCTION public.revisar_vinculos_nc(p_factura uuid,p_nota uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.vinculos_nc(public.org_scope(),auth.uid(),NULL,NULL,p_factura,p_nota,false,NULL,NULL);
END $$;
CREATE FUNCTION public.confirmar_vinculos_nc(p_factura uuid,p_nota uuid,p_revision text,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN mcp_privado.vinculos_nc(public.org_scope(),auth.uid(),NULL,NULL,p_factura,p_nota,true,p_revision,p_motivo);
END $$;
REVOKE ALL ON FUNCTION public.revisar_vinculos_nc(uuid,uuid),public.confirmar_vinculos_nc(uuid,uuid,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.revisar_vinculos_nc(uuid,uuid),public.confirmar_vinculos_nc(uuid,uuid,text,text)
 TO authenticated;
--> statement-breakpoint

-- Conservar propietario, firmas, ACL y validaciones de los cuerpos desplegados.
-- Un cambio de definición obliga a revisar esta migración en lugar de pisarlo.
DO $cambios$
DECLARE r record; cuerpo text; hash text; anterior text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.pnl_financiero_embarque(uuid)','c7d468d133f1c03c96f2d59c633252156bb3621a767c6b491b94c72903da208a'),
  ('public._venta_facturada_por_embarque(uuid)','f851b64835f9a131c8edafaad3e1c884414bcadae32aa7b7093b7b18901c7dbb'),
  ('public._nc_validar_linaje_conceptos()','55ef3eba467e0a4aea9c63616cde02c0f238438bbe5687ba98f522914c75b0c8'),
  ('public.lp_document_split_gross(uuid,text,uuid,numeric)','293bbf94e6e4b7c51c630a4e66e266dca93554c2dae176f91995221ddf1bf948'),
  ('mcp_privado.disponibles_embarque(public.mcp_accesos)','71bda7e9b347108b5ad4f906b9ace17d27f88982a0c9ece83bfbc8b8b7be9c8e'),
  ('public.mcp_operacion_embarque(text,uuid,text,jsonb)','dd2a161de6de7d4d0b7e58316af37a44e1506db0387e1e6df13503dd3aa9a6dc')
 ) AS defs(firma,huella)
 LOOP
   SELECT pg_get_functiondef(oid),encode(sha256(convert_to(prosrc,'UTF8')),'hex')
     INTO STRICT cuerpo,hash FROM pg_catalog.pg_proc WHERE oid=r.firma::regprocedure;
   IF hash<>r.huella THEN RAISE EXCEPTION 'NC_DEFINICION_INESPERADA %',r.firma; END IF;
   anterior:=cuerpo;
   CASE split_part(r.firma,'(',1)
     WHEN 'public.pnl_financiero_embarque' THEN
       cuerpo:=replace(cuerpo,'IN SELECT n.* FROM public.factura_notas_credito n',
         'IN SELECT n.*,mcp_privado.conceptos_nc(n) AS imputacion FROM public.factura_notas_credito n');
       cuerpo:=replace(cuerpo,'_nc_conceptos := _note.conceptos;', '_nc_conceptos := _note.imputacion;');
       cuerpo:=replace(cuerpo,'jsonb_array_elements(r_note.conceptos)','jsonb_array_elements(r_note.imputacion)');
     WHEN 'public._venta_facturada_por_embarque' THEN
       cuerpo:=replace(cuerpo,'nc.monto, nc.conceptos,','nc.monto, mcp_privado.conceptos_nc(nc) AS conceptos,');
     WHEN 'public._nc_validar_linaje_conceptos' THEN
       cuerpo:=replace(cuerpo,'THEN o.conceptos ELSE','THEN mcp_privado.conceptos_nc(o) ELSE');
       cuerpo:=replace(cuerpo,'jsonb_array_elements(NEW.conceptos)','jsonb_array_elements(mcp_privado.conceptos_nc(NEW))');
     WHEN 'public.lp_document_split_gross' THEN
       cuerpo:=replace(cuerpo,'THEN n.conceptos ELSE','THEN mcp_privado.conceptos_nc(n) ELSE');
     WHEN 'mcp_privado.disponibles_embarque' THEN
       cuerpo:=replace(cuerpo,$old$'reaprobar','vincular']$old$,$new$'reaprobar','vincular','atribuir_nc']$new$);
     WHEN 'public.mcp_operacion_embarque' THEN
       cuerpo:=replace(cuerpo,$old$IF p_accion='preparar' AND p_datos->>'accion'=ANY(habilitadas) THEN$old$,
        $new$IF p_accion IN ('revisar_nc','atribuir_nc') THEN
   IF NOT ('atribuir_nc'=ANY(habilitadas)) THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF NOT (p_datos ?& ARRAY['factura','nota']) OR (p_accion='revisar_nc' AND p_datos-ARRAY['factura','nota']<>'{}')
      OR NOT pg_input_is_valid(p_datos->>'factura','uuid') OR NOT pg_input_is_valid(p_datos->>'nota','uuid')
      OR (p_accion='atribuir_nc' AND (
        p_datos->>'autorizacion' IS DISTINCT FROM 'VINCULAR NOTA DE CREDITO'
        OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
        OR p_datos-ARRAY['factura','nota','revision','motivo','autorizacion']<>'{}'))
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   RETURN mcp_privado.vinculos_nc(a.org,a.persona,a.id,f.revision,(p_datos->>'factura')::uuid,
     (p_datos->>'nota')::uuid,p_accion='atribuir_nc',p_datos->>'revision',p_datos->>'motivo');
 END IF;
 IF p_accion='preparar' AND p_datos->>'accion'<>'atribuir_nc' AND p_datos->>'accion'=ANY(habilitadas) THEN$new$);
   END CASE;
   IF cuerpo=anterior THEN RAISE EXCEPTION 'NC_CAMBIO_NO_APLICADO %',r.firma; END IF;
   EXECUTE cuerpo;
 END LOOP;
END $cambios$;
