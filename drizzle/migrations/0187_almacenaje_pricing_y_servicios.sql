ALTER TABLE public.crm_solicitudes_pricing
  ADD COLUMN IF NOT EXISTS incluye_almacenaje boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS almacenaje_fecha_ingreso date,
  ADD COLUMN IF NOT EXISTS almacenaje_fecha_salida date,
  ADD COLUMN IF NOT EXISTS almacenaje_notas text;

ALTER TABLE public.crm_solicitudes_pricing DROP CONSTRAINT IF EXISTS crm_solicitudes_pricing_servicio_check;
ALTER TABLE public.crm_solicitudes_pricing
  ADD CONSTRAINT crm_solicitudes_pricing_servicio_check
  CHECK (servicio = ANY (ARRAY['Marítimo'::text,'Terrestre'::text,'Aéreo'::text,'Almacenaje'::text])),
  ADD CONSTRAINT crm_solicitudes_pricing_almacenaje_fechas_chk
  CHECK (almacenaje_fecha_ingreso IS NULL OR almacenaje_fecha_salida IS NULL OR almacenaje_fecha_salida >= almacenaje_fecha_ingreso);

ALTER TABLE public.crm_pricing_modos_ejecutivo DROP CONSTRAINT IF EXISTS crm_pricing_modos_ejecutivo_modo_check;
ALTER TABLE public.crm_pricing_modos_ejecutivo
  ADD CONSTRAINT crm_pricing_modos_ejecutivo_modo_check
  CHECK (modo = ANY (ARRAY['Marítimo'::text,'Aéreo'::text,'Terrestre'::text,'Almacenaje'::text]));

ALTER TABLE public.costeo_tarifas
  ADD COLUMN IF NOT EXISTS proveedor_id uuid REFERENCES public.proveedores(id),
  ADD COLUMN IF NOT EXISTS almacenaje_unidad_cobro text,
  ADD COLUMN IF NOT EXISTS almacenaje_periodicidad text;
ALTER TABLE public.costeo_tarifas ALTER COLUMN agente_id DROP NOT NULL;
ALTER TABLE public.costeo_tarifas DROP CONSTRAINT IF EXISTS costeo_tarifas_modo_check;
ALTER TABLE public.costeo_tarifas DROP CONSTRAINT IF EXISTS costeo_tarifas_campos_por_modo;
ALTER TABLE public.costeo_tarifas
  ADD CONSTRAINT costeo_tarifas_modo_check CHECK (modo = ANY (ARRAY['Marítimo'::text,'Aéreo'::text,'Terrestre'::text,'Almacenaje'::text])),
  ADD CONSTRAINT costeo_tarifas_campos_por_modo CHECK (
    ((modo = 'Marítimo'::text) AND agente_id IS NOT NULL AND naviera_id IS NOT NULL AND ruta_id IS NOT NULL AND tipo_contenedor_id IS NOT NULL)
    OR ((modo = 'Aéreo'::text) AND agente_id IS NOT NULL AND aeropuerto_origen IS NOT NULL AND aeropuerto_destino IS NOT NULL AND aeropuerto_origen <> aeropuerto_destino)
    OR ((modo = 'Terrestre'::text) AND agente_id IS NOT NULL AND submodalidad IS NOT NULL AND ((origen_cp IS NOT NULL) OR (NULLIF(btrim(origen_ciudad), '') IS NOT NULL)) AND ((destino_cp IS NOT NULL) OR (NULLIF(btrim(destino_ciudad), '') IS NOT NULL)))
    OR ((modo = 'Almacenaje'::text) AND proveedor_id IS NOT NULL AND almacenaje_unidad_cobro IS NOT NULL AND almacenaje_periodicidad IS NOT NULL)
  ),
  ADD CONSTRAINT costeo_tarifas_almacenaje_campos_chk CHECK (
    (modo = 'Almacenaje'::text AND almacenaje_unidad_cobro = ANY (ARRAY['Tarima'::text,'m²'::text,'m³'::text,'Servicio'::text]) AND almacenaje_periodicidad = ANY (ARRAY['Diaria'::text,'Semanal'::text,'Mensual'::text]))
    OR (modo <> 'Almacenaje'::text AND almacenaje_unidad_cobro IS NULL AND almacenaje_periodicidad IS NULL)
  );
