-- Seguimiento de la corrección. No modifica los movimientos ni la cola de entrega.
-- Cada paso usa la misma bitácora que los acuses, con una proyección privada para el responsable.
CREATE TABLE public.lp_exception_steps (
  history_id bigint PRIMARY KEY REFERENCES public.lp_history(id) ON DELETE CASCADE,
  org uuid NOT NULL,
  event_id uuid NOT NULL,
  owner_id uuid,
  stage text NOT NULL CHECK(stage IN ('open','working','verify')),
  observed_status text NOT NULL,
  CHECK(owner_id IS NOT NULL OR stage='open')
);
--> statement-breakpoint
ALTER TABLE public.lp_exception_steps ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.lp_exception_steps FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE INDEX lp_exception_event_steps ON public.lp_exception_steps(org,event_id,history_id DESC);
--> statement-breakpoint
CREATE INDEX lp_exception_event_history ON public.lp_history(org,event_id,id DESC) WHERE event_id IS NOT NULL;
--> statement-breakpoint
-- Un acuse nuevo puede conservar el estado y cambiar el diagnóstico. La secuencia
-- crece sólo al recibir un cambio real, por lo que un reintento no duplica historial.
CREATE OR REPLACE FUNCTION public.lp_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='lp_connections' THEN
    IF TG_OP='INSERT' OR NEW.state IS DISTINCT FROM OLD.state THEN
      INSERT INTO public.lp_history(org,action,actor,reason) VALUES (NEW.org,NEW.state,NEW.modified_by,
        CASE WHEN NEW.state='revoked' AND NEW.modified_by IS NULL THEN 'Revocación remota desde LibrePaq' END);
    END IF;
  ELSIF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.seq>OLD.seq THEN
    INSERT INTO public.lp_history(org,event_id,action,reason) VALUES(NEW.org,NEW.id,NEW.status,NEW.reason);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Replica default_user_org_id para usuarios de cliente. La API se invoca con el
