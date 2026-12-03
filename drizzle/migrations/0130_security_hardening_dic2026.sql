REVOKE EXECUTE ON FUNCTION public._convertir_proformas_insertar_conceptos(uuid, uuid[], uuid, boolean, public.moneda) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._recalc_anticipo_saldo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._assert_cotizacion_convertible(uuid, uuid) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE v_def text; v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.actualizar_datos_entrante(uuid,uuid,numeric,text,text,boolean)','public.reemplazar_conceptos_entrante(uuid,jsonb)'] LOOP
    v_def := pg_get_functiondef(v_fn::regprocedure);
    IF position('v_doc.organization_id <> v_caller_org' in v_def) = 0 THEN
      RAISE EXCEPTION 'patrón no encontrado en %', v_fn;
    END IF;
    EXECUTE replace(v_def, 'v_doc.organization_id <> v_caller_org', 'v_doc.organization_id IS DISTINCT FROM v_caller_org');
  END LOOP;

  v_def := pg_get_functiondef('public.aceptar_proforma_sin_autorizacion(uuid)'::regprocedure);
  v_def := replace(v_def,
    '  IF v_p.estado_proforma = ''cancelada'' THEN',
    '  IF NOT public.has_any_role_in_org_exact(auth.uid(),
    ARRAY[''admin'',''admin_org'',''super_admin'',''contador'',''tesorero'',''auxiliar_contable'',''ejecutivo_cobranza'']::public.app_role[],
    v_p.organization_id) THEN
    RAISE EXCEPTION ''LC_PROFORMA_SIN_PERMISO: rol no autorizado para aceptar proformas'' USING ERRCODE=''42501'';
  END IF;
  IF v_p.estado_proforma = ''cancelada'' THEN');
  IF position('LC_PROFORMA_SIN_PERMISO' in v_def) = 0 THEN RAISE EXCEPTION 'no se aplicó guard de rol'; END IF;
  EXECUTE v_def;
END $$;

CREATE OR REPLACE FUNCTION public._cliente_autorizacion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (TG_OP = 'INSERT' AND (NEW.requiere_autorizacion_proforma IS FALSE OR NEW.requiere_autorizacion_cotizacion IS FALSE))
     OR (TG_OP = 'UPDATE' AND (NEW.requiere_autorizacion_proforma IS DISTINCT FROM OLD.requiere_autorizacion_proforma
          OR NEW.requiere_autorizacion_cotizacion IS DISTINCT FROM OLD.requiere_autorizacion_cotizacion)) THEN
    IF NOT public.has_any_role_in_org_exact(auth.uid(),
      ARRAY['admin','admin_org','super_admin','contador']::public.app_role[], NEW.organization_id) THEN
      RAISE EXCEPTION 'LC_CLIENTE_AUTORIZACION_SIN_PERMISO: sólo administración o contabilidad cambia la autorización del cliente' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public._cliente_autorizacion_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS b05_cliente_autorizacion_guard ON public.clientes;
CREATE TRIGGER b05_cliente_autorizacion_guard BEFORE INSERT OR UPDATE ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public._cliente_autorizacion_guard();

CREATE OR REPLACE FUNCTION public._comision_excepcion_no_propia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.vendedora_id = auth.uid()
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'LC_COMISION_EXCEPCION_PROPIA: no puedes definir una excepción de comisión para ti' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public._comision_excepcion_no_propia() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS b05_comision_excepcion_no_propia ON public.comisiones_excepciones;
CREATE TRIGGER b05_comision_excepcion_no_propia BEFORE INSERT OR UPDATE ON public.comisiones_excepciones
  FOR EACH ROW EXECUTE FUNCTION public._comision_excepcion_no_propia();

DROP POLICY IF EXISTS "Members can update own recordatorios" ON public.factura_recordatorios;
CREATE POLICY "Members can update own recordatorios" ON public.factura_recordatorios
  FOR UPDATE TO authenticated
  USING (enviado_por = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = factura_recordatorios.organization_id AND om.user_id = (select auth.uid())))
  WITH CHECK (enviado_por = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = factura_recordatorios.organization_id AND om.user_id = (select auth.uid())));
DROP POLICY IF EXISTS "Members can delete own recordatorios" ON public.factura_recordatorios;
CREATE POLICY "Members can delete own recordatorios" ON public.factura_recordatorios
  FOR DELETE TO authenticated
  USING (enviado_por = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = factura_recordatorios.organization_id AND om.user_id = (select auth.uid())));

DROP POLICY IF EXISTS "Miembros crean catalogo_claves_sat" ON public.catalogo_claves_sat;
CREATE POLICY "Miembros crean catalogo_claves_sat" ON public.catalogo_claves_sat
  FOR INSERT TO authenticated
  WITH CHECK (
    ((organization_id = (select public.current_user_org_id())) OR (select public.has_role((select auth.uid()), 'super_admin'::public.app_role)))
    AND (
      (tipo_iva = 'gravado_16' AND tasa_iva_default IS NULL)
      OR (select public.has_role((select auth.uid()), 'admin'::public.app_role))
      OR (select public.has_role((select auth.uid()), 'admin_org'::public.app_role))
      OR (select public.has_role((select auth.uid()), 'contador'::public.app_role))
      OR (select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    )
  );