CREATE INDEX IF NOT EXISTS idx_costeo_tarifas_proveedor ON public.costeo_tarifas(proveedor_id);
CREATE INDEX IF NOT EXISTS idx_costeo_tarifas_solicitud_modo ON public.costeo_tarifas(solicitud_pricing_id, modo);

ALTER TABLE public.cotizaciones
  ADD COLUMN IF NOT EXISTS almacenaje_tarifa_id uuid REFERENCES public.costeo_tarifas(id),
  ADD COLUMN IF NOT EXISTS almacenaje_fecha_ingreso date,
  ADD COLUMN IF NOT EXISTS almacenaje_fecha_salida date,
  ADD COLUMN IF NOT EXISTS almacenaje_notas text,
  ADD CONSTRAINT cotizaciones_almacenaje_fechas_chk
  CHECK (almacenaje_fecha_ingreso IS NULL OR almacenaje_fecha_salida IS NULL OR almacenaje_fecha_salida >= almacenaje_fecha_ingreso);
CREATE INDEX IF NOT EXISTS idx_cotizaciones_almacenaje_tarifa ON public.cotizaciones(almacenaje_tarifa_id);

CREATE TABLE public.almacenaje_servicios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  solicitud_pricing_id uuid REFERENCES public.crm_solicitudes_pricing(id),
  cotizacion_id uuid REFERENCES public.cotizaciones(id),
  embarque_id uuid REFERENCES public.embarques(id),
  proveedor_id uuid REFERENCES public.proveedores(id),
  tarifa_id uuid REFERENCES public.costeo_tarifas(id),
  fecha_ingreso_estimada date,
  fecha_salida_estimada date,
  fecha_ingreso_real date,
  fecha_salida_real date,
  unidad_cobro text NOT NULL DEFAULT 'Servicio',
  periodicidad text NOT NULL DEFAULT 'Diaria',
  minimo numeric(14,2) NOT NULL DEFAULT 0,
  notas text,
  cargos_confirmados_at timestamp with time zone,
  cargos_confirmados_por uuid,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone,
  deleted_by uuid,
  CONSTRAINT almacenaje_servicios_origen_chk CHECK (solicitud_pricing_id IS NOT NULL OR cotizacion_id IS NOT NULL OR embarque_id IS NOT NULL),
  CONSTRAINT almacenaje_servicios_estimadas_chk CHECK (fecha_ingreso_estimada IS NULL OR fecha_salida_estimada IS NULL OR fecha_salida_estimada >= fecha_ingreso_estimada),
  CONSTRAINT almacenaje_servicios_reales_chk CHECK (fecha_ingreso_real IS NULL OR fecha_salida_real IS NULL OR fecha_salida_real >= fecha_ingreso_real),
  CONSTRAINT almacenaje_servicios_unidad_chk CHECK (unidad_cobro = ANY (ARRAY['Tarima'::text,'m²'::text,'m³'::text,'Servicio'::text])),
  CONSTRAINT almacenaje_servicios_periodicidad_chk CHECK (periodicidad = ANY (ARRAY['Diaria'::text,'Semanal'::text,'Mensual'::text])),
  CONSTRAINT almacenaje_servicios_minimo_chk CHECK (minimo >= 0)
);
GRANT SELECT ON public.almacenaje_servicios TO authenticated;
GRANT ALL ON public.almacenaje_servicios TO service_role;
ALTER TABLE public.almacenaje_servicios ENABLE ROW LEVEL SECURITY;
CREATE POLICY almacenaje_servicios_staff_leer ON public.almacenaje_servicios FOR SELECT TO authenticated
  USING ((organization_id = (SELECT public.org_scope()) OR (SELECT public.has_role((SELECT auth.uid()),'super_admin'::public.app_role))) AND public.rls_tenant_scope_ok(organization_id));
CREATE UNIQUE INDEX almacenaje_servicios_solicitud_activa ON public.almacenaje_servicios(solicitud_pricing_id) WHERE deleted_at IS NULL AND solicitud_pricing_id IS NOT NULL;
CREATE UNIQUE INDEX almacenaje_servicios_cotizacion_activa ON public.almacenaje_servicios(cotizacion_id) WHERE deleted_at IS NULL AND cotizacion_id IS NOT NULL;
CREATE UNIQUE INDEX almacenaje_servicios_embarque_activo ON public.almacenaje_servicios(embarque_id) WHERE deleted_at IS NULL AND embarque_id IS NOT NULL;
CREATE INDEX idx_almacenaje_servicios_org ON public.almacenaje_servicios(organization_id, created_at DESC);
CREATE INDEX idx_almacenaje_servicios_proveedor ON public.almacenaje_servicios(proveedor_id);
CREATE INDEX idx_almacenaje_servicios_tarifa ON public.almacenaje_servicios(tarifa_id);

