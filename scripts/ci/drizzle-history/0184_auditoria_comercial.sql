-- CRM-01. Identidad estable aunque el administrador renombre o reordene la etapa.
ALTER TABLE public.crm_etapas_pipeline
  ADD COLUMN permite_cotizar boolean NOT NULL DEFAULT false;

-- Mantener los nombres personalizados y los IDs de las oportunidades existentes.
UPDATE public.crm_etapas_pipeline
   SET permite_cotizar = true
 WHERE deleted_at IS NULL AND tipo = 'abierta' AND nombre ~* 'en cotizaci';

UPDATE public.crm_etapas_pipeline e
   SET permite_cotizar = true, nombre = 'En cotización'
 WHERE e.deleted_at IS NULL AND e.tipo = 'abierta' AND e.nombre = 'Calificado'
   AND e.orden = 2 AND e.probabilidad_default = 25 AND e.color = '#38bdf8'
   AND NOT EXISTS (
     SELECT 1 FROM public.crm_etapas_pipeline otra
      WHERE otra.organization_id = e.organization_id AND otra.deleted_at IS NULL
        AND (otra.permite_cotizar OR otra.nombre = 'En cotización')
   );

-- Sólo cambia la semilla de etapas en ambas rutas de aprovisionamiento.
CREATE OR REPLACE FUNCTION public.handle_new_organization()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rows integer;
BEGIN
  -- Serie de facturación por defecto
  INSERT INTO public.factura_series (organization_id, codigo, prefijo, folio_actual, folio_inicial, activa, es_default, descripcion)
  VALUES (NEW.id, 'A', 'A', 0, 1, true, true, 'Serie por defecto')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM public._log_provisioning_step(NEW.id, 'trigger', 'seed_factura_series', 'factura_series', v_rows);
  -- Pipeline CRM
  INSERT INTO public.crm_etapas_pipeline (organization_id, nombre, orden, probabilidad_default, color, tipo, permite_cotizar)
  VALUES
    (NEW.id, 'Prospecto',    1, 10,  '#94a3b8', 'abierta', false),
    (NEW.id, 'En cotización', 2, 25, '#38bdf8', 'abierta', true),
    (NEW.id, 'Propuesta',    3, 50,  '#6366f1', 'abierta', false),
    (NEW.id, 'Negociación',  4, 75,  '#f59e0b', 'abierta', false),
    (NEW.id, 'Ganada',       5, 100, '#10b981', 'ganada', false),
    (NEW.id, 'Perdida',      6, 0,   '#ef4444', 'perdida', false)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM public._log_provisioning_step(NEW.id, 'trigger', 'seed_crm_etapas_pipeline', 'crm_etapas_pipeline', v_rows);
  -- Motivos de pérdida
  INSERT INTO public.crm_motivos_perdida (organization_id, nombre)
  VALUES
    (NEW.id, 'Precio'),
    (NEW.id, 'Tiempo de tránsito'),
    (NEW.id, 'Competencia'),
    (NEW.id, 'No responde'),
    (NEW.id, 'Otro')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM public._log_provisioning_step(NEW.id, 'trigger', 'seed_crm_motivos_perdida', 'crm_motivos_perdida', v_rows);
  -- Categorías de presupuesto
  INSERT INTO public.presupuesto_categorias (organization_id, nombre, orden, tipo_contable)
  VALUES
    (NEW.id, 'Ventas',           1, 'Venta'),
    (NEW.id, 'Costo directo',    2, 'CostoDirectoEmbarque'),
    (NEW.id, 'Administración',   3, 'Administracion')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM public._log_provisioning_step(NEW.id, 'trigger', 'seed_presupuesto_categorias', 'presupuesto_categorias', v_rows);
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.reseed_organization_catalogs(p_org_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_rows integer;
  v_out jsonb := '{}'::jsonb;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_role(v_caller, 'super_admin'::app_role) THEN
    RAISE EXCEPTION 'Sólo super_admin puede reprocesar seeds' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = p_org_id) THEN
    RAISE EXCEPTION 'Organización no existe' USING ERRCODE = '22023';
  END IF;
  -- factura_series
  IF NOT EXISTS (SELECT 1 FROM public.factura_series WHERE organization_id = p_org_id) THEN
    INSERT INTO public.factura_series (organization_id, codigo, prefijo, folio_actual, folio_inicial, activa, es_default, descripcion)
    VALUES (p_org_id, 'A', 'A', 0, 1, true, true, 'Serie por defecto');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM public._log_provisioning_step(p_org_id, 'reseed', 'seed_factura_series', 'factura_series', v_rows);
    v_out := v_out || jsonb_build_object('factura_series', v_rows);
  END IF;
  -- crm_etapas_pipeline
  IF NOT EXISTS (SELECT 1 FROM public.crm_etapas_pipeline WHERE organization_id = p_org_id) THEN
    INSERT INTO public.crm_etapas_pipeline (organization_id, nombre, orden, probabilidad_default, color, tipo, permite_cotizar) VALUES
      (p_org_id, 'Prospecto',    1, 10,  '#94a3b8', 'abierta', false),
      (p_org_id, 'En cotización', 2, 25, '#38bdf8', 'abierta', true),
      (p_org_id, 'Propuesta',    3, 50,  '#6366f1', 'abierta', false),
      (p_org_id, 'Negociación',  4, 75,  '#f59e0b', 'abierta', false),
      (p_org_id, 'Ganada',       5, 100, '#10b981', 'ganada', false),
      (p_org_id, 'Perdida',      6, 0,   '#ef4444', 'perdida', false);
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM public._log_provisioning_step(p_org_id, 'reseed', 'seed_crm_etapas_pipeline', 'crm_etapas_pipeline', v_rows);
    v_out := v_out || jsonb_build_object('crm_etapas_pipeline', v_rows);
  END IF;
  -- crm_motivos_perdida
  IF NOT EXISTS (SELECT 1 FROM public.crm_motivos_perdida WHERE organization_id = p_org_id) THEN
    INSERT INTO public.crm_motivos_perdida (organization_id, nombre) VALUES
      (p_org_id, 'Precio'),
      (p_org_id, 'Tiempo de tránsito'),
      (p_org_id, 'Competencia'),
      (p_org_id, 'No responde'),
      (p_org_id, 'Otro');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM public._log_provisioning_step(p_org_id, 'reseed', 'seed_crm_motivos_perdida', 'crm_motivos_perdida', v_rows);
    v_out := v_out || jsonb_build_object('crm_motivos_perdida', v_rows);
  END IF;
  -- presupuesto_categorias
  IF NOT EXISTS (SELECT 1 FROM public.presupuesto_categorias WHERE organization_id = p_org_id) THEN
    INSERT INTO public.presupuesto_categorias (organization_id, nombre, orden, tipo_contable) VALUES
      (p_org_id, 'Ventas',           1, 'Venta'),
      (p_org_id, 'Costo directo',    2, 'CostoDirectoEmbarque'),
      (p_org_id, 'Administración',   3, 'Administracion');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM public._log_provisioning_step(p_org_id, 'reseed', 'seed_presupuesto_categorias', 'presupuesto_categorias', v_rows);
    v_out := v_out || jsonb_build_object('presupuesto_categorias', v_rows);
  END IF;
  RETURN v_out;
