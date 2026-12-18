ALTER TABLE public.crm_solicitudes_pricing ADD COLUMN IF NOT EXISTS almacenaje_cantidad numeric(14,3);
ALTER TABLE public.cotizaciones ADD COLUMN IF NOT EXISTS almacenaje_cantidad numeric(14,3);
ALTER TABLE public.almacenaje_servicios
  ADD COLUMN IF NOT EXISTS cantidad_unidades numeric(14,3) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ingreso_request_id uuid,
  ADD COLUMN IF NOT EXISTS cargos_request_id uuid;
ALTER TABLE public.almacenaje_servicios
  ADD CONSTRAINT almacenaje_servicios_cantidad_chk CHECK (cantidad_unidades > 0),
  ADD CONSTRAINT almacenaje_servicios_ingreso_request_unico UNIQUE(ingreso_request_id),
  ADD CONSTRAINT almacenaje_servicios_cargos_request_unico UNIQUE(cargos_request_id);
ALTER TABLE public.crm_solicitudes_pricing
  ADD CONSTRAINT crm_solicitudes_pricing_almacenaje_cantidad_chk CHECK (almacenaje_cantidad IS NULL OR almacenaje_cantidad > 0);
ALTER TABLE public.cotizaciones
  ADD CONSTRAINT cotizaciones_almacenaje_cantidad_chk CHECK (almacenaje_cantidad IS NULL OR almacenaje_cantidad > 0);

CREATE OR REPLACE FUNCTION public._almacenaje_sync_solicitud() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NEW.servicio='Almacenaje' OR NEW.incluye_almacenaje THEN
    SELECT id INTO v_id FROM public.almacenaje_servicios WHERE solicitud_pricing_id=NEW.id AND deleted_at IS NULL FOR UPDATE;
    IF v_id IS NULL THEN
      INSERT INTO public.almacenaje_servicios (organization_id,solicitud_pricing_id,fecha_ingreso_estimada,fecha_salida_estimada,cantidad_unidades,notas,created_by)
      VALUES (NEW.organization_id,NEW.id,NEW.almacenaje_fecha_ingreso,NEW.almacenaje_fecha_salida,COALESCE(NEW.almacenaje_cantidad,1),NEW.almacenaje_notas,auth.uid());
    ELSE
      UPDATE public.almacenaje_servicios SET fecha_ingreso_estimada=NEW.almacenaje_fecha_ingreso,fecha_salida_estimada=NEW.almacenaje_fecha_salida,
        cantidad_unidades=COALESCE(NEW.almacenaje_cantidad,cantidad_unidades),notas=NEW.almacenaje_notas,updated_at=now() WHERE id=v_id;
    END IF;
  ELSE
    UPDATE public.almacenaje_servicios SET deleted_at=now(),deleted_by=auth.uid(),updated_at=now()
      WHERE solicitud_pricing_id=NEW.id AND deleted_at IS NULL AND cotizacion_id IS NULL AND embarque_id IS NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public._almacenaje_sync_cotizacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v record; v_id uuid;
BEGIN
  IF NEW.almacenaje_tarifa_id IS NOT NULL THEN
    SELECT t.proveedor_id,t.almacenaje_unidad_cobro,t.almacenaje_periodicidad,COALESCE(t.minimo,0) AS minimo INTO v
      FROM public.costeo_tarifas t WHERE t.id=NEW.almacenaje_tarifa_id AND t.organization_id=NEW.organization_id AND t.modo='Almacenaje';
    IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_TARIFA_INVALIDA' USING ERRCODE='22023'; END IF;
  END IF;
  IF NEW.modo='Almacenaje' OR NEW.almacenaje_tarifa_id IS NOT NULL OR NEW.pricing_solicitud_id IS NOT NULL THEN
    SELECT id INTO v_id FROM public.almacenaje_servicios
      WHERE (cotizacion_id=NEW.id OR (NEW.pricing_solicitud_id IS NOT NULL AND solicitud_pricing_id=NEW.pricing_solicitud_id))
        AND deleted_at IS NULL ORDER BY created_at LIMIT 1 FOR UPDATE;
    IF v_id IS NULL AND (NEW.modo='Almacenaje' OR NEW.almacenaje_tarifa_id IS NOT NULL) THEN
      INSERT INTO public.almacenaje_servicios (organization_id,solicitud_pricing_id,cotizacion_id,proveedor_id,tarifa_id,
        fecha_ingreso_estimada,fecha_salida_estimada,cantidad_unidades,unidad_cobro,periodicidad,minimo,notas,created_by)
      VALUES (NEW.organization_id,NEW.pricing_solicitud_id,NEW.id,v.proveedor_id,NEW.almacenaje_tarifa_id,
        NEW.almacenaje_fecha_ingreso,NEW.almacenaje_fecha_salida,COALESCE(NEW.almacenaje_cantidad,1),COALESCE(v.almacenaje_unidad_cobro,'Servicio'),
        COALESCE(v.almacenaje_periodicidad,'Diaria'),COALESCE(v.minimo,0),NEW.almacenaje_notas,auth.uid());
    ELSIF v_id IS NOT NULL THEN
      UPDATE public.almacenaje_servicios SET cotizacion_id=NEW.id,proveedor_id=COALESCE(v.proveedor_id,proveedor_id),
        tarifa_id=COALESCE(NEW.almacenaje_tarifa_id,tarifa_id),fecha_ingreso_estimada=COALESCE(NEW.almacenaje_fecha_ingreso,fecha_ingreso_estimada),
        fecha_salida_estimada=COALESCE(NEW.almacenaje_fecha_salida,fecha_salida_estimada),cantidad_unidades=COALESCE(NEW.almacenaje_cantidad,cantidad_unidades),
        unidad_cobro=COALESCE(v.almacenaje_unidad_cobro,unidad_cobro),periodicidad=COALESCE(v.almacenaje_periodicidad,periodicidad),
        minimo=COALESCE(v.minimo,minimo),notas=COALESCE(NEW.almacenaje_notas,notas),updated_at=now() WHERE id=v_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public._almacenaje_assert_operacion(p_org uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_org IS DISTINCT FROM public.org_scope() OR NOT public.rls_tenant_scope_ok(p_org) OR NOT public.has_any_role_in_org_exact(
    (SELECT auth.uid()),ARRAY['admin','admin_org','super_admin','gerente_operaciones','coordinador_logistico','operador','contador','tesorero']::public.app_role[],p_org) THEN
    RAISE EXCEPTION 'LC_ALMACEN_SIN_PERMISO' USING ERRCODE='42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._almacenaje_assert_operacion(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public._almacenaje_assert_operacion(uuid) TO authenticated,service_role;