CREATE TABLE public.almacenaje_salidas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  servicio_id uuid NOT NULL REFERENCES public.almacenaje_servicios(id),
  cliente_id uuid NOT NULL REFERENCES public.clientes(id),
  fecha_solicitada date NOT NULL,
  comentario text,
  estado text NOT NULL DEFAULT 'solicitada',
  solicitado_por uuid NOT NULL,
  solicitado_at timestamp with time zone NOT NULL DEFAULT now(),
  resuelto_por uuid,
  resuelto_at timestamp with time zone,
  motivo_rechazo text,
  request_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT almacenaje_salidas_estado_chk CHECK (estado = ANY (ARRAY['solicitada'::text,'confirmada'::text,'rechazada'::text,'cancelada'::text])),
  CONSTRAINT almacenaje_salidas_request_unico UNIQUE(request_id)
);
GRANT SELECT ON public.almacenaje_salidas TO authenticated;
GRANT ALL ON public.almacenaje_salidas TO service_role;
ALTER TABLE public.almacenaje_salidas ENABLE ROW LEVEL SECURITY;
CREATE POLICY almacenaje_salidas_staff_leer ON public.almacenaje_salidas FOR SELECT TO authenticated
  USING ((organization_id = (SELECT public.org_scope()) OR (SELECT public.has_role((SELECT auth.uid()),'super_admin'::public.app_role))) AND public.rls_tenant_scope_ok(organization_id));
CREATE UNIQUE INDEX almacenaje_salida_abierta ON public.almacenaje_salidas(servicio_id) WHERE estado = 'solicitada';
CREATE INDEX idx_almacenaje_salidas_servicio ON public.almacenaje_salidas(servicio_id, created_at DESC);
CREATE INDEX idx_almacenaje_salidas_cliente ON public.almacenaje_salidas(cliente_id, created_at DESC);
CREATE INDEX idx_almacenaje_salidas_org ON public.almacenaje_salidas(organization_id, estado, created_at DESC);

CREATE OR REPLACE FUNCTION public._almacenaje_sync_solicitud() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NEW.servicio = 'Almacenaje' OR NEW.incluye_almacenaje THEN
    SELECT id INTO v_id FROM public.almacenaje_servicios
      WHERE solicitud_pricing_id = NEW.id AND deleted_at IS NULL FOR UPDATE;
    IF v_id IS NULL THEN
      INSERT INTO public.almacenaje_servicios (organization_id,solicitud_pricing_id,fecha_ingreso_estimada,fecha_salida_estimada,notas,created_by)
      VALUES (NEW.organization_id,NEW.id,NEW.almacenaje_fecha_ingreso,NEW.almacenaje_fecha_salida,NEW.almacenaje_notas,auth.uid());
    ELSE
      UPDATE public.almacenaje_servicios SET fecha_ingreso_estimada=NEW.almacenaje_fecha_ingreso,
        fecha_salida_estimada=NEW.almacenaje_fecha_salida,notas=NEW.almacenaje_notas,updated_at=now()
      WHERE id=v_id;
    END IF;
  ELSE
    UPDATE public.almacenaje_servicios SET deleted_at=now(),deleted_by=auth.uid(),updated_at=now()
      WHERE solicitud_pricing_id=NEW.id AND deleted_at IS NULL AND cotizacion_id IS NULL AND embarque_id IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._almacenaje_sync_solicitud() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public._almacenaje_sync_solicitud() TO service_role;
CREATE TRIGGER trg_almacenaje_sync_solicitud AFTER INSERT OR UPDATE OF servicio,incluye_almacenaje,almacenaje_fecha_ingreso,almacenaje_fecha_salida,almacenaje_notas ON public.crm_solicitudes_pricing
FOR EACH ROW EXECUTE FUNCTION public._almacenaje_sync_solicitud();

