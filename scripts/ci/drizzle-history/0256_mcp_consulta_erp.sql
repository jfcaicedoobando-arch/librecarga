-- El canje copia el folio del sustituto al pago. Conservar en la misma bitácora
-- el folio que va a desplazar, también para solicitudes abiertas antes de 0256.
-- El último BEFORE lee el pago bloqueado por sustitucion_rep_paso, antes del AFTER
-- que hace el canje. Nunca acepta un folio original proporcionado por el cliente.
ALTER TABLE public.sustituciones_rep ADD COLUMN folio_original text;
--> statement-breakpoint
CREATE FUNCTION public._sustitucion_rep_folio() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 SELECT upper(trim(p.serie_rep))||p.folio_rep::text INTO NEW.folio_original
 FROM public.pagos_factura p WHERE p.id=NEW.pago_id AND p.organization_id=NEW.organization_id
   AND upper(p.uuid_rep)=upper(NEW.original::text) AND p.deleted_at IS NULL;
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._sustitucion_rep_folio() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER sustitucion_rep_z_folio BEFORE INSERT OR UPDATE ON public.sustituciones_rep
 FOR EACH ROW EXECUTE FUNCTION public._sustitucion_rep_folio();
--> statement-breakpoint
-- La factura conserva su UUID. Al buscar un REP, un candidato por cobro en
-- la cuenta indicada. Nunca buscar por folio de REP en cuentas sin identificar.
CREATE OR REPLACE FUNCTION public._mcp_documentos(org_ uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE term text:=trim(args->>'folio'); uid text:=upper(args->>'uuid'); page_ int:=coalesce((args->>'pagina')::int,0);
 ct uuid:=(args->>'cuenta')::uuid; rep text:=trim(args->>'folioRep');
BEGIN
 IF args-ARRAY['cuenta','folio','folioRep','uuid','pagina']<>'{}' OR num_nonnulls(term,uid,rep)<>1
    OR length(term) NOT BETWEEN 1 AND 80 OR uid !~ '^[A-F0-9]{8}(-[A-F0-9]{4}){3}-[A-F0-9]{12}$'
    OR rep !~ '^[A-Za-z]{1,25}-?[1-9][0-9]{0,9}$' OR page_ NOT BETWEEN 0 AND 9999
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF substring(rep,'[0-9]+$')::bigint>2147483647 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 rep:=replace(upper(rep),'-','');
 IF NOT EXISTS(SELECT FROM public.cuentas_bancarias c WHERE c.organization_id=org_
     AND c.id=ct AND c.activa AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'MCP_ACCESO'; END IF;

 RETURN (WITH coincidencias AS MATERIALIZED (
    SELECT p.factura_id,p.id,
      CASE WHEN cuenta.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
       'pago',p.id,'fechaPago',p.fecha_pago,'importePago',p.monto::text,'monedaPago',p.moneda,
       'conciliado',CASE WHEN p.lote_id IS NULL THEN coalesce((public._mcp_rep_banco(p)->>'conciliado')::boolean,false) END,
       'repActual',upper(p.uuid_rep),'folioRep',actual.folio,'estadoRep',p.estado_rep,
       'original',coalesce(upper(s.original::text),upper(p.uuid_rep)),
       'folioOriginal',coalesce(s.folio_original,CASE WHEN s.original IS NULL OR upper(s.original::text)=upper(p.uuid_rep) THEN actual.folio END),
       'sustituto',upper(s.sustituto::text),'folioSustituto',upper(trim(s.serie))||s.folio::text,
       'fase',coalesce(s.fase,'sin_intento'),'timbrado',s.timbrado,'solicitado',s.solicitado,'cerrado',s.cerrado,
       'acuseArchivado',coalesce(s.fase='finalizada' AND s.acuse=org_||'/rep/'||upper(s.original::text)||'-acuse.xml',false),
       'fuenteRep','Registro local · sin fecha de verificación','verificadoRepEl',NULL)
      END AS seguimiento
    FROM public.pagos_factura p
    LEFT JOIN public.pagos_factura_lote l ON l.id=p.lote_id AND l.organization_id=org_ AND l.deleted_at IS NULL
    CROSS JOIN LATERAL (SELECT coalesce(p.cuenta_bancaria_id,l.cuenta_bancaria_id) AS id) cuenta
    CROSS JOIN LATERAL (SELECT upper(trim(p.serie_rep))||p.folio_rep::text AS folio) actual
    LEFT JOIN LATERAL (
      SELECT h.* FROM public.sustituciones_rep h
      WHERE h.organization_id=org_ AND h.pago_id=p.id AND cuenta.id=ct
        AND (h.original=uid::uuid OR h.folio_original=rep
          OR (upper(h.original::text)=upper(p.uuid_rep) AND actual.folio=rep)
          OR (h.fase IN ('emitido','cancelando','rechazada','finalizada')
            AND (h.sustituto=uid::uuid OR upper(trim(h.serie))||h.folio::text=rep)))
      ORDER BY h.creado DESC,h.id DESC LIMIT 1
    ) s ON true
    WHERE (rep IS NOT NULL OR uid IS NOT NULL) AND p.organization_id=org_ AND p.deleted_at IS NULL
      AND (p.lote_id IS NULL OR (l.id IS NOT NULL AND l.cuenta_bancaria_id=ct))
      AND ((cuenta.id=ct AND (upper(p.uuid_rep)=uid OR (p.uuid_rep IS NOT NULL AND actual.folio=rep)
        OR s.id IS NOT NULL))
        -- Compatibilidad de 0254 sólo por UUID directo y sin abrir el historial.
        OR (cuenta.id IS NULL AND p.lote_id IS NULL AND upper(p.uuid_rep)=uid))
 ), cobros AS MATERIALIZED (
    SELECT f.id,f.numero,f.fecha_emision,f.cliente_nombre,f.estado,f.moneda,f.uuid_fiscal,f.metodo_pago,
      f.uuid_estatus_sat,f.uuid_verificado_fecha,f.sustituye_a,f.sustituida_por,f.cliente_id,f.total,
      public._saldo_factura_calc(f.id) AS saldo,p.seguimiento
    FROM public.facturas f LEFT JOIN coincidencias p ON p.factura_id=f.id
    WHERE f.organization_id=org_ AND f.deleted_at IS NULL AND
      (f.numero=term OR upper(f.uuid_fiscal::text)=uid OR p.id IS NOT NULL)
 ), hits AS (
    SELECT 'cobro' AS accion,f.id,f.numero AS folio,f.fecha_emision AS fecha,f.cliente_nombre AS tercero,
      f.estado::text AS estado,f.moneda::text AS moneda,
      CASE WHEN f.estado='Pagada' AND abs(f.saldo)<0.005 THEN 0.00::numeric ELSE f.saldo END AS saldo,
      f.numero AS "folioInterno",NULL::text AS "folioProveedor",f.uuid_fiscal AS uuid,f.metodo_pago::text AS metodo,
      f.uuid_estatus_sat AS "estadoSat",f.uuid_verificado_fecha AS "verificadoEl",f.sustituye_a AS "sustituyeA",
      f.sustituida_por AS "sustituidaPor",f.cliente_id AS "terceroId",f.total::text AS total,f.seguimiento
    FROM cobros f
    UNION ALL
    SELECT 'pago',p.id,coalesce(p.folio_proveedor,p.folio_interno),p.fecha_emision,p.proveedor_nombre,
      p.estado_aprobacion::text,p.moneda::text,v.saldo,p.folio_interno,p.folio_proveedor,p.uuid_fiscal,NULL,
      p.uuid_estatus_sat,p.uuid_verificado_fecha,NULL,NULL,p.proveedor_id,p.total::text,NULL
    FROM public.proveedor_facturas p JOIN public.v_proveedor_facturas_saldo v
      ON v.proveedor_factura_id=p.id AND v.organization_id=org_ WHERE p.organization_id=org_
      AND (p.folio_proveedor=term OR p.folio_interno=term OR upper(p.uuid_fiscal::text)=uid) AND p.deleted_at IS NULL
 ), ranked AS (SELECT *,row_number() OVER(ORDER BY accion,id,seguimiento->>'pago') n FROM hits)
 SELECT jsonb_build_object('documentos',coalesce(jsonb_agg((to_jsonb(r)-'n'-'seguimiento')||coalesce(r.seguimiento,'{}')||
    jsonb_build_object('origen','LibreCarga','saldoDecimal',r.saldo::text,
      'fuenteSat',CASE WHEN r."verificadoEl" IS NULL THEN 'Registro local · sin fecha de verificación'
        ELSE 'Registro local de verificación SAT' END,
      'consultarMetodoEnBoveda',r.accion='pago' AND r.uuid IS NOT NULL) ORDER BY n)
    FILTER(WHERE n BETWEEN page_*20+1 AND page_*20+20),'[]'),'pagina',page_,'total',count(*),
    'ambiguo',count(*)>1,'truncado',count(*)>(page_+1)*20,
    'siguientePagina',CASE WHEN count(*)>(page_+1)*20 THEN page_+1 END,
    'siguientePaso',CASE WHEN count(*)=0 THEN 'consultar_boveda' WHEN count(*)>1 THEN 'verificar_uuid' ELSE 'verificar_aplicaciones' END)
 FROM ranked r);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_documentos(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_consulta(p_org uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 CASE p_datos->>'vista'
   WHEN 'lote_cobro' THEN RETURN public._lote_consultar(p_org,p_datos);
   WHEN 'cobertura' THEN RETURN public._mcp_cobertura_bancaria(p_org,p_datos);
   WHEN 'envios' THEN RETURN public._mcp_envios(p_org,p_datos);
   WHEN 'correccion_cobro' THEN RETURN public._mcp_correccion_cobro(p_org,p_datos);
   WHEN 'resumen_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   WHEN 'detalle_bancario' THEN RETURN public._mcp_detalle_bancario(p_org,p_datos);
   ELSE
     IF p_datos ? 'vista' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     IF p_datos ?| ARRAY['folio','folioRep','uuid'] THEN RETURN public._mcp_documentos(p_org,p_datos); END IF;
     RETURN public._mcp_consulta_0220(p_org,p_datos);
 END CASE;
END $$;
--> statement-breakpoint
-- Fecha y UUID de la versión preparada o del origen vigente. La ventana se
-- calcula DESPUÉS del filtro y mantiene el contrato de 50 + una fila testigo.
CREATE OR REPLACE FUNCTION public._mcp_envios(org_ uuid,args jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE desde date:=(args->>'inicio')::date; hasta date:=(args->>'fin')::date;
 off_ int:=coalesce((args->>'offset')::int,0); conn public.lp_connections; fiscal text:=upper(args->>'uuid');
BEGIN
 IF args-ARRAY['vista','inicio','fin','evento','version','offset','uuid']<>'{}' OR desde IS NULL OR hasta IS NULL
    OR hasta-desde NOT BETWEEN 0 AND 31 OR off_ NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 IF fiscal !~ '^[A-F0-9]{8}(-[A-F0-9]{4}){3}-[A-F0-9]{12}$'
    OR args->>'version' !~ '^[0-9]{1,18}$' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO conn FROM public.lp_connections WHERE org=org_;
 IF NOT FOUND THEN RETURN '{"estado":"sin_conexion","eventos":[],"revisados":0,"siguienteOffset":null}'; END IF;
 RETURN (WITH fechas AS MATERIALIZED (
   -- Reducir la cola usando la misma vista de lp_source. Conservar las aperturas,
   -- los devengos ajustados al corte y las fuentes ausentes o sin fecha para
   -- que lp_source resuelva sus fechas especiales. Nunca usar created_at.
   SELECT s.kind,CASE WHEN s.variant='' THEN '' ELSE s.variant||':' END||s.id::text AS source,s.day
   FROM public.lp_financial_sources s WHERE s.organization_id=org_
 ), candidatos AS MATERIALIZED (
   SELECT q.id,q.kind,q.source,q.version,q.status,q.attempts,q.poliza_id,
     q.payload->>'date' preparada,q.payload->>'uuid' uuid_preparado,q.payload->>'relatedUuid' relacionado_preparado
   FROM public.lp_outbox q LEFT JOIN fechas f ON f.kind=q.kind AND f.source=q.source
   WHERE q.org=org_
     AND (NOT args?'evento' OR q.id=(args->>'evento')::uuid)
     AND (NOT args?'version' OR q.version=(args->>'version')::bigint)
     AND (q.payload->>'date' BETWEEN desde::text AND hasta::text OR f.day BETWEEN desde AND hasta
       OR f.day IS NULL OR q.source LIKE 'opening:%'
       OR (q.kind IN ('accrual_cost','accrual_income') AND conn.cutoff BETWEEN desde AND hasta))
 ), origen AS MATERIALIZED (
   -- Varias versiones del mismo origen comparten una sola evaluación de la fuente.
   SELECT k.kind,k.source,public.lp_source(org_,k.kind,k.source,conn.cutoff) actual
   FROM (SELECT DISTINCT kind,source FROM candidatos) k
 ), window_ AS MATERIALIZED (
   SELECT q.*,o.actual FROM candidatos q JOIN origen o USING(kind,source)
   WHERE (q.preparada BETWEEN desde::text AND hasta::text OR o.actual->>'date' BETWEEN desde::text AND hasta::text)
     AND (fiscal IS NULL OR fiscal IN (upper(o.actual->>'uuid'),upper(o.actual->>'relatedUuid'),
       upper(q.uuid_preparado),upper(q.relacionado_preparado)))
   ORDER BY q.version,q.id LIMIT 51 OFFSET off_
 ), selected AS (
   SELECT * FROM window_ ORDER BY version,id LIMIT 50
 )
 SELECT jsonb_build_object('estado',conn.state,'suspendido',conn.suspended,'contacto',conn.last_contact_at,
    'corteDatos',statement_timestamp(),'revisados',least(50,(SELECT count(*) FROM window_)),'siguienteOffset',CASE WHEN (SELECT count(*) FROM window_)>50 THEN off_+50 END,
    'eventos',coalesce((SELECT jsonb_agg(jsonb_build_object('evento',p.id,'version',p.version::text,'tipo',p.kind,
      'fecha',p.actual->>'date','fechaPreparada',p.preparada,'moneda',p.actual->>'currency',
      'importe',p.actual->>'amount','cola',p.status,'intentos',p.attempts,'polizaAcusada',p.poliza_id,
      'origen',p.actual->>'state','uuid',p.actual->>'uuid','uuidRelacionado',p.actual->>'relatedUuid',
      'uuidPreparado',p.uuid_preparado,'uuidRelacionadoPreparado',p.relacionado_preparado,
      'categoria',p.actual->>'category','validacionPrevista',CASE
        WHEN p.kind='rep' AND p.source LIKE 'supplier:%' THEN 'solo_si_xml_ppd'
        WHEN p.actual->>'category'='banco_sin_aplicacion' THEN 'cotejar_con_libro'
        WHEN p.actual->>'state'='active' THEN 'pendiente_validacion_destino' ELSE 'revisar_origen' END)
      ORDER BY p.version,p.id) FROM selected p),'[]')));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_envios(uuid,jsonb),public._mcp_consulta(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