-- JWT del servidor y no se debe suplantar auth.uid() para evaluar al responsable.
CREATE FUNCTION public.lp_exception_roster(p_org uuid)
RETURNS TABLE(id uuid,name text,role text,manager boolean)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT m.user_id,left(coalesce(nullif(trim(u.raw_user_meta_data->>'nombre'),''),
    nullif(trim(u.raw_user_meta_data->>'full_name'),''),nullif(trim(u.raw_user_meta_data->>'name'),''),
    'Usuario · '||left(m.user_id::text,8)),90),m.role::text,m.role IN ('admin','admin_org','contador')
  FROM public.organization_members m JOIN auth.users u ON u.id=m.user_id
  WHERE m.organization_id=p_org AND u.deleted_at IS NULL AND coalesce(u.banned_until<=now(),true)
    AND NOT EXISTS (SELECT FROM public.user_roles b WHERE b.user_id=m.user_id AND b.role='super_admin')
    AND (m.role IN ('admin','admin_org','contador') OR
      m.role IN ('operador','gerente_operaciones','coordinador_logistico')
        AND public.has_any_role(m.user_id,ARRAY['viewer']::public.app_role[]))
    AND p_org=(SELECT z.organization_id FROM public.organization_members z
      JOIN public.organizations o ON o.id=z.organization_id WHERE z.user_id=m.user_id
      ORDER BY (EXISTS (SELECT FROM public.embarques e WHERE e.organization_id=z.organization_id)
          OR EXISTS (SELECT FROM public.cotizaciones c WHERE c.organization_id=z.organization_id)) DESC,
        coalesce(o.nombre,'') ILIKE '%demo%',z.created_at,z.organization_id LIMIT 1)
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_exception_manager(p_org uuid,p_actor uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE manages boolean;
BEGIN
  SELECT r.manager INTO manages FROM public.lp_exception_roster(p_org) r
    JOIN public.lp_connections l ON l.org=p_org AND l.state IN ('paused','active') AND l.company IS NOT NULL
    JOIN public.organizations o ON o.id=l.org AND o.activo
    JOIN public.configuracion c ON c.organization_id=l.org AND c.categoria='empresa' AND c.clave='rfc'
    WHERE r.id=p_actor AND l.rfc=upper(trim(c.valor#>>'{}')) AND l.rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$';
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
  RETURN manages;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.lp_exception_area(p_kind text,p_cause text,p_ship uuid) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT CASE
    WHEN p_cause ~* '(equivalencias?([ :.,]|$)|LC_(MAPPING|ACCOUNT|ACCRUAL_ACCOUNT|BANK_ACCOUNT))' THEN 'contabilidad'
    WHEN p_kind IN ('purchase','purchase_credit') AND p_ship IS NOT NULL AND p_cause ~* 'pdf' THEN 'operaciones'
    WHEN p_kind IN ('sale','sale_credit','rep') THEN 'ventas'
    WHEN p_kind IN ('purchase','purchase_credit') THEN 'compras'
    WHEN p_kind IN ('receipt','payment','advance','advance_refund','advance_apply','adjustment','transfer') THEN 'tesoreria'
    WHEN p_kind IN ('accrual_income','accrual_cost','insurance') THEN 'operaciones'
    WHEN p_kind IN ('commission','commission_payment') THEN 'comisiones'
    ELSE 'contabilidad' END
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_exception_hint(p_kind text,p_status text,p_reason text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT CASE
    WHEN p_status IN ('queued','retry','sending') OR p_reason IN ('LC_SOURCE_OR_NETWORK','LC_ACK_INVALID','LC_UNAVAILABLE')
      THEN 'Comprueba la conexión y el último acuse antes de reintentar la entrega.'
    WHEN p_reason ~* '(equivalencias?([ :.,]|$)|LC_(MAPPING|ACCOUNT|ACCRUAL_ACCOUNT|BANK_ACCOUNT))'
      THEN 'Configura la equivalencia contable en LibrePaq y vuelve a revisar la propuesta.'
    WHEN p_reason ~* 'pdf' THEN 'Verifica que el PDF original siga disponible en la factura del proveedor.'
    WHEN p_kind='rep' THEN 'Coteja el pago y la parcialidad con los CFDI vigentes y el complemento en la Bóveda.'
    WHEN p_kind IN ('purchase','purchase_credit') THEN 'Verifica el proveedor, la factura, su soporte y la equivalencia del gasto.'
    WHEN p_kind IN ('sale','sale_credit') THEN 'Coteja el CFDI emitido y la distribución del ingreso por embarque.'
    WHEN p_kind IN ('commission','commission_payment') THEN 'Revisa beneficiario, devengo, liquidación y pago de la comisión.'
    WHEN p_kind IN ('accrual_income','accrual_cost') THEN 'Revisa el concepto del expediente, su soporte y las facturas asociadas.'
    WHEN p_kind='insurance' THEN 'Revisa la póliza de seguro del expediente y el respaldo de la prima.'
    WHEN p_kind='transfer' THEN 'Comprueba ambas cuentas bancarias, el tipo de cambio y la comisión.'
    ELSE 'Coteja la transferencia, la moneda y su aplicación en la cartera correspondiente.' END
$$;
--> statement-breakpoint
-- Una lectura retrata el estado vigente. El cierre se deduce de un acuse real o
-- de una nueva versión. No hay acción manual para marcar como resuelto.
CREATE FUNCTION public.lp_exception_rows(p_org uuid,p_actor uuid,p_manage boolean,p_event uuid,p_closed boolean)
RETURNS TABLE(id uuid,kind text,source text,version bigint,status text,reason text,reference text,
  day text,area text,suggestion text,stage text,owner_id uuid,owner_name text,revision integer,
  created_at timestamptz,updated_at timestamptz,shipment_id uuid)
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH members AS MATERIALIZED (SELECT * FROM public.lp_exception_roster(p_org)),
  considered AS (
    SELECT q.id,q.kind,q.source,q.version,q.status,q.created_at,q.payload,
      nullif(concat_ws(' · ',nullif(trim(q.reason),''),nullif(trim(q.payload->>'issue'),'')),'') AS cause,
      public.lp_exception_area(q.kind,concat_ws(' ',q.reason,q.payload->>'issue'),e.id) AS area,
      e.id AS shipment_id,e.expediente,
      (q.status IN ('blocked','failed','rejected','retry')
       OR q.status='pending' AND (q.payload->>'state'='pending' OR nullif(trim(q.payload->>'issue'),'') IS NOT NULL
         OR nullif(trim(q.reason),'') IS NOT NULL)
       OR q.status IN ('sending','queued') AND l.state='active' AND NOT l.suspended AND NOT l.remote_suspended
         AND q.next_attempt<now()-interval '15 minutes' AND (l.history_month IS NULL OR q.history_month=l.history_month))
      AND NOT EXISTS (SELECT FROM public.lp_outbox next WHERE next.org=q.org AND next.kind=q.kind
         AND next.source=q.source AND next.version>q.version) AS actionable
    FROM public.lp_outbox q JOIN public.lp_connections l ON l.org=q.org
    LEFT JOIN LATERAL (
      SELECT min(a->>'shipmentId') AS shipment FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(q.payload->'allocations')='array' THEN q.payload->'allocations' ELSE '[]'::jsonb END) a
      HAVING count(DISTINCT a->>'shipmentId')=1 AND count(*)=count(a->>'shipmentId')
    ) s ON true
    LEFT JOIN public.embarques e ON e.id=CASE WHEN s.shipment ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      THEN s.shipment::uuid END AND e.organization_id=p_org AND e.deleted_at IS NULL
    WHERE q.org=p_org AND (p_event IS NULL OR q.id=p_event)
  ), selected AS (
    SELECT c.*,h.last_id,h.changes,h.last_time,w.history_id,w.stage,w.owner_id
    FROM considered c
    LEFT JOIN LATERAL (SELECT s.* FROM public.lp_exception_steps s WHERE s.org=p_org AND s.event_id=c.id
      ORDER BY s.history_id DESC LIMIT 1) w ON true
    JOIN LATERAL (SELECT max(x.id) last_id,count(*)::int changes,max(x.created_at) last_time,
      bool_or(x.action IN ('blocked','failed','rejected','retry') OR x.action='pending'
        AND (nullif(x.reason,'') IS NOT NULL OR c.payload->>'state'='pending' OR c.payload->>'issue' IS NOT NULL)) previous
      FROM public.lp_history x WHERE x.org=p_org AND x.event_id=c.id) h ON true
    WHERE CASE WHEN p_closed THEN p_manage AND c.actionable IS NOT TRUE AND (w.history_id IS NOT NULL OR h.previous)
      ELSE c.actionable AND (p_manage OR c.area='operaciones' AND w.owner_id=p_actor) END
  )
  SELECT c.id,c.kind,CASE WHEN p_manage THEN c.source END,c.version,c.status,
    CASE WHEN p_manage THEN left(c.cause,350) END,
    CASE WHEN p_manage THEN left(coalesce(nullif(c.payload->>'reference',''),c.source),150) ELSE c.expediente::text END,
    CASE WHEN p_manage THEN c.payload->>'date' END,c.area,
    CASE WHEN p_manage THEN public.lp_exception_hint(c.kind,c.status,c.cause)
      WHEN c.kind IN ('purchase','purchase_credit') THEN 'Verifica el PDF de la compra en el expediente y avisa a contabilidad.'
      ELSE 'Verifica el expediente y sus soportes. Avisa a contabilidad cuando estén listos.' END,
    CASE WHEN p_closed THEN 'closed' WHEN m.id IS NULL OR c.history_id IS DISTINCT FROM c.last_id THEN 'open' ELSE c.stage END,
    m.id,m.name,c.changes,c.created_at,coalesce(c.last_time,c.created_at),c.shipment_id
  FROM selected c
  LEFT JOIN members m ON m.id=c.owner_id AND (m.manager OR c.area='operaciones' AND c.shipment_id IS NOT NULL)
  WHERE p_manage OR m.id=p_actor AND c.shipment_id IS NOT NULL
$$;
--> statement-breakpoint
CREATE FUNCTION public.lp_exceptions(p_org uuid,p_actor uuid,p_query jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  manages boolean:=public.lp_exception_manager(p_org,p_actor);
  pg integer;
  area_filter text:=coalesce(nullif(p_query->>'area',''),'all');
  status_filter text:=coalesce(nullif(p_query->>'status',''),'all');
  stage_filter text:=coalesce(nullif(p_query->>'stage',''),'all');
  owner_filter text:=coalesce(nullif(p_query->>'owner',''),'all');
  search_term text:=lower(trim(coalesce(p_query->>'search','')));
  event_filter uuid;
  answer jsonb;
BEGIN
  IF jsonb_typeof(p_query) IS DISTINCT FROM 'object' OR coalesce(p_query->>'page','0') !~ '^[0-9]{1,6}$'
    OR area_filter NOT IN ('all','ventas','compras','operaciones','comisiones','tesoreria','contabilidad')
    OR status_filter NOT IN ('all','failed','blocked','rejected','retry','pending','queued','sending','approved','linked','superseded')
    OR stage_filter NOT IN ('all','open','working','verify','closed')
    OR (owner_filter NOT IN ('all','none','mine') AND owner_filter !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    OR length(search_term)>150 THEN RAISE EXCEPTION 'LC_EXCEPTION_INVALID'; END IF;
  pg:=coalesce((p_query->>'page')::integer,0);
  event_filter:=nullif(p_query->>'eventId','')::uuid;
  WITH filtered AS MATERIALIZED (
    SELECT r.* FROM public.lp_exception_rows(p_org,p_actor,manages,event_filter,stage_filter='closed') r
    WHERE (area_filter='all' OR r.area=area_filter) AND (status_filter='all' OR r.status=status_filter)
      AND (stage_filter='all' OR r.stage=stage_filter)
      AND (owner_filter='all' OR owner_filter='mine' AND r.owner_id=p_actor OR owner_filter='none' AND r.owner_id IS NULL
        OR r.owner_id::text=lower(owner_filter))
      AND (search_term='' OR position(search_term IN lower(concat_ws(' ',r.reference,r.id,r.kind,r.source,r.reason,r.owner_name)))>0)
  ), page_rows AS (
    SELECT * FROM filtered ORDER BY version DESC LIMIT 25 OFFSET pg*25
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),'page',pg,'pageSize',25,'userId',p_actor,
    'canManage',manages,'owners',CASE WHEN manages THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',m.id,'name',m.name,'role',m.role) ORDER BY m.name,m.id) FROM public.lp_exception_roster(p_org) m),'[]'::jsonb)
      ELSE '[]'::jsonb END,
    'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',r.id,'kind',r.kind,'source',r.source,'version',r.version,'status',r.status,'reason',r.reason,
      'reference',r.reference,'date',r.day,'area',r.area,'suggestion',r.suggestion,'stage',r.stage,
      'ownerId',r.owner_id,'ownerName',r.owner_name,'revision',r.revision,'createdAt',r.created_at,
      'updatedAt',r.updated_at,'shipmentId',r.shipment_id) ORDER BY r.version DESC) FROM page_rows r),'[]'::jsonb))
    INTO answer;
  RETURN answer;
EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'LC_EXCEPTION_INVALID';
END $$;
--> statement-breakpoint
CREATE FUNCTION public.lp_exception_action(p_org uuid,p_actor uuid,p_event uuid,p_revision integer,
  p_action text,p_owner uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  manages boolean:=public.lp_exception_manager(p_org,p_actor);
  item record;
  next_stage text;
  assignee uuid;
  history_key bigint;
BEGIN
  IF p_revision IS NULL OR p_revision<0 OR p_event IS NULL OR p_action IS NULL
    OR p_action NOT IN ('assign','take','unassign','work','verify','reopen')
    OR (p_action='assign') IS DISTINCT FROM (p_owner IS NOT NULL)
    THEN RAISE EXCEPTION 'LC_EXCEPTION_INVALID'; END IF;
  IF NOT manages AND p_action IN ('assign','take','unassign') THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
  -- La creación de nuevas versiones usa el mismo candado. Sólo leemos la fila
  -- de la cola, evitando que un acuse cambie su estado a mitad de la decisión.
  SELECT kind,source INTO item FROM public.lp_outbox WHERE org=p_org AND id=p_event;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.kind||':'||item.source,0));
  PERFORM 1 FROM public.lp_outbox WHERE org=p_org AND id=p_event FOR SHARE;
  manages:=public.lp_exception_manager(p_org,p_actor);
  SELECT * INTO item FROM public.lp_exception_rows(p_org,p_actor,manages,p_event,false);
  IF NOT FOUND THEN
    IF NOT manages THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
    RAISE EXCEPTION 'LC_EXCEPTION_CLOSED';
  END IF;
  IF p_revision<>item.revision THEN RAISE EXCEPTION 'LC_EXCEPTION_STALE'; END IF;
  assignee:=item.owner_id;
  IF p_action IN ('assign','take','unassign') THEN
    IF NOT manages THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
    assignee:=CASE p_action WHEN 'take' THEN p_actor WHEN 'assign' THEN p_owner END;
    IF assignee IS NOT DISTINCT FROM item.owner_id THEN RAISE EXCEPTION 'LC_EXCEPTION_INVALID'; END IF;
    IF assignee IS NOT NULL AND NOT EXISTS (SELECT FROM public.lp_exception_roster(p_org) m
      WHERE m.id=assignee AND (m.manager OR item.area='operaciones' AND item.shipment_id IS NOT NULL))
      THEN RAISE EXCEPTION 'LC_EXCEPTION_OWNER'; END IF;
    next_stage:='open';
  ELSE
    IF assignee IS NULL THEN RAISE EXCEPTION 'LC_EXCEPTION_OWNER'; END IF;
    next_stage:=CASE WHEN p_action='work' AND item.stage='open' THEN 'working'
      WHEN p_action='verify' AND item.stage='working' THEN 'verify'
      WHEN p_action='reopen' AND item.stage='verify' THEN 'working' END;
    IF next_stage IS NULL THEN RAISE EXCEPTION 'LC_EXCEPTION_INVALID'; END IF;
  END IF;
  INSERT INTO public.lp_history(org,event_id,action,actor) VALUES(p_org,p_event,'exception_'||p_action,p_actor)
    RETURNING id INTO history_key;
  INSERT INTO public.lp_exception_steps(history_id,org,event_id,owner_id,stage,observed_status)
    VALUES(history_key,p_org,p_event,assignee,next_stage,item.status);
  PERFORM public.registrar_bitacora('librepaq','exception_'||p_action,p_event,'Seguimiento de excepción',
    jsonb_build_object('stage',next_stage,'ownerId',assignee,'revision',item.revision+1),p_org,p_actor);
  RETURN jsonb_build_object('id',p_event,'revision',item.revision+1,'stage',next_stage,'ownerId',assignee);