CREATE OR REPLACE FUNCTION public._almacenaje_sync_cotizacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v record; v_id uuid;
BEGIN
  IF NEW.almacenaje_tarifa_id IS NOT NULL THEN
    SELECT t.proveedor_id,t.almacenaje_unidad_cobro,t.almacenaje_periodicidad,COALESCE(t.minimo,0) AS minimo
      INTO v FROM public.costeo_tarifas t
     WHERE t.id=NEW.almacenaje_tarifa_id AND t.organization_id=NEW.organization_id AND t.modo='Almacenaje';
    IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_TARIFA_INVALIDA' USING ERRCODE='22023'; END IF;
  END IF;
  IF NEW.modo = 'Almacenaje' OR NEW.almacenaje_tarifa_id IS NOT NULL OR NEW.pricing_solicitud_id IS NOT NULL THEN
    SELECT id INTO v_id FROM public.almacenaje_servicios
      WHERE (cotizacion_id=NEW.id OR (NEW.pricing_solicitud_id IS NOT NULL AND solicitud_pricing_id=NEW.pricing_solicitud_id))
        AND deleted_at IS NULL ORDER BY created_at LIMIT 1 FOR UPDATE;
    IF v_id IS NULL AND (NEW.modo='Almacenaje' OR NEW.almacenaje_tarifa_id IS NOT NULL) THEN
      INSERT INTO public.almacenaje_servicios (organization_id,solicitud_pricing_id,cotizacion_id,proveedor_id,tarifa_id,
        fecha_ingreso_estimada,fecha_salida_estimada,unidad_cobro,periodicidad,minimo,notas,created_by)
      VALUES (NEW.organization_id,NEW.pricing_solicitud_id,NEW.id,v.proveedor_id,NEW.almacenaje_tarifa_id,
        NEW.almacenaje_fecha_ingreso,NEW.almacenaje_fecha_salida,COALESCE(v.almacenaje_unidad_cobro,'Servicio'),
        COALESCE(v.almacenaje_periodicidad,'Diaria'),COALESCE(v.minimo,0),NEW.almacenaje_notas,auth.uid());
    ELSIF v_id IS NOT NULL THEN
      UPDATE public.almacenaje_servicios SET cotizacion_id=NEW.id,
        proveedor_id=COALESCE(v.proveedor_id,proveedor_id),tarifa_id=COALESCE(NEW.almacenaje_tarifa_id,tarifa_id),
        fecha_ingreso_estimada=COALESCE(NEW.almacenaje_fecha_ingreso,fecha_ingreso_estimada),
        fecha_salida_estimada=COALESCE(NEW.almacenaje_fecha_salida,fecha_salida_estimada),
        unidad_cobro=COALESCE(v.almacenaje_unidad_cobro,unidad_cobro),periodicidad=COALESCE(v.almacenaje_periodicidad,periodicidad),
        minimo=COALESCE(v.minimo,minimo),notas=COALESCE(NEW.almacenaje_notas,notas),updated_at=now()
      WHERE id=v_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._almacenaje_sync_cotizacion() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public._almacenaje_sync_cotizacion() TO service_role;
CREATE TRIGGER trg_almacenaje_sync_cotizacion AFTER INSERT OR UPDATE OF pricing_solicitud_id,almacenaje_tarifa_id,almacenaje_fecha_ingreso,almacenaje_fecha_salida,almacenaje_notas ON public.cotizaciones
FOR EACH ROW EXECUTE FUNCTION public._almacenaje_sync_cotizacion();

CREATE OR REPLACE FUNCTION public._almacenaje_vincular_embarque() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.cotizacion_id IS NOT NULL THEN
    UPDATE public.almacenaje_servicios SET embarque_id=NEW.id,updated_at=now()
      WHERE cotizacion_id=NEW.cotizacion_id AND deleted_at IS NULL AND organization_id=NEW.organization_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._almacenaje_vincular_embarque() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public._almacenaje_vincular_embarque() TO service_role;
CREATE TRIGGER trg_almacenaje_vincular_embarque AFTER INSERT OR UPDATE OF cotizacion_id ON public.embarques
FOR EACH ROW EXECUTE FUNCTION public._almacenaje_vincular_embarque();