END;
$function$;

-- COT-01. Calcular las ventas mixtas con el TC guardado en la cotización.
-- No recorrer ni revaluar operaciones históricas.
CREATE OR REPLACE FUNCTION public.trg_cotizacion_subtotal_server()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE
  v_t record;
  v_extranjero numeric;
BEGIN
  IF NEW.pricing_solicitud_id IS NULL THEN
    -- Encabezados manuales sin conceptos pueden tener subtotal explícito.
    IF jsonb_typeof(NEW.conceptos_venta) IS DISTINCT FROM 'array'
       OR jsonb_array_length(NEW.conceptos_venta) = 0 THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.moneda IS NULL OR NEW.moneda::text NOT IN ('USD', 'MXN') THEN
    RAISE EXCEPTION 'LC_COT_PRICING_MONEDA_INVALIDA' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_t FROM public.cotizacion_totales_conceptos(NEW.conceptos_venta);
  IF v_t.subtotal_usd::text IN ('NaN','Infinity','-Infinity')
     OR v_t.subtotal_mxn::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'LC_COTIZACION_CONCEPTO_INVALIDO: subtotal no finito'
      USING ERRCODE='23514';
  END IF;
  -- En una sola divisa conservar el contrato manual de importe nominal.
  IF NEW.pricing_solicitud_id IS NULL AND (v_t.subtotal_usd = 0 OR v_t.subtotal_mxn = 0) THEN
    NEW.subtotal := v_t.subtotal_usd + v_t.subtotal_mxn;
    RETURN NEW;
  END IF;

  IF NEW.moneda IS NULL OR NEW.moneda::text NOT IN ('USD', 'MXN') THEN
    RAISE EXCEPTION 'LC_COTIZACION_MONEDA_NO_SOPORTADA' USING ERRCODE='23514';
  END IF;
  v_extranjero := CASE WHEN NEW.moneda::text='USD'
    THEN v_t.subtotal_mxn ELSE v_t.subtotal_usd END;
  IF v_extranjero <> 0 AND (NEW.tipo_cambio_usd IS NULL
     OR NEW.tipo_cambio_usd <= 0
     OR NEW.tipo_cambio_usd::text IN ('NaN','Infinity','-Infinity')) THEN
    IF NEW.pricing_solicitud_id IS NULL THEN
      RAISE EXCEPTION 'LC_COT_TC_REQUERIDO' USING ERRCODE='22023';
    END IF;
    RAISE EXCEPTION 'LC_COT_PRICING_TC_REQUERIDO' USING ERRCODE='22023';
  END IF;
  NEW.subtotal := ROUND(CASE WHEN NEW.moneda::text='USD'
    THEN v_t.subtotal_usd + CASE WHEN v_extranjero=0 THEN 0
                               ELSE v_t.subtotal_mxn / NEW.tipo_cambio_usd END
    ELSE v_t.subtotal_mxn + CASE WHEN v_extranjero=0 THEN 0
                               ELSE v_t.subtotal_usd * NEW.tipo_cambio_usd END
  END, 2);
  RETURN NEW;
