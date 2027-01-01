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
DECLARE r record; hash text;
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
   SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex')
     INTO STRICT hash FROM pg_catalog.pg_proc WHERE oid=r.firma::regprocedure;
   -- La versión en Lovable y el replay difieren sólo en comentarios e indentación.
   -- Aceptar exclusivamente las dos definiciones cotejadas del lector de utilidad.
   IF hash<>r.huella AND NOT (
     r.firma='public.pnl_financiero_embarque(uuid)'
     AND hash='e35c1a5692edc294acb95679029e3929c541cdf15ed05c90a2599c3e886821b9'
   ) THEN RAISE EXCEPTION 'NC_DEFINICION_INESPERADA %',r.firma; END IF;
 END LOOP;
END $cambios$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pnl_financiero_embarque(_embarque_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _tc_usd numeric; _tc_eur numeric; _org uuid;
  _base jsonb;
  -- Audit132: local reader state only; no helper/RPC or persisted valuation.
  _invoice record; _note record; _line_income record;
  _nc_conceptos jsonb; _nc_base numeric; _nc_base_factura numeric;
  _nc_moneda text; _nc_tc numeric; _factura_moneda text; _factura_tc numeric;
  _fnc_data jsonb := '[]'; _net_data jsonb := '[]';
  _detail_data jsonb := '{}'; _detail_rows jsonb := '[]';
  _factor numeric; _tagged numeric; _shipment numeric; _tc_doc numeric;
  -- Audit144: read-only attribution; never manufacture historical lineage.
  _nc_line record; _note_credit numeric; _line_credit numeric;
  _running_base numeric; _running_doc numeric; _previous_doc numeric;
  _note_total_doc numeric; _all_credit_doc numeric; _note_credit_mxn numeric; _invoice_credit_mxn numeric;
  _note_detail jsonb; _invoice_proportional boolean;
  _subtotal numeric; _credit numeric; _net numeric; _net_mxn numeric;
  _credit_mxn numeric; _line_mxn numeric; _detail_sum numeric;
  _income_total numeric := 0; _pending_total numeric := 0;
  _invoice_bad boolean; _invoice_valued boolean; _income_overflow boolean := false;
  _line_name text; _nc_count bigint; _tagged_shipments bigint;
  _invoice_count bigint := 0; _active_nc bigint := 0; _nc_no_base bigint := 0;
  _nc_no_value bigint := 0; _invoice_no_value bigint := 0;
  _proportional bigint := 0; _overflows bigint := 0;
  _income_incomplete boolean;
  -- Audit 148 exact documentary coverage; private state, no new callable API.
  _cov_policy record; _cov_invoice record; _cov_org uuid;
  _cov_a numeric; _cov_s numeric; _cov_n numeric; _cov_c numeric;
  _cov_p numeric; _cov_r numeric; _cov_tc numeric; _cov_fx numeric;
  _cov_usd numeric; _cov_eur numeric; _cov_base_mxn numeric;
  _cov_bad boolean; _cov_negative boolean; _cov_full boolean;
  _cov_state text;
  _cov_data jsonb := '[]';
BEGIN
  SELECT COALESCE(tipo_cambio_usd,0), COALESCE(tipo_cambio_eur,0), organization_id
    INTO _tc_usd, _tc_eur, _org
  FROM public.embarques WHERE id = _embarque_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embarque % no encontrado', _embarque_id;
  END IF;
  IF auth.uid() IS NOT NULL AND (
    NOT public.rls_tenant_scope_ok(_org)
    OR _org IS DISTINCT FROM public.org_scope()
    OR NOT public.puede_ver_costos_cotizacion(auth.uid())
  ) THEN
    RAISE EXCEPTION 'Sin acceso al embarque %', _embarque_id USING ERRCODE='42501';
  END IF;
  -- Keep invoice membership and gross attribution; NC lines use exact lineage. Every
  -- numeric operation introduced by the income path is guarded per document;
  -- an unknown NC never silently becomes a valid zero discount.
  FOR _invoice IN
    SELECT fa.* FROM public.facturas fa
    WHERE fa.deleted_at IS NULL
      AND fa.organization_id = _org
      AND fa.estado::text NOT IN ('Borrador','Cancelada','Sustituida')
      AND (fa.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.conceptos_factura cf
        WHERE cf.factura_id = fa.id AND cf.deleted_at IS NULL
          AND cf.embarque_id = _embarque_id))
    ORDER BY fa.id
  LOOP
    _invoice_bad := false; _invoice_proportional := false;
    _factor := NULL; _subtotal := NULL; _net := NULL; _net_mxn := NULL;
    _credit := 0; _all_credit_doc := 0; _invoice_credit_mxn := 0; _nc_count := 0; _tc_doc := NULL; _tagged_shipments := 0;
    _factura_moneda := _invoice.moneda::text;
    _factura_tc := _invoice.tipo_cambio;
    BEGIN
      SELECT coalesce(sum(coalesce(cf.total,0)) FILTER (WHERE cf.embarque_id IS NOT NULL),0),
             coalesce(sum(coalesce(cf.total,0)) FILTER (WHERE cf.embarque_id = _embarque_id),0),
             count(DISTINCT cf.embarque_id)
        INTO _tagged, _shipment, _tagged_shipments
      FROM public.conceptos_factura cf
      WHERE cf.factura_id = _invoice.id AND cf.deleted_at IS NULL;
      _factor := CASE WHEN _tagged > 0 THEN _shipment / _tagged
        WHEN _invoice.embarque_id = _embarque_id THEN 1::numeric ELSE 0::numeric END;
      IF _factor::text IN ('NaN','Infinity','-Infinity')
        OR _tagged::text IN ('NaN','Infinity','-Infinity')
        OR _shipment::text IN ('NaN','Infinity','-Infinity') THEN _factor := NULL; END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _overflows := _overflows + 1;
    END;
    IF _factor <= 0 THEN CONTINUE; END IF;
    _invoice_count := _invoice_count + 1;
    BEGIN
      SELECT t.tc INTO _tc_doc FROM public.tc_para_documento(
        _invoice.fecha_emision, _factura_moneda, _factura_tc,
        CASE WHEN _factura_moneda = 'EUR' THEN _tc_eur ELSE _tc_usd END) t;
      IF _factor IS NOT NULL AND _invoice.subtotal IS NOT NULL
        AND _invoice.subtotal::text NOT IN ('NaN','Infinity','-Infinity')
        AND _factura_moneda IN ('MXN','USD','EUR')
        AND (_factura_moneda = 'MXN' OR (_tc_doc > 1
          AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity'))) THEN
        _subtotal := round(_invoice.subtotal * _factor,2);
        -- Validate invoice -> MXN even when no NC exists or its net is zero.
        _net_mxn := public.a_mxn(_subtotal,_factura_moneda,_tc_doc,_tc_doc);
      END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _subtotal := NULL; _net_mxn := NULL; _overflows := _overflows + 1;
    END;
    _invoice_bad := _net_mxn IS NULL;
    FOR _note IN SELECT n.*,mcp_privado.conceptos_nc(n) AS imputacion FROM public.factura_notas_credito n
      WHERE n.factura_id = _invoice.id AND n.deleted_at IS NULL
        AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
    LOOP
      _active_nc := _active_nc + 1; _nc_count := _nc_count + 1;
      _nc_conceptos := _note.imputacion;
      _nc_moneda := _note.moneda::text; _nc_tc := _note.tipo_cambio;
<<credit132_parse_base>>
DECLARE
  _line jsonb;
  _q_text text;
  _p_text text;
  _q numeric;
  _p numeric;
  _sum numeric := 0;
  _decimal constant text := '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$';
BEGIN
  _nc_base := NULL;
  IF jsonb_typeof(_nc_conceptos) IS DISTINCT FROM 'array' THEN
    EXIT credit132_parse_base;
  END IF;
  IF jsonb_array_length(_nc_conceptos) = 0 THEN
    EXIT credit132_parse_base;
  END IF;
  FOR _line IN SELECT value FROM jsonb_array_elements(_nc_conceptos) LOOP
    IF jsonb_typeof(_line) IS DISTINCT FROM 'object'
      OR coalesce(jsonb_typeof(_line->'cantidad'),'null') NOT IN ('number','string')
      OR coalesce(jsonb_typeof(_line->'precio_unitario'),'null') NOT IN ('number','string') THEN
      EXIT credit132_parse_base;
    END IF;
    _q_text := btrim(_line->>'cantidad');
    _p_text := btrim(_line->>'precio_unitario');
    IF _q_text !~ _decimal OR _p_text !~ _decimal THEN
      EXIT credit132_parse_base;
    END IF;
    _q := _q_text::numeric;
    _p := _p_text::numeric;
    IF _q <= 0 OR _p < 0 THEN
      EXIT credit132_parse_base;
    END IF;
    -- Match subtotalLinea: round AFTER multiplication, separately per line.
    -- Cast, multiplication, rounding and total overflow all fail closed below.
    _sum := _sum + round(_q * _p, 2);
  END LOOP;
  _nc_base := _sum;
EXCEPTION
  WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    _nc_base := NULL;
END credit132_parse_base;
<<credit132_convert_base>>
BEGIN
  _nc_base_factura := NULL;
  IF _nc_base IS NULL OR _nc_base < 0
    OR _nc_base::text IN ('NaN','Infinity','-Infinity')
    OR coalesce(_nc_moneda,'') NOT IN ('MXN','USD','EUR')
    OR coalesce(_factura_moneda,'') NOT IN ('MXN','USD','EUR') THEN
    EXIT credit132_convert_base;
  END IF;
  IF _nc_moneda <> _factura_moneda THEN
    IF _nc_moneda <> 'MXN' AND (
      _nc_tc IS NULL OR _nc_tc <= 1
      OR _nc_tc::text IN ('NaN','Infinity','-Infinity')) THEN
      EXIT credit132_convert_base;
    END IF;
    IF _factura_moneda <> 'MXN' AND (
      _factura_tc IS NULL OR _factura_tc <= 1
      OR _factura_tc::text IN ('NaN','Infinity','-Infinity')) THEN
      EXIT credit132_convert_base;
    END IF;
  END IF;
  _nc_base_factura := public.nc_convertida_a_moneda_factura(
    _nc_base, _nc_moneda, _nc_tc, _factura_moneda, _factura_tc);
EXCEPTION
  WHEN numeric_value_out_of_range THEN
    _nc_base_factura := NULL;
END credit132_convert_base;
      _credit_mxn := NULL;
      _note_credit := 0; _note_credit_mxn := 0; _note_detail := '[]';
      _note_total_doc := _nc_base_factura;
      _running_base := 0; _previous_doc := 0;
      IF _nc_base IS NULL THEN _nc_no_base := _nc_no_base + 1; END IF;
      BEGIN
        -- The reviewed132 parser/conversion above validate the WHOLE note first.
        -- An invalid line never leaves a partially credited, apparently known NC.
        IF _nc_base_factura IS NOT NULL THEN
          FOR _nc_line IN
            SELECT cf.id AS source_id, cf.embarque_id,
                   lower(trim(coalesce(nullif(cf.descripcion,''),'(sin concepto)'))) AS concepto,
                   round((l->>'cantidad')::numeric * (l->>'precio_unitario')::numeric,2) AS base
            FROM jsonb_array_elements(_nc_conceptos) WITH ORDINALITY AS lines(l,position)
            LEFT JOIN public.conceptos_factura cf
              ON cf.id = CASE WHEN lower(btrim(l->>'concepto_factura_id'))
                   ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 THEN lower(btrim(l->>'concepto_factura_id'))::uuid END
              AND cf.factura_id = _invoice.id AND cf.organization_id = _org
              AND _invoice.organization_id = _org AND _note.organization_id = _org
              AND cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.embarques e
                WHERE e.id = cf.embarque_id AND e.organization_id = _org AND e.deleted_at IS NULL)
            ORDER BY lines.position
          LOOP
            -- Cumulative conversion preserves132's full converted note exactly.
            -- Never round/convert each tiny line independently then add it up.
            _running_base := _running_base + _nc_line.base;
            _running_doc := CASE WHEN _running_base = _nc_base THEN _nc_base_factura
              ELSE public.nc_convertida_a_moneda_factura(
                _running_base,_nc_moneda,_nc_tc,_factura_moneda,_factura_tc) END;
            _line_credit := CASE WHEN _nc_line.source_id IS NULL
              THEN _running_doc * _factor - _previous_doc * _factor
              ELSE _running_doc - _previous_doc END;
            _line_mxn := NULL;
            IF _factura_moneda = 'MXN' OR (_tc_doc > 1
              AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity')) THEN
              -- Allocate the rounded GLOBAL invoice debit before shipment filtering.
              -- All line debits telescope to132's full converted invoice net; tiny
              -- FX residues follow persisted JSON order instead of being duplicated.
              _line_mxn := (public.a_mxn(_invoice.subtotal-_all_credit_doc-_previous_doc,_factura_moneda,_tc_doc,_tc_doc)
                - public.a_mxn(_invoice.subtotal-_all_credit_doc-_running_doc,_factura_moneda,_tc_doc,_tc_doc))
                * CASE WHEN _nc_line.source_id IS NULL THEN _factor ELSE 1::numeric END;
            END IF;
            _previous_doc := _running_doc;
            IF _nc_line.source_id IS NULL THEN
              -- Missing, malformed, orphaned or inconsistent lineage stays provisional.
              -- This also warns for a legacy single-shipment invoice: its concept is unknown.
              _invoice_proportional := true;
            ELSIF _nc_line.embarque_id <> _embarque_id THEN
              CONTINUE; -- The selected credit must never reduce a different shipment.
            END IF;
            _note_credit := _note_credit + _line_credit;
            _note_credit_mxn := _note_credit_mxn + _line_mxn;
            _note_detail := _note_detail || jsonb_build_array(jsonb_build_object(
              'concepto',CASE WHEN _nc_line.source_id IS NULL THEN '(nota de crédito)' ELSE _nc_line.concepto END,
              'monto_mxn',_line_mxn));
          END LOOP;
          _nc_base_factura := _note_credit;
          IF _note_credit IS NOT NULL AND (_factura_moneda = 'MXN' OR (_tc_doc > 1
            AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity'))) THEN
            _credit_mxn := _note_credit_mxn;
          END IF;
          IF _credit_mxn IS NOT NULL AND _credit IS NOT NULL THEN
            DECLARE
              next_credit numeric; next_mxn numeric; next_all numeric;
            BEGIN
              -- Publish all accumulators together only after every sum succeeds.
              next_credit := _credit + _note_credit;
              next_mxn := _invoice_credit_mxn + _note_credit_mxn;
              next_all := _all_credit_doc + _note_total_doc;
              _credit := next_credit; _invoice_credit_mxn := next_mxn; _all_credit_doc := next_all;
            END;
          END IF;
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range THEN
        _nc_base_factura := NULL; _credit_mxn := NULL;
        _overflows := _overflows + 1;
      END;
      IF _nc_base IS NOT NULL AND _credit_mxn IS NULL THEN
        _nc_no_value := _nc_no_value + 1;
      END IF;
      IF _credit_mxn IS NULL THEN
        -- Discard partial details if any conversion/operation was indeterminate.
        _note_detail := jsonb_build_array(jsonb_build_object(
          'concepto','(nota de crédito)','monto_mxn',NULL));
      END IF;
      _fnc_data := _fnc_data || _note_detail;
    END LOOP;
    IF _invoice_proportional THEN _proportional := _proportional + 1; END IF;
    BEGIN
      IF NOT _invoice_bad THEN
        _net := _subtotal - _credit;
        _net_mxn := public.a_mxn(_subtotal,_factura_moneda,_tc_doc,_tc_doc) - _invoice_credit_mxn;
        _income_total := _income_total + _net_mxn;
      END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _net := NULL; _net_mxn := NULL; _invoice_bad := true;
      _income_overflow := true; _overflows := _overflows + 1;
    END;
    _net_data := _net_data || jsonb_build_array(jsonb_build_object(
      'id',_invoice.id,'moneda',_factura_moneda,'estado',_invoice.estado,
      'tc_doc',_tc_doc,'monto',_net,'monto_mxn',_net_mxn));
    -- Fiscal receivable is separate from untaxed P&L. Collection has no line lineage.
    <<receivable_lineage>>
    DECLARE
      r_line record; r_note record; r_item jsonb; r_key text; r_cf uuid;
      r_debts jsonb := '{}'; r_note_lines jsonb; r_entry jsonb;
      r_balance numeric; r_pending numeric; r_amount numeric; r_base numeric;
      r_iva numeric; r_isr numeric; r_retiva numeric; r_gross numeric;
      r_bases numeric := 0; r_gross_total numeric := 0; r_net_total numeric := 0;
      r_note_total numeric; r_running numeric; r_previous numeric; r_converted numeric;
      r_positive bigint; r_shipments bigint; r_single uuid; r_rows bigint;
      r_type text; r_value text; r_field text;
      r_decimal constant text := '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$';
    BEGIN
      IF _invoice.estado::text NOT IN ('Emitida','Vencida','Parcialmente pagada','Por timbrar') THEN
        EXIT receivable_lineage;
      END IF;
      r_pending := NULL;
      <<attribute_receivable>>
      BEGIN
        IF _invoice_bad OR _invoice.organization_id IS DISTINCT FROM _org THEN EXIT attribute_receivable; END IF;
        r_balance := public.saldo_factura(_invoice.id);
        IF r_balance IS NULL OR r_balance::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
        IF r_balance <= 0 THEN r_pending := 0; EXIT attribute_receivable; END IF;
        -- A wholly single-shipment invoice needs no inferred concept/payment split.
        SELECT count(*),count(DISTINCT cf.embarque_id),min(cf.embarque_id::text)::uuid
          INTO r_rows,r_shipments,r_single
        FROM public.conceptos_factura cf
        WHERE cf.factura_id=_invoice.id AND cf.deleted_at IS NULL;
        IF (r_shipments=0 AND _invoice.embarque_id=_embarque_id)
          OR (r_shipments=1 AND r_single=_embarque_id AND NOT EXISTS (
            SELECT 1 FROM public.conceptos_factura cf WHERE cf.factura_id=_invoice.id
              AND cf.deleted_at IS NULL AND (cf.embarque_id IS NULL OR cf.organization_id IS DISTINCT FROM _org))) THEN
          r_pending := r_balance; EXIT attribute_receivable;
        END IF;
        IF r_rows=0 OR _invoice.subtotal IS NULL OR _invoice.total IS NULL
          OR _invoice.subtotal::text IN ('NaN','Infinity','-Infinity')
          OR _invoice.total::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
        FOR r_line IN SELECT cf.* FROM public.conceptos_factura cf
          WHERE cf.factura_id=_invoice.id AND cf.deleted_at IS NULL ORDER BY cf.id
        LOOP
          IF r_line.organization_id IS DISTINCT FROM _org OR r_line.embarque_id IS NULL
            OR NOT EXISTS (SELECT 1 FROM public.embarques e WHERE e.id=r_line.embarque_id
              AND e.organization_id=_org AND e.deleted_at IS NULL) THEN EXIT attribute_receivable; END IF;
          r_type := r_line.tipo_iva;
          r_iva := CASE r_type WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
            WHEN 'tasa_0' THEN 0 WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 END;
          r_base := r_line.total; r_isr := coalesce(r_line.monto_ret_isr,0); r_retiva := coalesce(r_line.monto_ret_iva,0);
          IF r_iva IS NULL OR (r_line.tasa_iva_aplicada IS NOT NULL AND r_line.tasa_iva_aplicada<>r_iva)
            OR r_base IS NULL OR r_base<0 OR r_isr<0 OR r_retiva<0
            OR r_base::text IN ('NaN','Infinity','-Infinity') OR r_isr::text IN ('NaN','Infinity','-Infinity')
            OR r_retiva::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
          r_gross := r_base+round(r_base*r_iva,2)-r_isr-r_retiva;
          IF r_gross<0 THEN EXIT attribute_receivable; END IF;
          r_bases := r_bases+r_base; r_gross_total := r_gross_total+r_gross;
          r_key := r_line.embarque_id::text;
          r_debts := jsonb_set(r_debts,ARRAY[r_key],to_jsonb(coalesce((r_debts->>r_key)::numeric,0)+r_gross));
        END LOOP;
        -- Never distribute an undocumented tax/rounding residue across shipments.
        IF r_bases<>_invoice.subtotal OR r_gross_total<>_invoice.total THEN EXIT attribute_receivable; END IF;
        FOR r_note IN SELECT n.*,mcp_privado.conceptos_nc(n) AS imputacion FROM public.factura_notas_credito n
          WHERE n.factura_id=_invoice.id AND n.deleted_at IS NULL
            AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
        LOOP
          IF r_note.organization_id IS DISTINCT FROM _org OR jsonb_typeof(r_note.conceptos) IS DISTINCT FROM 'array'
            OR jsonb_array_length(r_note.conceptos)=0 OR r_note.monto IS NULL OR r_note.monto<0
            OR r_note.monto::text IN ('NaN','Infinity','-Infinity')
            OR coalesce(r_note.moneda::text,'') NOT IN ('MXN','USD','EUR') THEN EXIT attribute_receivable; END IF;
          IF r_note.moneda::text<>_factura_moneda AND (
            (r_note.moneda::text<>'MXN' AND (r_note.tipo_cambio IS NULL OR r_note.tipo_cambio<=1
              OR r_note.tipo_cambio::text IN ('NaN','Infinity','-Infinity')))
            OR (_factura_moneda<>'MXN' AND (_factura_tc IS NULL OR _factura_tc<=1
              OR _factura_tc::text IN ('NaN','Infinity','-Infinity')))) THEN EXIT attribute_receivable; END IF;
          r_note_lines := '[]'; r_note_total := 0;
          FOR r_item IN SELECT value FROM jsonb_array_elements(r_note.imputacion)
          LOOP
            IF jsonb_typeof(r_item) IS DISTINCT FROM 'object' THEN EXIT attribute_receivable; END IF;
            FOREACH r_field IN ARRAY ARRAY['cantidad','precio_unitario'] LOOP
              r_value := btrim(r_item->>r_field);
              IF coalesce(jsonb_typeof(r_item->r_field),'null') NOT IN ('number','string')
                OR r_value !~ r_decimal THEN EXIT attribute_receivable; END IF;
            END LOOP;
            IF (r_item->>'cantidad')::numeric<=0 OR (r_item->>'precio_unitario')::numeric<0 THEN EXIT attribute_receivable; END IF;
            r_base := round((r_item->>'cantidad')::numeric*(r_item->>'precio_unitario')::numeric,2);
            r_type := r_item->>'tipo_iva';
            r_iva := CASE r_type WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
              WHEN 'tasa_0' THEN 0 WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 END;
            IF r_iva IS NULL THEN EXIT attribute_receivable; END IF;
            r_isr := 0; r_retiva := 0;
            FOREACH r_field IN ARRAY ARRAY['tasa_iva','tasa_ret_isr','tasa_ret_iva'] LOOP
              IF coalesce(jsonb_typeof(r_item->r_field),'null')='null' THEN CONTINUE; END IF;
              r_value := btrim(r_item->>r_field);
              IF jsonb_typeof(r_item->r_field) NOT IN ('number','string') OR r_value !~ r_decimal THEN EXIT attribute_receivable; END IF;
              r_amount := r_value::numeric;
              IF r_amount<0 THEN EXIT attribute_receivable; END IF;
              IF r_field='tasa_iva' AND r_amount<>r_iva THEN EXIT attribute_receivable; END IF;
              IF r_field='tasa_ret_isr' THEN r_isr:=r_amount; END IF;
              IF r_field='tasa_ret_iva' THEN r_retiva:=r_amount; END IF;
            END LOOP;
            r_gross := r_base+round(r_base*r_iva,2)-round(r_base*r_isr,2)-round(r_base*r_retiva,2);
            IF r_gross<0 THEN EXIT attribute_receivable; END IF;
            r_cf := NULL; r_key := NULL;
            IF lower(btrim(r_item->>'concepto_factura_id')) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
              r_cf := lower(btrim(r_item->>'concepto_factura_id'))::uuid;
            END IF;
            SELECT cf.embarque_id::text INTO r_key FROM public.conceptos_factura cf
              WHERE cf.id=r_cf AND cf.factura_id=_invoice.id AND cf.organization_id=_org
                AND cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
                AND EXISTS (SELECT 1 FROM public.embarques e WHERE e.id=cf.embarque_id
                  AND e.organization_id=_org AND e.deleted_at IS NULL);
            IF r_key IS NULL OR NOT (r_debts ? r_key) THEN EXIT attribute_receivable; END IF;
            r_note_total := r_note_total+r_gross;
            r_note_lines := r_note_lines||jsonb_build_array(jsonb_build_object('shipment',r_key,'gross',r_gross));
          END LOOP;
          -- NC.monto is fiscal gross. Do not rescale base or guess a tax rate.
          IF r_note_total<>r_note.monto THEN EXIT attribute_receivable; END IF;
          r_running := 0; r_previous := 0;
          FOR r_entry IN SELECT value FROM jsonb_array_elements(r_note_lines) LOOP
            r_running := r_running+(r_entry->>'gross')::numeric;
            r_converted := public.nc_convertida_a_moneda_factura(r_running,r_note.moneda::text,
              r_note.tipo_cambio,_factura_moneda,_factura_tc);
            r_key := r_entry->>'shipment';
            r_debts := jsonb_set(r_debts,ARRAY[r_key],to_jsonb((r_debts->>r_key)::numeric-(r_converted-r_previous)));
            r_previous := r_converted;
          END LOOP;
        END LOOP;
        IF EXISTS (SELECT 1 FROM jsonb_each_text(r_debts) d WHERE d.value::numeric<0
          OR d.value IN ('NaN','Infinity','-Infinity')) THEN EXIT attribute_receivable; END IF;
        SELECT sum(d.value::numeric),count(*) FILTER (WHERE d.value::numeric>0)
          INTO r_net_total,r_positive FROM jsonb_each_text(r_debts) d;
        r_amount := coalesce((r_debts->>_embarque_id::text)::numeric,0);
        IF r_net_total IS NULL OR r_balance>r_net_total THEN EXIT attribute_receivable; END IF;
        IF r_amount=0 THEN r_pending:=0;
        ELSIF r_balance=r_net_total THEN r_pending:=r_amount; -- no active collection
        ELSIF r_positive=1 THEN r_pending:=r_balance; -- sole remaining debtor
        END IF; -- otherwise collection has no shipment lineage: unknown, not proration
      END attribute_receivable;
      _pending_total := _pending_total+public.a_mxn(r_pending,_factura_moneda,_tc_doc,_tc_doc);
      IF _pending_total::text IN ('NaN','Infinity','-Infinity') THEN _pending_total:=NULL; END IF;
    EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN
      -- Unknown debt must not invalidate independently verified sale income.
      _pending_total := NULL;
    END receivable_lineage;
    -- Preserve positive line attribution; attributed NC details below reconcile
    -- to the same exact/provisional debit as the headline, including NULLs.
    _invoice_valued := NOT _invoice_bad;
    FOR _line_income IN
      SELECT lower(trim(coalesce(nullif(cf.descripcion,''),'(sin concepto)'))) AS concepto,
             cf.total, cf.embarque_id
      FROM public.conceptos_factura cf
      WHERE cf.factura_id = _invoice.id AND cf.deleted_at IS NULL
        AND (cf.embarque_id = _embarque_id OR cf.embarque_id IS NULL)
    LOOP
      _line_mxn := NULL;
      BEGIN
        IF coalesce(_line_income.total,0)::text IN ('NaN','Infinity','-Infinity') THEN
          _invoice_bad := true;
        END IF;
        IF _invoice_valued AND coalesce(_line_income.total,0)::text
          NOT IN ('NaN','Infinity','-Infinity') THEN
          _line_mxn := public.a_mxn(coalesce(_line_income.total,0)
            * CASE WHEN _line_income.embarque_id = _embarque_id THEN 1::numeric ELSE _factor END,
            _factura_moneda,_tc_doc,_tc_doc);
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range THEN
        _invoice_bad := true; _overflows := _overflows + 1;
      END;
      _detail_rows := _detail_rows || jsonb_build_array(jsonb_build_object(
        'concepto',_line_income.concepto,'real_mxn',_line_mxn));
    END LOOP;
    IF _invoice_bad THEN _invoice_no_value := _invoice_no_value + 1; END IF;
  END LOOP;
  _detail_rows := _detail_rows || coalesce((SELECT jsonb_agg(jsonb_build_object(
    'concepto',n.concepto,'real_mxn',-n.monto_mxn))
    FROM jsonb_to_recordset(_fnc_data) n(concepto text,monto_mxn numeric)),'[]'::jsonb);
  FOR _line_income IN SELECT * FROM jsonb_to_recordset(_detail_rows)
    AS x(concepto text,real_mxn numeric)
  LOOP
    _line_name := _line_income.concepto;
    BEGIN
      _detail_sum := CASE WHEN _detail_data ? _line_name
        THEN (_detail_data->>_line_name)::numeric ELSE 0::numeric END;
      _detail_sum := _detail_sum + _line_income.real_mxn;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _detail_sum := NULL; _income_overflow := true; _overflows := _overflows + 1;
    END;
    _detail_data := jsonb_set(_detail_data,ARRAY[_line_name],coalesce(to_jsonb(_detail_sum),'null'::jsonb));
  END LOOP;
  IF _income_overflow THEN _income_total := NULL; END IF;
  _income_incomplete := _nc_no_base > 0 OR _nc_no_value > 0
    OR _invoice_no_value > 0 OR _proportional > 0 OR _overflows > 0;
  -- Insurance coverage is isolated per policy. Existing supplier cost,
  -- credit-note, debt and detail CTEs below keep their original arithmetic.
  _cov_usd := _tc_usd; _cov_eur := _tc_eur; _cov_org := _org;
  FOR _cov_policy IN SELECT s.* FROM public.seguros_embarque s
    WHERE s.embarque_id = _embarque_id AND s.deleted_at IS NULL
      AND s.proveedor_factura_id IS NOT NULL
    ORDER BY s.id
  LOOP
  -- The reader and existing write trigger use this identical decision block.
  -- B*S/A remains a rational until comparison. No quotient establishes
  -- membership or complete coverage; accounting factors remain unchanged.
  _cov_state := 'sin_atribucion'; _cov_base_mxn := NULL;
  _cov_c := NULL; _cov_n := NULL; _cov_tc := NULL; _cov_full := false;
  <<exact_coverage>>
  BEGIN
    SELECT pf.* INTO _cov_invoice FROM public.proveedor_facturas pf
      WHERE pf.id = _cov_policy.proveedor_factura_id
        AND pf.organization_id = _cov_org
        AND pf.deleted_at IS NULL AND pf.estado::text NOT IN ('Borrador','Cancelada')
        AND COALESCE(pf.estado_aprobacion::text, 'pendiente') <> 'rechazada';
    IF NOT FOUND THEN EXIT exact_coverage; END IF;
    IF _cov_invoice.subtotal IS NULL
      OR _cov_invoice.subtotal::text IN ('NaN','Infinity','-Infinity') THEN
      EXIT exact_coverage;
    END IF;
    IF _cov_invoice.subtotal < 0 THEN EXIT exact_coverage; END IF;
    _cov_p := _cov_policy.prima;
    IF _cov_p IS NULL OR _cov_p::text IN ('NaN','Infinity','-Infinity') THEN
      _cov_state := 'sin_valoracion'; EXIT exact_coverage;
    END IF;
    IF _cov_p < 0 THEN _cov_state := 'sin_valoracion'; EXIT exact_coverage; END IF;
    -- Validate BEFORE arithmetic. PostgreSQL numeric multiplication can silently
    -- round at scale 16383; unsupported intermediate scale is unknown/rejected,
    -- never epsilon or a rounded product. Integer-digit overflow is caught below.
    SELECT coalesce(bool_or(pfc.monto::text IN ('NaN','Infinity','-Infinity')
             OR coalesce(nullif(pfc.cantidad,0),1)::text IN ('NaN','Infinity','-Infinity')
             OR scale(pfc.monto)+scale(coalesce(nullif(pfc.cantidad,0),1)) > 16383),false),
           coalesce(bool_or(coalesce(nullif(pfc.cantidad,0),1) < 0),false)
      INTO _cov_bad, _cov_negative
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
      WHERE pfc.proveedor_factura_id = _cov_invoice.id
        AND cc.deleted_at IS NULL AND cc.organization_id = _cov_org
        AND cc.origen <> 'ajuste_factura_proveedor'
        AND (pfc.monto > 0 OR pfc.monto::text IN ('NaN','Infinity','-Infinity'));
    IF _cov_bad THEN _cov_state := 'sin_valoracion'; EXIT exact_coverage; END IF;
    IF _cov_negative THEN _cov_state := 'asignacion_indeterminada'; EXIT exact_coverage; END IF;
    SELECT coalesce(sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1)),0),
           coalesce(sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1))
             FILTER (WHERE cc.embarque_id = _cov_policy.embarque_id),0)
      INTO _cov_a, _cov_s
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
      WHERE pfc.proveedor_factura_id = _cov_invoice.id
        AND cc.deleted_at IS NULL AND cc.organization_id = _cov_org
        AND cc.origen <> 'ajuste_factura_proveedor' AND pfc.monto > 0;
    IF _cov_a > 0 AND _cov_s > 0 THEN
      -- Cancel identities symbolically before any potentially large product.
      IF _cov_invoice.subtotal >= _cov_a THEN _cov_c := _cov_s;
      ELSIF _cov_s = _cov_a THEN _cov_c := _cov_invoice.subtotal;
      ELSE
        IF scale(_cov_invoice.subtotal)+scale(_cov_s) > 16383 THEN
          _cov_state := 'sin_valoracion'; EXIT exact_coverage;
        END IF;
        _cov_n := _cov_invoice.subtotal * _cov_s;
      END IF;
    ELSIF _cov_a = 0 AND _cov_invoice.embarque_id = _cov_policy.embarque_id THEN
      _cov_c := _cov_invoice.subtotal;
    ELSE EXIT exact_coverage;
    END IF;
    IF _cov_invoice.moneda::text = _cov_policy.moneda::text THEN
      IF _cov_c IS NOT NULL THEN _cov_full := _cov_c >= _cov_p;
      ELSE
        IF scale(_cov_p)+scale(_cov_a) > 16383 THEN
          _cov_state := 'sin_valoracion'; EXIT exact_coverage;
        END IF;
        _cov_full := _cov_n >= _cov_p * _cov_a;
      END IF;
      _cov_state := CASE WHEN _cov_full THEN 'completa' ELSE 'insuficiente' END;
      -- Nominal eligibility needs no FX. Keep the existing separate diagnostic
      -- that a nominally complete link can still have unvalued accounting cost.
      BEGIN
        SELECT t.tc INTO _cov_tc FROM public.tc_para_documento(
          _cov_invoice.fecha_emision,_cov_invoice.moneda::text,_cov_invoice.tipo_cambio_usd,
          CASE WHEN _cov_invoice.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END) t;
        IF _cov_invoice.moneda::text = 'MXN' OR (_cov_tc > 1
          AND _cov_tc::text NOT IN ('NaN','Infinity','-Infinity')) THEN
          _cov_base_mxn := public.a_mxn(coalesce(_cov_c,
            _cov_invoice.subtotal * (_cov_s / nullif(_cov_a,0))),
            _cov_invoice.moneda::text,_cov_tc,_cov_tc);
          IF _cov_base_mxn::text IN ('NaN','Infinity','-Infinity') THEN _cov_base_mxn := NULL; END IF;
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN _cov_base_mxn := NULL;
      END;
      EXIT exact_coverage;
    END IF;
    _cov_state := 'sin_valoracion';
    _cov_fx := CASE WHEN _cov_policy.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END;
    IF _cov_policy.moneda::text <> 'MXN' AND (_cov_fx IS NULL
      OR _cov_fx::text IN ('NaN','Infinity','-Infinity') OR _cov_fx <= 1) THEN EXIT exact_coverage; END IF;
    IF _cov_policy.moneda::text <> 'MXN' AND scale(_cov_p)+scale(_cov_fx) > 16383 THEN EXIT exact_coverage; END IF;
    _cov_r := public.a_mxn(_cov_p,_cov_policy.moneda::text,nullif(_cov_usd,0),nullif(_cov_eur,0));
    IF _cov_r IS NULL OR _cov_r::text IN ('NaN','Infinity','-Infinity') THEN EXIT exact_coverage; END IF;
    -- Premium is stored numeric(14,2); a_mxn foreign output is on the 4-place
    -- grid. Check the precondition rather than silently rely on future schema.
    IF _cov_r <> round(_cov_r,4) THEN EXIT exact_coverage; END IF;
    SELECT t.tc INTO _cov_tc FROM public.tc_para_documento(
      _cov_invoice.fecha_emision,_cov_invoice.moneda::text,_cov_invoice.tipo_cambio_usd,
      CASE WHEN _cov_invoice.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END) t;
    IF _cov_invoice.moneda::text <> 'MXN' AND (_cov_tc IS NULL
      OR _cov_tc::text IN ('NaN','Infinity','-Infinity') OR _cov_tc <= 1) THEN EXIT exact_coverage; END IF;
    IF _cov_c IS NOT NULL THEN
      IF _cov_invoice.moneda::text <> 'MXN' AND scale(_cov_c)+scale(_cov_tc) > 16383 THEN EXIT exact_coverage; END IF;
      _cov_base_mxn := public.a_mxn(_cov_c,_cov_invoice.moneda::text,_cov_tc,_cov_tc);
      IF _cov_base_mxn IS NULL OR _cov_base_mxn::text IN ('NaN','Infinity','-Infinity') THEN EXIT exact_coverage; END IF;
      _cov_full := _cov_base_mxn >= _cov_r;
    ELSIF _cov_invoice.moneda::text = 'MXN' THEN
      IF scale(_cov_r)+scale(_cov_a) > 16383 THEN EXIT exact_coverage; END IF;
      _cov_full := _cov_n >= _cov_r * _cov_a;
      -- This private value is only checked for NULL; no amount is exposed.
      _cov_base_mxn := _cov_invoice.subtotal * (_cov_s / _cov_a);
    ELSIF _cov_invoice.moneda::text IN ('USD','EUR') THEN
      IF scale(_cov_n)+scale(_cov_tc) > 16383
        OR scale(_cov_r)+scale(_cov_a) > 16383 THEN EXIT exact_coverage; END IF;
      -- EXACT inverse of existing round(nonnegative MXN,4), half away from 0.
      -- 20000 is twice the currency grid; it is not a new monetary tolerance.
      _cov_full := _cov_r <= 0 OR 20000 * _cov_n * _cov_tc >= (20000 * _cov_r - 1) * _cov_a;
      _cov_base_mxn := public.a_mxn(_cov_invoice.subtotal * (_cov_s / _cov_a),
        _cov_invoice.moneda::text,_cov_tc,_cov_tc);
    ELSE EXIT exact_coverage;
    END IF;
    _cov_state := CASE WHEN _cov_full THEN 'completa' ELSE 'insuficiente' END;
  EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN
    -- One unrepresentable coverage may not abort all other P&L documents.
    -- The existing writer turns this same unknown state into its coverage error.
    _cov_state := 'sin_valoracion'; _cov_base_mxn := NULL;
  END exact_coverage;
    _cov_data := _cov_data || jsonb_build_array(jsonb_build_object(
      'estado',_cov_state,'base_mxn',_cov_base_mxn));
  END LOOP;
  WITH
  -- P1 (v13.823.274): el presupuesto usa EXCLUSIVAMENTE el T/C congelado del
  -- embarque (misma base que la pestaña Costos). Antes se derivaba del DOF de
  -- ETA/ETD, por lo que el presupuesto cambiaba al mover la ETA.
  cv AS (
    SELECT lower(trim(coalesce(descripcion,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(descripcion,''),'(sin concepto)')) AS etiqueta,
           moneda::text AS moneda, coalesce(total,0)::numeric AS monto,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.conceptos_venta
    WHERE embarque_id = _embarque_id AND deleted_at IS NULL
  ),
  cc AS (
    SELECT lower(trim(coalesce(concepto,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(concepto,''),'(sin concepto)')) AS etiqueta,
           moneda::text AS moneda, coalesce(monto,0)::numeric AS monto,
           proveedor_id, coalesce(proveedor_nombre,'(sin proveedor)') AS proveedor_nombre,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.conceptos_costo
    WHERE embarque_id = _embarque_id AND deleted_at IS NULL
  ),
  seg AS (
    SELECT 'seguro de carga'::text AS concepto, 'Seguro de carga'::text AS etiqueta, moneda::text AS moneda,
           coalesce(prima,0)::numeric AS monto,
           NULL::uuid AS proveedor_id, aseguradora AS proveedor_nombre,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.seguros_embarque s
    WHERE s.embarque_id = _embarque_id AND s.deleted_at IS NULL
      -- An existing link is never replaced with a guessed premium/residual.
      -- Its current coverage is diagnosed below from the same canonical pf.
      AND s.proveedor_factura_id IS NULL
  ),
  -- C29 (v13.823.381): una factura fusionada puede cubrir VARIOS embarques
  -- (`factura_embarques` + `conceptos_factura.embarque_id`). Antes se filtraba
  -- por `facturas.embarque_id`, así que el total completo caía en el embarque
  -- del header y los demás quedaban en cero.
  --
  -- Regla de atribución (sólo lectura; no cambia importes guardados):
  --   * Si la factura tiene líneas etiquetadas con embarque, el factor de este
  --     embarque = (líneas de este embarque) / (líneas etiquetadas). La suma de
  --     los factores de todos los embarques es 1, así que el total no se
  --     duplica ni se infla entre P&L.
  --   * Si NO tiene líneas etiquetadas (facturas legacy), se usa el embarque
  --     del header con factor 1 (comportamiento anterior).
  -- Los importes de nivel factura (nota de crédito y saldo) se reparten con el
  -- MISMO factor: es una asignación proporcional explícita a los importes de
  -- las líneas, no un dato fiscal nuevo.
  f_neto AS (
    SELECT * FROM jsonb_to_recordset(_net_data) AS x(id uuid,moneda text,estado text,
      tc_doc numeric,monto numeric,monto_mxn numeric)
  ),
  -- Audit 124/130: allocations and fiscal lines are two representations of
  -- the same expense. Allocations define membership; the header is a fallback
  -- only when there are no active, non-budget-adjustment allocations.
  pf_cand AS (
    SELECT pf.id, pf.proveedor_id, coalesce(pf.proveedor_nombre,'(sin proveedor)') AS proveedor_nombre,
           pf.embarque_id, pf.total, pf.subtotal::numeric AS base_gravable,
           pf.moneda::text AS moneda, pf.estado::text AS estado,
           (SELECT t.tc FROM public.tc_para_documento(pf.fecha_emision, pf.moneda::text,
             pf.tipo_cambio_usd, CASE WHEN pf.moneda::text = 'EUR' THEN _tc_eur ELSE _tc_usd END) t) AS tc_doc
    FROM public.proveedor_facturas pf
    WHERE pf.deleted_at IS NULL AND pf.organization_id = _org
      AND pf.estado::text NOT IN ('Borrador','Cancelada')
      AND COALESCE(pf.estado_aprobacion::text, 'pendiente') <> 'rechazada'
      AND (pf.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id = pf.id AND cc.embarque_id = _embarque_id
          AND cc.deleted_at IS NULL AND cc.origen <> 'ajuste_factura_proveedor'))
  ),
  pf_asignaciones AS (
    SELECT pfc.proveedor_factura_id AS factura_id, cc.embarque_id,
           lower(trim(coalesce(nullif(pfc.descripcion,''),cc.concepto,'(sin concepto)'))) AS concepto,
           trim(coalesce(nullif(pfc.descripcion,''),nullif(cc.concepto,''),'(sin concepto)')) AS etiqueta,
           pfc.monto * coalesce(nullif(pfc.cantidad,0),1) AS monto,
           coalesce(nullif(pfc.cantidad,0),1) AS cantidad_efectiva
    FROM public.proveedor_facturas_conceptos pfc
    JOIN pf_cand pf ON pf.id = pfc.proveedor_factura_id
    JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
    WHERE cc.deleted_at IS NULL AND cc.organization_id = _org
      AND cc.origen <> 'ajuste_factura_proveedor'
      AND pfc.monto > 0
  ),
  pf_reparto AS (
    SELECT pf.*,
           coalesce((SELECT sum(a.monto) FROM pf_asignaciones a WHERE a.factura_id = pf.id),0) AS asignado,
           coalesce((SELECT sum(a.monto) FROM pf_asignaciones a WHERE a.factura_id = pf.id
             AND a.embarque_id = _embarque_id),0) AS asignado_embarque
    FROM pf_cand pf
  ),
  -- Partial allocation is not permission to expand it. Unassigned residue
  -- remains unassigned, even with an inbox/header origin, and qualifies profit.
  -- A fiscal edit can reduce the invoice below its preserved allocations. Cap
  -- that provisional split proportionally so cost/credit/debt never exceed the
  -- document, without mutating links or treating the distribution as complete.
  pf AS (
    SELECT p.*, CASE WHEN asignado > 0 THEN asignado_embarque / greatest(base_gravable,asignado)
                    WHEN embarque_id = _embarque_id THEN 1::numeric ELSE 0::numeric END AS factor
    FROM pf_reparto p
    WHERE asignado_embarque > 0 OR (asignado = 0 AND embarque_id = _embarque_id)
  ),
  -- Coverage decisions are exact and guarded above, independent of rounded
  -- accounting factors. Aggregate diagnostics retain their existing contract.
  seg_cobertura AS (
    SELECT * FROM jsonb_to_recordset(_cov_data) AS x(estado text,base_mxn numeric)
  ),
  pnc AS (
    -- Expense base is explicit, not gross credit / a guessed tax rate.
    -- Legacy credits without base remain unvalued and qualify the result.
    SELECT n.proveedor_factura_id,
           public.monto_pago_en_moneda_factura(n.subtotal, n.moneda::text, n.tipo_cambio, pf.moneda)
             * pf.factor AS base,
           CASE WHEN n.moneda::text = 'MXN' THEN n.subtotal
                WHEN n.tipo_cambio_mxn > 0 THEN n.subtotal * n.tipo_cambio_mxn END * pf.factor AS base_mxn,
           pf.moneda
    FROM public.proveedor_notas_credito n JOIN pf ON pf.id = n.proveedor_factura_id
    WHERE n.deleted_at IS NULL AND n.estado::text = 'Aplicada'
  ),
  pf_neto AS (
    SELECT pf.id, pf.proveedor_id, pf.proveedor_nombre, pf.moneda, pf.estado, pf.tc_doc,
           pf.base_gravable * pf.factor
             - coalesce((SELECT sum(base) FROM pnc WHERE proveedor_factura_id = pf.id),0) AS monto,
           public.a_mxn(pf.base_gravable * pf.factor, pf.moneda, pf.tc_doc, pf.tc_doc)
             - coalesce((SELECT sum(base_mxn) FROM pnc WHERE proveedor_factura_id = pf.id),0) AS monto_mxn
    FROM pf
  ),
  pf_saldo AS (
    SELECT pf.id, pf.moneda, pf.estado, pf.tc_doc,
           GREATEST(pf.total
             - coalesce((SELECT sum(public.monto_pago_en_moneda_factura(n.monto, n.moneda::text, n.tipo_cambio, pf.moneda))
                 FROM public.proveedor_notas_credito n WHERE n.proveedor_factura_id = pf.id
                   AND n.deleted_at IS NULL AND n.estado::text = 'Aplicada'),0)
             - coalesce((SELECT sum(pp.monto_en_moneda_factura) FROM public.pagos_proveedor pp
                 WHERE pp.proveedor_factura_id = pf.id AND pp.deleted_at IS NULL),0), 0) * pf.factor AS saldo
    FROM pf
  ),
  pf_detalle AS (
    -- Allocated lines replace fiscal lines, and never include budget adjustments.
    -- Apply the same cap as the headline; partial allocations are not expanded.
    SELECT pf.id, a.concepto, a.etiqueta, pf.moneda, pf.tc_doc,
           a.monto * pf.base_gravable / greatest(pf.base_gravable,pf.asignado) AS monto
    FROM pf JOIN pf_asignaciones a ON a.factura_id = pf.id
    WHERE a.embarque_id = _embarque_id
    UNION ALL
    -- Fiscal monto is a unit amount: quantity is applied exactly once.
    SELECT pf.id, lower(trim(coalesce(nullif(pfc.descripcion,''),'(sin concepto)'))),
           trim(coalesce(nullif(pfc.descripcion,''),'(sin concepto)')),
           pf.moneda, pf.tc_doc, pfc.monto * coalesce(nullif(pfc.cantidad,0),1)
    FROM pf JOIN public.proveedor_facturas_conceptos pfc ON pfc.proveedor_factura_id = pf.id
    WHERE pf.asignado = 0 AND pfc.concepto_costo_id IS NULL
    UNION ALL
    -- Reconcile missing/partial fiscal detail explicitly to the document base.
    SELECT pf.id, '(factura completa / base sin detalle)'::text, '(factura completa / base sin detalle)'::text, pf.moneda, pf.tc_doc,
           pf.base_gravable - coalesce((SELECT sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1))
             FROM public.proveedor_facturas_conceptos pfc
             WHERE pfc.proveedor_factura_id = pf.id AND pfc.concepto_costo_id IS NULL),0)
    FROM pf WHERE pf.asignado = 0
  ),
  -- Audit 129: a premium or an unrelated invoice cannot document an active
  -- operational concept. Only its explicit positive effective allocation to a
  -- current canonical supplier invoice establishes documentary presence.
  -- This does not compare the invoiced amount with the budget or alter 124/130.
  cc_documentacion AS (
    SELECT EXISTS (
      SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      JOIN pf ON pf.id = pfc.proveedor_factura_id
      WHERE pfc.concepto_costo_id = c.id AND pfc.monto > 0
        AND pfc.monto * coalesce(nullif(pfc.cantidad,0),1) > 0
    ) AS documentado
    FROM public.conceptos_costo c
    WHERE c.embarque_id = _embarque_id AND c.organization_id = _org
      AND c.deleted_at IS NULL AND c.origen <> 'ajuste_factura_proveedor'
  ),
  estado_costos AS (
    SELECT CASE WHEN (NOT EXISTS (SELECT 1 FROM pf) AND NOT EXISTS (SELECT 1 FROM seg))
      OR EXISTS (SELECT 1 FROM cc_documentacion WHERE NOT documentado)
      OR EXISTS (SELECT 1 FROM pnc WHERE base IS NULL OR base_mxn IS NULL)
      OR EXISTS (SELECT 1 FROM pf WHERE asignado > 0 AND abs(base_gravable - asignado) > 0.01)
      OR EXISTS (SELECT 1 FROM pf WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      OR EXISTS (SELECT 1 FROM seg WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      OR EXISTS (SELECT 1 FROM seg_cobertura WHERE estado <> 'completa' OR base_mxn IS NULL)
      THEN 'incompleto' ELSE 'completo' END AS estado
  ),
  totales AS (
    SELECT
      _income_total AS venta_real_mxn,
      (SELECT coalesce(sum(monto_mxn),0) FROM pf_neto)
        + (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM seg) AS costo_real_mxn
  )
  SELECT jsonb_build_object(
    'embarque_id', _embarque_id,
    'tipo_cambio_usd', _tc_usd,
    'tipo_cambio_eur', _tc_eur,
    'estado_costos', (SELECT estado FROM estado_costos),
    'estado_ingresos', CASE WHEN _income_incomplete THEN 'incompleto' ELSE 'completo' END,
    'ingresos_documentacion', jsonb_build_object(
      'evaluada',true,'facturas',_invoice_count,'notas_credito_activas',_active_nc,
      'notas_credito_sin_base',_nc_no_base,'notas_credito_sin_valoracion',_nc_no_value,
      'facturas_sin_valoracion',_invoice_no_value,'repartos_provisionales',_proportional,
      'desbordamientos',_overflows
    ),
    -- Aggregate presence only; no guessed links, budget equality or identities.
    'costos_documentacion', jsonb_build_object(
      'evaluada', true,
      'conceptos', (SELECT count(*) FROM cc_documentacion),
      'documentados', (SELECT count(*) FROM cc_documentacion WHERE documentado),
      'sin_documentar', (SELECT count(*) FROM cc_documentacion WHERE NOT documentado)
    ),
    -- Additive aggregate only: no new invoice/policy identities or candidates.
    'seguros_cobertura', jsonb_build_object(
      'evaluada', true,
      'vinculados', (SELECT count(*) FROM seg_cobertura),
      'completos', (SELECT count(*) FROM seg_cobertura WHERE estado = 'completa'),
      'inconsistentes', (SELECT count(*) FROM seg_cobertura WHERE estado <> 'completa'),
      'sin_atribucion', (SELECT count(*) FROM seg_cobertura WHERE estado = 'sin_atribucion'),
      'asignacion_indeterminada', (SELECT count(*) FROM seg_cobertura WHERE estado = 'asignacion_indeterminada'),
      'sin_valoracion', (SELECT count(*) FROM seg_cobertura WHERE estado = 'sin_valoracion'),
      'insuficientes', (SELECT count(*) FROM seg_cobertura WHERE estado = 'insuficiente')
    ),
    'notas_credito_sin_base', (SELECT count(*) FROM pnc WHERE base IS NULL OR base_mxn IS NULL),
    'costo_sin_asignar_mxn', (SELECT coalesce(sum(public.a_mxn(greatest(base_gravable-asignado,0), moneda,tc_doc,tc_doc)),0) FROM pf WHERE asignado > 0),
    'facturas_sobreasignadas', (SELECT count(*) FROM pf WHERE asignado > base_gravable + 0.01),
    'costo_sobreasignado_mxn', (SELECT coalesce(sum(public.a_mxn(greatest(asignado-base_gravable,0), moneda,tc_doc,tc_doc)),0) FROM pf WHERE asignado > 0),
    'tc_por_documento', true,
    'excluidos_sin_tc', (
      (SELECT count(*) FROM cv WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM cc WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM f_neto WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM pf_neto WHERE moneda <> 'MXN' AND tc_doc IS NULL)
    ),
    'venta', jsonb_build_object(
      'presupuestada_mxn', (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM cv),
      'real_mxn', t.venta_real_mxn,
      'pdte_cobro_mxn', _pending_total
    ),
    'costo', jsonb_build_object(
      'presupuestado_mxn', (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM cc),
      'real_mxn', t.costo_real_mxn,
      'pdte_pago_mxn', (SELECT coalesce(sum(public.a_mxn(saldo, moneda, tc_doc, tc_doc)),0)
                         FROM pf_saldo)
    ),
    'utilidad_mxn', NULL,
    'por_concepto', (
      SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY x.real_mxn DESC NULLS LAST, x.presupuestada_mxn DESC), '[]'::jsonb) FROM (
        SELECT coalesce(max(etiqueta), concepto) AS concepto,
               coalesce(sum(presup),0) AS presupuestada_mxn,
               CASE WHEN count(*) FILTER (WHERE real IS NULL)>0 THEN NULL
                 ELSE coalesce(sum(real),0) END AS real_mxn
        FROM (
          SELECT concepto, etiqueta,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup,
                 0::numeric AS real FROM cv
          UNION ALL
          SELECT d.key, NULL::text, 0::numeric, (d.value #>> '{}')::numeric
          FROM jsonb_each(_detail_data) d
        ) u GROUP BY concepto
      ) x
    ),
    'por_concepto_costo', (
      SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY (x.presupuestado_mxn + x.real_mxn) DESC), '[]'::jsonb) FROM (
        SELECT coalesce(max(etiqueta), concepto) AS concepto,
               coalesce(sum(presup),0) AS presupuestado_mxn,
               coalesce(sum(real),0) AS real_mxn
        FROM (
          SELECT concepto, etiqueta,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup,
                 0::numeric AS real FROM cc
          UNION ALL
          SELECT concepto, etiqueta, 0::numeric, public.a_mxn(monto, moneda, tc_doc, tc_doc)
          FROM pf_detalle WHERE monto <> 0
          UNION ALL
          SELECT '(nota de crédito proveedor)'::text, '(nota de crédito proveedor)'::text, 0::numeric,
                 -pnc.base_mxn
          FROM pnc JOIN pf ON pf.id = pnc.proveedor_factura_id
          UNION ALL
          SELECT concepto, etiqueta, 0::numeric,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc)
          FROM seg
        ) u GROUP BY concepto
      ) x
    ),
    'por_proveedor', (
      SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) FROM (
        SELECT u.proveedor_id, coalesce(max(p.nombre), max(u.proveedor_nombre)) AS proveedor_nombre,
               coalesce(sum(presup_mxn),0) AS presupuestado_mxn,
               coalesce(sum(real_mxn),0) AS real_mxn,
               coalesce(sum(facturas_count),0) AS facturas_count
        FROM (
          SELECT proveedor_id, proveedor_nombre,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup_mxn,
                 0::numeric AS real_mxn, 0 AS facturas_count, false AS es_seguro FROM cc
          UNION ALL SELECT proveedor_id, proveedor_nombre, 0::numeric,
                 monto_mxn, 1, false FROM pf_neto
          UNION ALL SELECT proveedor_id, proveedor_nombre, 0::numeric,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc), 1, true FROM seg
        ) u LEFT JOIN public.proveedores p
          ON p.id = u.proveedor_id AND p.organization_id = _org AND p.deleted_at IS NULL
        GROUP BY u.proveedor_id, CASE WHEN u.proveedor_id IS NULL THEN u.proveedor_nombre END, u.es_seguro
      ) x
    )
  ) INTO _base FROM totales t;
  BEGIN
    IF NOT _income_incomplete AND _base->>'estado_costos' = 'completo' THEN
      _net := round((_base#>>'{venta,real_mxn}')::numeric - (_base#>>'{costo,real_mxn}')::numeric,2);
      _base := _base || jsonb_build_object('utilidad_mxn',_net,'margen_real_pct',
        CASE WHEN (_base#>>'{venta,real_mxn}')::numeric > 0
          THEN _net / (_base#>>'{venta,real_mxn}')::numeric * 100 ELSE NULL END);
    ELSE
      _base := _base || jsonb_build_object('margen_real_pct',NULL);
    END IF;
  EXCEPTION WHEN numeric_value_out_of_range THEN
    _base := _base || jsonb_build_object('utilidad_mxn',NULL,'margen_real_pct',NULL,
      'estado_ingresos','incompleto');
    _base := jsonb_set(_base,'{ingresos_documentacion,desbordamientos}',to_jsonb(_overflows+1));
  END;
  RETURN _base;
END;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._venta_facturada_por_embarque(p_org uuid)
 RETURNS TABLE(embarque_id uuid, moneda text, venta_doc numeric, venta_mxn numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH f0 AS (
    SELECT f.id, f.embarque_id AS emb_directo, f.moneda::text AS moneda, f.tipo_cambio,
           f.subtotal, f.total
    FROM public.facturas f
    WHERE f.deleted_at IS NULL
      AND f.organization_id = p_org
      AND f.estado IN ('Emitida'::estado_factura, 'Pagada'::estado_factura,
                       'Parcialmente pagada'::estado_factura, 'Vencida'::estado_factura)
  ),
  nc AS (
    SELECT nc.id, nc.factura_id, nc.monto, mcp_privado.conceptos_nc(nc) AS conceptos,
           public._nc_factor_moneda_factura(nc.moneda::text, nc.tipo_cambio, f0.moneda, f0.tipo_cambio) AS fx
    FROM public.factura_notas_credito nc JOIN f0 ON f0.id = nc.factura_id
    WHERE nc.deleted_at IS NULL AND nc.estado IN ('Timbrada', 'Aplicada')
  ),
  lin AS (
    SELECT nc.id AS nc_id, nc.factura_id, nc.fx, cf.embarque_id AS emb,
           round(COALESCE((l->>'cantidad')::numeric, 1)
                 * COALESCE((l->>'precio_unitario')::numeric, 0), 2) AS base
    FROM nc
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(nc.conceptos) = 'array' THEN nc.conceptos ELSE '[]'::jsonb END) l
    LEFT JOIN public.conceptos_factura cf
      ON (l->>'concepto_factura_id') ~* '^[0-9a-f-]{36}$'
     AND cf.id = (l->>'concepto_factura_id')::uuid
     AND cf.factura_id = nc.factura_id
     AND cf.deleted_at IS NULL
     AND cf.embarque_id IS NOT NULL
  ),
  nc_split AS (
    SELECT nc.id, nc.factura_id,
           nc.fx * CASE WHEN COALESCE(SUM(lin.base), 0) > 0
                        THEN nc.monto * (SUM(lin.base) - COALESCE(SUM(lin.base) FILTER (WHERE lin.emb IS NOT NULL), 0)) / SUM(lin.base)
                        ELSE nc.monto END AS sin_linaje_doc
    FROM nc LEFT JOIN lin ON lin.nc_id = nc.id
    GROUP BY nc.id, nc.factura_id, nc.fx, nc.monto
  ),
  credito_directo AS (
    SELECT lin.factura_id, lin.emb AS embarque_id, SUM(lin.base * lin.fx) AS cred_doc
    FROM lin WHERE lin.emb IS NOT NULL
    GROUP BY 1, 2
  ),
  f AS (
    SELECT f0.*,
           f0.subtotal * (1 - LEAST(COALESCE((SELECT SUM(s.sin_linaje_doc) FROM nc_split s WHERE s.factura_id = f0.id), 0)
                                    / NULLIF(f0.total, 0), 1)) AS neto_doc
    FROM f0
  ),
  por_concepto AS (
    SELECT cf.factura_id, cf.embarque_id, SUM(COALESCE(cf.total, 0)) AS w
    FROM public.conceptos_factura cf JOIN f ON f.id = cf.factura_id
    WHERE cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
    GROUP BY 1, 2
  ),
  por_vinculo AS (
    SELECT fe.factura_id, fe.embarque_id, 1::numeric AS w
    FROM public.factura_embarques fe JOIN f ON f.id = fe.factura_id
    WHERE fe.activa IS TRUE
      AND NOT EXISTS (SELECT 1 FROM por_concepto pc WHERE pc.factura_id = fe.factura_id)
  ),
  directo AS (
    SELECT f.id AS factura_id, f.emb_directo AS embarque_id, 1::numeric AS w
    FROM f
    WHERE f.emb_directo IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM por_concepto pc WHERE pc.factura_id = f.id)
      AND NOT EXISTS (SELECT 1 FROM por_vinculo pv WHERE pv.factura_id = f.id)
  ),
  reparto AS (
    SELECT x.factura_id, x.embarque_id,
           x.w / NULLIF(SUM(x.w) OVER (PARTITION BY x.factura_id), 0) AS parte
    FROM (SELECT * FROM por_concepto UNION ALL SELECT * FROM por_vinculo
          UNION ALL SELECT * FROM directo) x
  ),
  neto AS (
    SELECT r.embarque_id, f.moneda, f.tipo_cambio,
           f.neto_doc * COALESCE(r.parte, 0) - COALESCE(cd.cred_doc, 0) AS doc
    FROM reparto r JOIN f ON f.id = r.factura_id
    LEFT JOIN credito_directo cd ON cd.factura_id = r.factura_id AND cd.embarque_id = r.embarque_id
  )
  SELECT n.embarque_id, n.moneda,
         SUM(n.doc) AS venta_doc,
         SUM(CASE WHEN n.moneda = 'MXN' THEN n.doc
                  WHEN COALESCE(n.tipo_cambio, 0) > 1 THEN n.doc * n.tipo_cambio END) AS venta_mxn
  FROM neto n
  GROUP BY n.embarque_id, n.moneda;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._nc_validar_linaje_conceptos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_f record;
  v_fx numeric;
  v_otras numeric;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.estado = 'Cancelada' THEN
    RETURN NEW;
  END IF;
  -- La relación activa exige padre vigente del mismo tenant, incluso en
  -- borradores manuales/sin linaje. No modifica la lectura histórica.
  SELECT moneda::text AS moneda, tipo_cambio INTO v_f
  FROM public.facturas
  WHERE id = NEW.factura_id AND organization_id = NEW.organization_id
    AND deleted_at IS NULL
  FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_NC_FACTURA_NO_VIVA: la factura no está disponible para una nota de crédito'
      USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(NEW.conceptos) IS DISTINCT FROM 'array' THEN
    RETURN NEW;
  END IF;
  v_fx := public._nc_factor_moneda_factura(NEW.moneda::text, NEW.tipo_cambio, v_f.moneda, v_f.tipo_cambio);
  FOR r IN
    SELECT lower(btrim(l->>'concepto_factura_id')) AS cfid,
           SUM(round(COALESCE((l->>'cantidad')::numeric, 1) * COALESCE((l->>'precio_unitario')::numeric, 0), 2)) AS base
    FROM jsonb_array_elements(mcp_privado.conceptos_nc(NEW)) l
    WHERE NULLIF(btrim(l->>'concepto_factura_id'), '') IS NOT NULL
    GROUP BY 1
  LOOP
    IF r.cfid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR NOT EXISTS (
      SELECT 1 FROM public.conceptos_factura cf
      WHERE cf.id = r.cfid::uuid AND cf.factura_id = NEW.factura_id
        AND cf.organization_id = NEW.organization_id AND cf.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'LC_NC_LINAJE_INVALIDO: un renglón de la nota no pertenece a la factura.'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT COALESCE(SUM(round(COALESCE((l->>'cantidad')::numeric, 1) * COALESCE((l->>'precio_unitario')::numeric, 0), 2)
             * public._nc_factor_moneda_factura(o.moneda::text, o.tipo_cambio, v_f.moneda, v_f.tipo_cambio)), 0)
      INTO v_otras
    FROM public.factura_notas_credito o
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(o.conceptos) = 'array' THEN mcp_privado.conceptos_nc(o) ELSE '[]'::jsonb END) l
    WHERE o.factura_id = NEW.factura_id AND o.organization_id = NEW.organization_id
      AND o.id <> NEW.id AND o.deleted_at IS NULL AND o.estado <> 'Cancelada'
      AND lower(btrim(l->>'concepto_factura_id')) = r.cfid;
    IF r.base * v_fx + v_otras > (SELECT round(cf.cantidad * cf.precio_unitario, 2)
                                  FROM public.conceptos_factura cf WHERE cf.id = r.cfid::uuid) + 0.01 THEN
      RAISE EXCEPTION 'LC_NC_EXCEDE_CONCEPTO: la nota acredita más que el subtotal del concepto original.'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.lp_document_split_gross(p_org uuid, k text, doc uuid, face numeric)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 WITH parent AS (
   SELECT f.id,f.embarque_id,f.subtotal FROM public.facturas f WHERE f.organization_id=p_org AND
     ((k='sale' AND f.id=doc) OR (k='sale_credit' AND EXISTS(SELECT 1 FROM public.factura_notas_credito n WHERE n.organization_id=p_org AND n.id=doc AND n.factura_id=f.id)))
   UNION ALL
   SELECT f.id,f.embarque_id,f.subtotal FROM public.proveedor_facturas f WHERE f.organization_id=p_org AND
     ((k='purchase' AND f.id=doc) OR (k='purchase_credit' AND EXISTS(SELECT 1 FROM public.proveedor_notas_credito n WHERE n.organization_id=p_org AND n.id=doc AND n.proveedor_factura_id=f.id)))
 ), links AS (
   SELECT coalesce(cf.embarque_id,p.embarque_id) AS ship,cf.total AS w,public.lp_customs_category(cf.descripcion) AS category FROM parent p JOIN public.conceptos_factura cf
     ON cf.factura_id=p.id AND cf.organization_id=p_org WHERE k IN ('sale','sale_credit') AND cf.deleted_at IS NULL AND cf.total>0
   UNION ALL
   SELECT cc.embarque_id, pc.monto*coalesce(nullif(pc.cantidad,0),1),public.lp_customs_category(cc.concepto) FROM parent p JOIN public.proveedor_facturas_conceptos pc
     ON pc.proveedor_factura_id=p.id AND pc.organization_id=p_org JOIN public.conceptos_costo cc ON cc.id=pc.concepto_costo_id AND cc.organization_id=p_org
     WHERE k IN ('purchase','purchase_credit') AND cc.deleted_at IS NULL AND cc.origen<>'ajuste_factura_proveedor' AND pc.monto>0 AND coalesce(nullif(pc.cantidad,0),1)>0
 ), weights AS (
   SELECT ship,w,category FROM links
   UNION ALL
   SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM links) THEN coalesce(p.embarque_id,(
       SELECT (array_agg(fe.embarque_id ORDER BY fe.embarque_id))[1] FROM public.factura_embarques fe
       WHERE fe.organization_id=p_org AND fe.factura_id=p.id AND fe.activa AND k IN ('sale','sale_credit') HAVING count(*)=1))
       ELSE NULL END, greatest(0,p.subtotal-coalesce((SELECT sum(w) FROM links),0)),NULL::text
   FROM parent p
 ), proportions AS (
   SELECT ship,category,sum(w)/NULLIF(sum(sum(w)) OVER (),0) AS share FROM weights WHERE w>0 GROUP BY ship,category
 ), nc_lines AS (
   SELECT cf.embarque_id AS ship,public.lp_customs_category(cf.descripcion) AS category,(line->>'cantidad')::numeric*(line->>'precio_unitario')::numeric AS w
   FROM public.factura_notas_credito n CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(n.conceptos)='array' THEN mcp_privado.conceptos_nc(n) ELSE '[]'::jsonb END) line
   LEFT JOIN public.conceptos_factura cf ON cf.organization_id=p_org AND cf.factura_id=n.factura_id AND cf.id::text=line->>'concepto_factura_id' AND cf.deleted_at IS NULL
   WHERE k='sale_credit' AND n.organization_id=p_org AND n.id=doc
 ), final_weights AS (
   SELECT p.ship,p.category,p.share AS w FROM proportions p WHERE NOT EXISTS(SELECT 1 FROM nc_lines WHERE w>0)
   UNION ALL SELECT l.ship,l.category,l.w FROM nc_lines l WHERE l.ship IS NOT NULL AND l.w>0
   UNION ALL SELECT p.ship,p.category,p.share*l.w FROM proportions p CROSS JOIN nc_lines l WHERE l.ship IS NULL AND l.w>0
 ), grp AS (
   SELECT ship,category,sum(w) AS w FROM final_weights WHERE w>0 GROUP BY ship,category
 ), running AS (
   SELECT ship,w,category,sum(w) OVER (ORDER BY ship NULLS LAST,category NULLS FIRST) AS upto,sum(w) OVER() AS total FROM grp
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('shipmentId',e.id,'reference',coalesce(e.expediente,e.id::text),
    'mode',e.modo,'category',r.category,'thirdParty',CASE WHEN r.category IS NOT NULL THEN true END,
    'amount',round(face*r.upto/r.total,2)-round(face*(r.upto-r.w)/r.total,2))) ORDER BY e.id,r.category NULLS FIRST),'[]'::jsonb)
 FROM running r JOIN public.embarques e ON e.id=r.ship AND e.organization_id=p_org;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION mcp_privado.disponibles_embarque(a public.mcp_accesos)
 RETURNS text[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 IF a.id IS NULL OR NOT a.preparar OR a.revocado IS NOT NULL OR a.vence<=clock_timestamp()
    OR a.perfil->'modular'='true' OR a.perfil->>'rol' NOT IN ('admin','admin_org','contador')
    OR mcp_privado.activa(a) IS NOT TRUE OR a.perfil IS DISTINCT FROM public._mcp_perfil(a.org,a.persona)
 THEN RETURN '{}'; END IF;
 IF a.perfil->>'rol'='contador' THEN RETURN ARRAY['reaprobar','vincular','atribuir_nc']; END IF;
 RETURN ARRAY['cerrar','reaprobar','vincular','atribuir_nc'];
EXCEPTION WHEN insufficient_privilege THEN RETURN '{}';
END $function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.mcp_operacion_embarque(p_huella text, p_perfil uuid, p_accion text, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.mcp_accesos; f mcp_privado.facultades_embarque; s mcp_privado.operaciones_embarque;
 habilitadas text[]; disponibles text[]; estado text; cuota jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR num_nonnulls(p_huella,p_perfil)<>1 THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p_perfil IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.modo='clave'
     AND NOT EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=k.id) FOR SHARE;
 ELSE
   SELECT k.* INTO a FROM public.mcp_accesos k JOIN public.mcp_oauth_accesos o ON o.acceso=k.id
     WHERE k.id=p_perfil FOR SHARE OF k,o;
 END IF;
 disponibles:=mcp_privado.disponibles_embarque(a);
 SELECT * INTO f FROM mcp_privado.facultades_embarque WHERE acceso=a.id FOR SHARE;
 habilitadas:=ARRAY(SELECT unnest(f.permisos) INTERSECT SELECT unnest(disponibles) ORDER BY 1);
 IF p_accion='contexto' THEN RETURN jsonb_build_object('permisos',habilitadas); END IF;
 IF cardinality(disponibles)=0 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>4096
    OR jsonb_strip_nulls(p_datos) IS DISTINCT FROM p_datos
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
 IF cuota->>'ok' IS DISTINCT FROM 'true' THEN RETURN '{"error":"MCP_LIMITE"}'; END IF;
 IF p_accion='listado' THEN RETURN mcp_privado.listar_operaciones(a,p_datos,f.revision); END IF;
 IF p_accion IN ('revisar_nc','atribuir_nc') THEN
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
 IF p_accion='preparar' AND p_datos->>'accion'<>'atribuir_nc' AND p_datos->>'accion'=ANY(habilitadas) THEN
   s:=mcp_privado.preparar_operacion(a,p_datos,f.revision);
 ELSIF p_accion='estado' OR p_accion=ANY(habilitadas) THEN
   SELECT * INTO s FROM mcp_privado.operaciones_embarque x WHERE x.id=(p_datos->>'id')::uuid
      AND x.acceso=a.id AND x.org=a.org AND x.persona=a.persona FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF p_accion<>'estado' THEN
     s:=mcp_privado.decidir_operacion(a,s,p_accion,p_datos,f.revision);
   ELSIF p_datos-ARRAY['id','familia']<>'{}' OR coalesce(p_datos->>'familia','operativa')<>'operativa' THEN
     RAISE EXCEPTION 'MCP_DATOS';
   END IF;
 ELSE RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 estado:=mcp_privado.estado_operacion(s,f.revision);
 RETURN (s.vista-'sello')||jsonb_strip_nulls(jsonb_build_object('id',s.id,'familia','operativa','estado',estado,
    'elegible',estado='pendiente','creada',s.creada,'vence',s.vence,'revision',s.revision,'acuse',s.acuse));
END $function$;