CREATE OR REPLACE FUNCTION public.crm_pricing_set_modos_ejecutivo(p_user_id uuid, p_modos text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid := public.org_scope();
BEGIN
  IF v_org IS NULL OR NOT public._crm_pricing_es_gerente_ops(v_org) THEN RAISE EXCEPTION 'LC_PRICING_SOLO_GERENTE_OPS' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM organization_members WHERE organization_id=v_org AND user_id=p_user_id AND role IN ('ejecutivo_pricing','gerente_operaciones')) THEN
    RAISE EXCEPTION 'LC_PRICING_NO_ES_EJECUTIVO' USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(p_modos,'{}')) m WHERE m NOT IN ('Marítimo','Aéreo','Terrestre','Almacenaje')) THEN
    RAISE EXCEPTION 'LC_PRICING_MODO_INVALIDO' USING ERRCODE='P0001';
  END IF;
  DELETE FROM crm_pricing_modos_ejecutivo WHERE organization_id=v_org AND user_id=p_user_id AND modo <> ALL (coalesce(p_modos,'{}'));
  INSERT INTO crm_pricing_modos_ejecutivo (organization_id,user_id,modo)
  SELECT DISTINCT v_org,p_user_id,m FROM unnest(coalesce(p_modos,'{}')) m ON CONFLICT (organization_id,user_id,modo) DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public._crm_pricing_horas_modo(p_complejidad text,p_servicio text) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN p_complejidad='baja' THEN NULL
    WHEN p_servicio='Aéreo' THEN CASE WHEN p_complejidad='alta' THEN 24 ELSE 12 END
    WHEN p_servicio IN ('Terrestre','Almacenaje') THEN CASE WHEN p_complejidad='alta' THEN 48 ELSE 24 END
    ELSE CASE WHEN p_complejidad='alta' THEN 48 ELSE 36 END END
$$;

CREATE OR REPLACE FUNCTION public.crm_responder_solicitud_pricing(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v record; v_transporte boolean; v_almacen boolean;
BEGIN
  SELECT * INTO v FROM public.crm_solicitudes_pricing WHERE id=p_id AND deleted_at IS NULL FOR UPDATE;
  IF v.id IS NULL OR v.organization_id IS DISTINCT FROM public.org_scope() THEN RAISE EXCEPTION 'LC_PRICING_NO_ENCONTRADA' USING ERRCODE='P0001'; END IF;
  IF NOT public._crm_es_pricing(v.organization_id) THEN RAISE EXCEPTION 'LC_PRICING_SIN_PERMISO' USING ERRCODE='42501'; END IF;
  IF v.estado='respondida' THEN RETURN jsonb_build_object('id',v.id,'ya_respondida',true); END IF;
  IF v.estado NOT IN ('enviada','asignada','en_proceso','info_requerida') THEN RAISE EXCEPTION 'LC_PRICING_ESTADO_INVALIDO' USING ERRCODE='P0001'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.costeo_tarifas WHERE solicitud_pricing_id=p_id AND modo<>'Almacenaje')
    OR EXISTS(SELECT 1 FROM public.crm_pricing_opciones WHERE solicitud_id=p_id) INTO v_transporte;
  SELECT EXISTS(SELECT 1 FROM public.costeo_tarifas WHERE solicitud_pricing_id=p_id AND modo='Almacenaje') INTO v_almacen;
  IF (v.servicio='Almacenaje' AND NOT v_almacen)
     OR (v.servicio<>'Almacenaje' AND NOT v_transporte AND NOT v_almacen)
     OR (v.incluye_almacenaje AND (NOT v_transporte OR NOT v_almacen)) THEN
    RAISE EXCEPTION 'LC_PRICING_SIN_OPCIONES' USING ERRCODE='P0001';
  END IF;
  PERFORM set_config('lc.pricing_rpc','1',true);
  UPDATE public.crm_solicitudes_pricing SET estado='respondida',respondida_at=now() WHERE id=p_id;
  PERFORM set_config('lc.pricing_rpc','',true);
  INSERT INTO public.notificaciones_internas (organization_id,usuario_id,tipo,titulo,mensaje,enlace,entidad_tipo,entidad_id)
  VALUES (v.organization_id,v.solicitante_id,'crm_pricing_respuesta','Pricing respondió '||v.folio,
    'Ya hay opciones de tarifa para '||coalesce(v.cliente,'tu solicitud'),'/crm/oportunidades/'||v.oportunidad_id,'crm_solicitud_pricing',v.id);
  RETURN jsonb_build_object('id',v.id,'ya_respondida',false);
END $$;
REVOKE ALL ON FUNCTION public.crm_responder_solicitud_pricing(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_responder_solicitud_pricing(uuid) TO authenticated,service_role;