END;
$function$;

-- UPDATE OF subtotal no se dispara cuando sólo se edita el TC. Mantener
-- el orden de los triggers respecto al cierre, a la inmutabilidad y a Pricing.
CREATE OR REPLACE TRIGGER trg_cotizaciones_calcular_pricing_tc
  BEFORE UPDATE OF tipo_cambio_usd ON public.cotizaciones
  FOR EACH ROW WHEN (NEW.tipo_cambio_usd IS DISTINCT FROM OLD.tipo_cambio_usd
    -- 0179 permite completar sólo el TC faltante de una aceptada histórica
    -- al preparar su embarque, sin revaluar la venta ya cerrada.
    AND NOT (NEW.pricing_solicitud_id IS NULL AND OLD.tipo_cambio_usd IS NULL
      AND OLD.estado='Aceptada' AND NEW.estado='Aceptada'))
  EXECUTE FUNCTION public.trg_cotizacion_subtotal_server();
CREATE OR REPLACE TRIGGER trg_crm_sync_pricing_tc
  AFTER UPDATE OF tipo_cambio_usd ON public.cotizaciones
  FOR EACH ROW WHEN (NEW.tipo_cambio_usd IS DISTINCT FROM OLD.tipo_cambio_usd
    AND NEW.subtotal IS DISTINCT FROM OLD.subtotal)
  EXECUTE FUNCTION public._crm_sync_oportunidad_desde_cotizacion();