END $$;
--> statement-breakpoint
-- Incluye los acuses y cambios de responsable de todas las versiones de la misma fuente.
CREATE FUNCTION public.lp_exception_history(p_org uuid,p_actor uuid,p_event uuid,p_page integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  answer jsonb;
  item record;
BEGIN
  IF NOT public.lp_exception_manager(p_org,p_actor) THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
  IF p_page IS NULL OR p_page NOT BETWEEN 0 AND 999999 THEN RAISE EXCEPTION 'LC_EXCEPTION_INVALID'; END IF;
  SELECT kind,source INTO item FROM public.lp_outbox WHERE org=p_org AND id=p_event;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_FORBIDDEN'; END IF;
  WITH people AS MATERIALIZED (SELECT * FROM public.lp_exception_roster(p_org)),
  history AS MATERIALIZED (
    SELECT h.id,h.event_id,h.action,h.created_at,h.actor,q.version,s.owner_id,s.stage,s.observed_status,
      row_number() OVER(PARTITION BY h.event_id ORDER BY h.id) AS revision
    FROM public.lp_outbox q JOIN public.lp_history h ON h.org=q.org AND h.event_id=q.id
    LEFT JOIN public.lp_exception_steps s ON s.org=h.org AND s.event_id=h.event_id AND s.history_id=h.id
    WHERE q.org=p_org AND q.kind=item.kind AND q.source=item.source
  ), selected AS (SELECT * FROM history ORDER BY id DESC LIMIT 25 OFFSET p_page*25)
  SELECT jsonb_build_object('total',(SELECT count(*) FROM history),'page',p_page,'pageSize',25,
    'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('eventId',h.event_id,'version',h.version,
      'action',CASE WHEN h.stage IS NULL THEN h.action ELSE substr(h.action,11) END,
      'status',coalesce(h.observed_status,h.action),'stage',coalesce(h.stage,
        CASE WHEN h.action IN ('approved','linked','superseded') THEN 'closed' ELSE 'open' END),
      'ownerId',h.owner_id,'ownerName',o.name,'actorId',h.actor,'actorName',a.name,
      'createdAt',h.created_at,'revision',h.revision) ORDER BY h.id DESC)
      FROM selected h LEFT JOIN people o ON o.id=h.owner_id LEFT JOIN people a ON a.id=h.actor),'[]'::jsonb))
    INTO answer;
  RETURN answer;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_exception_roster(uuid),public.lp_exception_manager(uuid,uuid),
  public.lp_exception_area(text,text,uuid),public.lp_exception_hint(text,text,text),
  public.lp_exception_rows(uuid,uuid,boolean,uuid,boolean),public.lp_exceptions(uuid,uuid,jsonb),
  public.lp_exception_action(uuid,uuid,uuid,integer,text,uuid),public.lp_exception_history(uuid,uuid,uuid,integer)
  FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_exceptions(uuid,uuid,jsonb),public.lp_exception_action(uuid,uuid,uuid,integer,text,uuid),
  public.lp_exception_history(uuid,uuid,uuid,integer) TO service_role;
--> statement-breakpoint
NOTIFY pgrst,'reload schema';
