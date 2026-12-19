-- Auditoría R2: seguridad ACL, scope por organización, papelera en cascada,
-- integridad de proformas/facturas/garantías e índices únicos vivos.
-- Todas las definiciones parten del estado vivo de supabase/schema/baseline.sql.

-- Crítico 1: get_facturapi_api_key_internal (null-safe ambiente + service_role only)
CREATE OR REPLACE FUNCTION public.get_facturapi_api_key_internal(p_org_id uuid, p_ambiente text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'vault', 'extensions'
    AS $$
DECLARE
  v_vault_id uuid;
  v_secret text;
BEGIN
  IF p_ambiente IS NULL OR p_ambiente NOT IN ('sandbox','live') THEN
    RAISE EXCEPTION 'ambiente_invalido' USING ERRCODE = '22023';
  END IF;
  IF p_ambiente = 'sandbox' THEN
    SELECT api_key_sandbox_vault_id INTO v_vault_id FROM public.facturapi_credenciales WHERE organization_id = p_org_id;
  ELSE
    SELECT api_key_live_vault_id INTO v_vault_id FROM public.facturapi_credenciales WHERE organization_id = p_org_id;
  END IF;
  IF v_vault_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE id = v_vault_id;
  RETURN v_secret;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.get_facturapi_api_key_internal(uuid, text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.get_facturapi_api_key_internal(uuid, text) TO service_role;
--> statement-breakpoint

-- Crítico 2: soft_delete_proveedor_factura (org_scope + rls_tenant_scope_ok + has_any_role_in_org_exact + ignorar p_deleted_by)
CREATE OR REPLACE FUNCTION public.soft_delete_proveedor_factura(p_factura_id uuid, p_deleted_by uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_factura public.proveedor_facturas%ROWTYPE;
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'LC_AUTH_REQUIRED'
      USING ERRCODE = '28000';
  END IF;
  SELECT *
    INTO v_factura
    FROM public.proveedor_facturas
   WHERE id = p_factura_id
   FOR UPDATE;
  IF NOT FOUND OR v_factura.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_PROVEEDOR_NOT_FOUND'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_factura.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_factura.organization_id)
     OR NOT public.has_any_role_in_org_exact(
       v_user_id,
       ARRAY['super_admin','admin','admin_org','contador','auxiliar_contable','tesorero']::public.app_role[],
       v_factura.organization_id
     ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN_FACTURA_PROVEEDOR_DELETE'
      USING ERRCODE = '42501';
  END IF;
  UPDATE public.proveedor_facturas
     SET deleted_at = now(),
         deleted_by = v_user_id,
         updated_at = now()
   WHERE id = p_factura_id;
END;
$$;
--> statement-breakpoint

-- Crítico 3: check_ratelimit (sólo service_role / llamadas internas SECURITY DEFINER)
REVOKE ALL ON FUNCTION public.check_ratelimit(text, integer, integer) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.check_ratelimit(text, integer, integer) TO service_role;
--> statement-breakpoint

-- Altos ACL: cerrar helpers internos y rutas legacy a service_role
REVOKE ALL ON FUNCTION public.soft_delete_pago_factura(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.soft_delete_pago_factura(uuid) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.soft_delete_pago_proveedor(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.soft_delete_pago_proveedor(uuid) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._log_provisioning_step(uuid, text, text, text, integer, jsonb) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._log_provisioning_step(uuid, text, text, text, integer, jsonb) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._cxc_filas_al_corte(uuid, date) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._cxc_filas_al_corte(uuid, date) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._cxc_calcular_corte(uuid, date) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._cxc_calcular_corte(uuid, date) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._crm_pricing_avisar_cambio(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._crm_pricing_avisar_cambio(uuid, uuid, uuid, text, text) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._notificar_demora_por_autorizar(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._notificar_demora_por_autorizar(uuid, uuid, text) TO service_role;
--> statement-breakpoint

-- Alto: soft_delete_record delega embarques/facturas, rechaza tablas financieras crudas y omite deleted_by en seguros_embarque
CREATE OR REPLACE FUNCTION public.soft_delete_record(_table text, _id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  _org uuid;
  _uid uuid := auth.uid();
  _deps bigint;
BEGIN
  IF NOT public.is_soft_delete_table(_table) THEN
    RAISE EXCEPTION 'Tabla no permitida para soft delete: %', _table;
  END IF;
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF _table = ANY(ARRAY[
    'pagos_factura','pagos_proveedor','proveedor_facturas',
    'factura_notas_credito','proveedor_notas_credito','cuentas_bancarias'
  ]) THEN
    RAISE EXCEPTION 'Usa la operación canónica correspondiente para eliminar registros de %', _table
      USING ERRCODE = '42501';
  END IF;
  IF _table = 'embarques' THEN
    PERFORM public.eliminar_embarque_completo(_id);
    RETURN;
  END IF;
  IF _table = 'facturas' THEN
    PERFORM public.eliminar_factura_borrador(_id);
    RETURN;
  END IF;
  EXECUTE format('SELECT organization_id FROM public.%I WHERE id = $1 AND deleted_at IS NULL', _table)
    INTO _org USING _id;
  IF _org IS NULL THEN
    RAISE EXCEPTION 'Registro no encontrado o ya borrado';
  END IF;
  IF NOT public.rls_tenant_scope_ok(_org) OR _org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FUERA_DE_SCOPE: el registro pertenece a otra organización';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    _uid,
    ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
    _org
  ) THEN
    RAISE EXCEPTION 'Permisos insuficientes';
  END IF;
  IF _table = 'clientes' THEN
    -- QA-R2 D-03: sólo estados vivos/no terminales cuentan como dependencia:
    -- embarques Cancelados y cotizaciones en Borrador no bloquean la baja.
    SELECT
      (SELECT count(*) FROM public.embarques e
        WHERE e.cliente_id = _id AND e.deleted_at IS NULL
          AND e.estado <> 'Cancelado')
      + (SELECT count(*) FROM public.facturas f WHERE f.cliente_id = _id AND f.deleted_at IS NULL)
      + (SELECT count(*) FROM public.cotizaciones c
        WHERE c.cliente_id = _id AND c.deleted_at IS NULL
          AND c.estado <> 'Borrador')
      INTO _deps;
  END IF;
  IF COALESCE(_deps, 0) > 0 THEN
    RAISE EXCEPTION 'LC_BAJA_CON_DEPENDENCIAS: el registro tiene % dependencias vivas', _deps
      USING ERRCODE = 'P0001';
  END IF;
  IF _table = 'seguros_embarque' THEN
    UPDATE public.seguros_embarque SET deleted_at = now() WHERE id = _id;
  ELSE
    EXECUTE format('UPDATE public.%I SET deleted_at = now(), deleted_by = $1 WHERE id = $2', _table)
      USING _uid, _id;
  END IF;
END
$_$;
--> statement-breakpoint

-- Alto: restore_record usa has_any_role_in_org_exact + rls_tenant_scope_ok
CREATE OR REPLACE FUNCTION public.restore_record(_table text, _id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  _org uuid;
  _uid uuid := auth.uid();
BEGIN
  IF NOT public.is_soft_delete_table(_table) THEN
    RAISE EXCEPTION 'Tabla no permitida: %', _table;
  END IF;
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF _table = 'embarques' THEN
    PERFORM public.restaurar_embarque_cascade(_id);
    RETURN;
  END IF;
  EXECUTE format('SELECT organization_id FROM public.%I WHERE id = $1 AND deleted_at IS NOT NULL', _table)
    INTO _org USING _id;
  IF _org IS NULL THEN
    RAISE EXCEPTION 'Registro no encontrado en papelera';
  END IF;
  IF NOT public.rls_tenant_scope_ok(_org) OR _org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FUERA_DE_SCOPE: el registro pertenece a otra organización';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    _uid,
    ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
    _org
  ) THEN
    RAISE EXCEPTION 'Permisos insuficientes';
  END IF;
  -- D-01: puerta oficial de restauración.
  PERFORM set_config('app.papelera_restore', 'on', true);
  IF _table = 'seguros_embarque' THEN
    UPDATE public.seguros_embarque SET deleted_at = NULL WHERE id = _id;
  ELSE
    EXECUTE format('UPDATE public.%I SET deleted_at = NULL, deleted_by = NULL WHERE id = $1', _table)
      USING _id;
  END IF;
  PERFORM set_config('app.papelera_restore', 'off', true);
END;
$_$;
--> statement-breakpoint

-- Alto: purge_record usa has_any_role_in_org_exact + rls_tenant_scope_ok
CREATE OR REPLACE FUNCTION public.purge_record(_table text, _id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  _org uuid;
  _uid uuid := auth.uid();
BEGIN
  IF NOT public.is_soft_delete_table(_table) THEN
    RAISE EXCEPTION 'Tabla no permitida: %', _table;
  END IF;
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF _table = 'embarques' THEN
    PERFORM public.purgar_embarque_cascade(_id);
    RETURN;
  END IF;
  EXECUTE format('SELECT organization_id FROM public.%I WHERE id = $1 AND deleted_at IS NOT NULL', _table)
    INTO _org USING _id;
  IF _org IS NULL THEN
    RAISE EXCEPTION 'Sólo registros en papelera pueden purgarse';
  END IF;
  IF NOT public.rls_tenant_scope_ok(_org) OR _org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FUERA_DE_SCOPE: el registro pertenece a otra organización';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    _uid,
    ARRAY['super_admin','admin','admin_org']::public.app_role[],
    _org
  ) THEN
    RAISE EXCEPTION 'Sólo admin / super_admin pueden purgar';
  END IF;
  EXECUTE format('DELETE FROM public.%I WHERE id = $1', _table)
    USING _id;
END;
$_$;
--> statement-breakpoint

-- Alto: restaurar_embarque_cascade incluye almacenaje_servicios
CREATE OR REPLACE FUNCTION public.restaurar_embarque_cascade(p_embarque_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_locked_org uuid;
  v_deleted_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  SELECT organization_id INTO v_org
    FROM public.embarques
   WHERE id = p_embarque_id AND deleted_at IS NOT NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado en papelera';
  END IF;
  -- Keep the legacy restore role gate, independently of delete capabilities.
  IF (
    public.has_role(v_uid, 'super_admin'::app_role)
    OR (v_org = public.current_user_org_id()
        AND (public.has_role(v_uid, 'admin'::app_role) OR public.has_role(v_uid, 'operador'::app_role)))
  ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Permisos insuficientes';
  END IF;
  -- Use the same org-before-parent order as deletion. The mutex enforces RC;
  -- writers still reject contention instead of waiting with child rows locked.
  PERFORM public._h14_mutex_baja_embarque(v_org, true);
  SELECT organization_id, deleted_at INTO v_locked_org, v_deleted_at
    FROM public.embarques WHERE id = p_embarque_id FOR UPDATE;
  IF NOT FOUND OR v_deleted_at IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado en papelera';
  END IF;
  IF v_locked_org IS DISTINCT FROM v_org THEN
    RAISE EXCEPTION 'LC_EMBARQUE_EN_USO: el embarque cambió de organización; consulta el estado y vuelve a intentarlo'
      USING ERRCODE = '55P03';
  END IF;
  -- A waiter must not retain a revoked role, a changed identity or a stale org.
  IF auth.uid() IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF (
    public.has_role(v_uid, 'super_admin'::app_role)
    OR (v_locked_org = public.current_user_org_id()
        AND (public.has_role(v_uid, 'admin'::app_role) OR public.has_role(v_uid, 'operador'::app_role)))
  ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Permisos insuficientes';
  END IF;
  -- D-01: official restore gate only. No financial writer bypass is added.
  -- All changes, including the parent and this local setting, roll back if any
  -- child fails. Recapture the deletion episode only after locking the parent.
  PERFORM set_config('app.papelera_restore', 'on', true);
  UPDATE public.embarques SET deleted_at = NULL, deleted_by = NULL WHERE id = p_embarque_id;
  UPDATE public.conceptos_venta       SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.conceptos_costo       SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.documentos_embarque   SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.notas_embarque        SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.eventos_embarque      SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.embarque_contenedores SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.facturas              SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.seguros_embarque      SET deleted_at = NULL                    WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.almacenaje_servicios  SET deleted_at = NULL, deleted_by = NULL, updated_at = now() WHERE embarque_id = p_embarque_id AND organization_id = v_locked_org AND deleted_at = v_deleted_at;
  PERFORM set_config('app.papelera_restore', 'off', true);
END;
$$;
--> statement-breakpoint

-- Alto: purgar_embarque_cascade elimina almacenaje_salidas y almacenaje_servicios antes de embarques
CREATE OR REPLACE FUNCTION public.purgar_embarque_cascade(p_embarque_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_org_mutex uuid;
  v_deleted_at timestamptz;
  v_motivos jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  SELECT organization_id, deleted_at INTO v_org, v_deleted_at FROM public.embarques
    WHERE id = p_embarque_id AND deleted_at IS NOT NULL;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Sólo embarques en papelera pueden purgarse'; END IF;
  IF (public.has_role(v_uid, 'super_admin'::public.app_role)
    OR (v_org = public.current_user_org_id() AND public.has_role(v_uid, 'admin'::public.app_role))) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Sólo admin / super_admin pueden purgar';
  END IF;
  v_org_mutex := v_org;
  PERFORM public._h14_mutex_baja_embarque(v_org_mutex, true);
  SELECT organization_id, deleted_at INTO v_org, v_deleted_at FROM public.embarques
    WHERE id = p_embarque_id AND deleted_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sólo embarques en papelera pueden purgarse'; END IF;
  IF v_org IS DISTINCT FROM v_org_mutex THEN
    RAISE EXCEPTION 'LC_EMBARQUE_EN_USO: el embarque cambió de organización; consulta el estado y vuelve a intentarlo'
      USING ERRCODE = '55P03';
  END IF;
  IF (public.has_role(v_uid, 'super_admin'::public.app_role)
    OR (v_org = public.current_user_org_id() AND public.has_role(v_uid, 'admin'::public.app_role))) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Sólo admin / super_admin pueden purgar';
  END IF;
  -- Check BEFORE purging any source anchors, otherwise the final parent DELETE
  -- could observe a graph already stripped by this same transaction.
  v_motivos := public._h14_dependencias_baja_embarque(p_embarque_id, v_org,
    v_org = public.current_user_org_id());
  IF v_motivos IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin acceso al embarque' USING ERRCODE = '42501';
  END IF;
  IF (v_motivos->>'bloqueado')::boolean IS TRUE THEN
    RAISE EXCEPTION 'LC_EMBARQUE_BLOQUEADO: el embarque % tiene dependencias fiscales o está cerrado', v_motivos->>'expediente'
      USING HINT = v_motivos::text, ERRCODE = '23514';
  END IF;
  -- Borrar físicamente hijos del mismo lote
  DELETE FROM public.conceptos_venta       WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.conceptos_costo       WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.documentos_embarque   WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.notas_embarque        WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.eventos_embarque      WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.embarque_contenedores WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.facturas              WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.seguros_embarque      WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.almacenaje_salidas
   WHERE servicio_id IN (
     SELECT s.id
       FROM public.almacenaje_servicios s
      WHERE s.embarque_id = p_embarque_id
        AND s.organization_id = v_org
        AND s.deleted_at = v_deleted_at
   );
  DELETE FROM public.almacenaje_servicios
   WHERE embarque_id = p_embarque_id
     AND organization_id = v_org
     AND deleted_at = v_deleted_at;
  DELETE FROM public.embarques WHERE id = p_embarque_id;
END;
$$;
--> statement-breakpoint

-- Alto: clear_facturapi_api_key y set_facturapi_api_key (null-safe ambiente y prefijo)
CREATE OR REPLACE FUNCTION public.clear_facturapi_api_key(p_org_id uuid, p_ambiente text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'vault', 'extensions'
    AS $$
DECLARE
  v_old_id uuid;
BEGIN
  PERFORM public._assert_facturapi_admin(p_org_id);
  IF p_ambiente IS NULL OR p_ambiente NOT IN ('sandbox','live') THEN
    RAISE EXCEPTION 'ambiente_invalido' USING ERRCODE = '22023';
  END IF;
  IF p_ambiente = 'sandbox' THEN
    SELECT api_key_sandbox_vault_id INTO v_old_id FROM public.facturapi_credenciales WHERE organization_id = p_org_id;
    UPDATE public.facturapi_credenciales
       SET api_key_sandbox_vault_id = NULL,
           api_key_sandbox_last4    = NULL,
           updated_at               = now()
     WHERE organization_id = p_org_id;
  ELSE
    SELECT api_key_live_vault_id INTO v_old_id FROM public.facturapi_credenciales WHERE organization_id = p_org_id;
    UPDATE public.facturapi_credenciales
       SET api_key_live_vault_id = NULL,
           api_key_live_last4    = NULL,
           updated_at            = now()
     WHERE organization_id = p_org_id;
  END IF;
  IF v_old_id IS NOT NULL THEN
    DELETE FROM vault.secrets WHERE id = v_old_id;
  END IF;
  INSERT INTO public.bitacora_actividad (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
  VALUES (
    p_org_id,
    auth.uid(),
    COALESCE((SELECT email FROM auth.users WHERE id = auth.uid()), ''),
    'facturapi_api_key_borrada',
    'facturapi_credenciales',
    p_org_id,
    '',
    jsonb_build_object('ambiente', p_ambiente)
  );
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.set_facturapi_api_key(p_org_id uuid, p_ambiente text, p_api_key text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'vault', 'extensions'
    AS $$
DECLARE
  v_key text := btrim(coalesce(p_api_key, ''));
  v_prefix_ok boolean;
  v_new_id uuid;
  v_old_id uuid;
  v_last4 text;
  v_name text;
BEGIN
  PERFORM public._assert_facturapi_admin(p_org_id);
  IF p_ambiente IS NULL OR p_ambiente NOT IN ('sandbox','live') THEN
    RAISE EXCEPTION 'ambiente_invalido' USING ERRCODE = '22023';
  END IF;
  IF length(v_key) < 16 THEN
    RAISE EXCEPTION 'api_key_invalida' USING ERRCODE = '22023';
  END IF;
  v_prefix_ok := (p_ambiente = 'sandbox' AND v_key LIKE 'sk_test_%')
              OR (p_ambiente = 'live'    AND v_key LIKE 'sk_live_%');
  IF v_prefix_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'api_key_prefix_no_coincide_con_ambiente' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.facturapi_credenciales (organization_id, ambiente)
  VALUES (p_org_id, p_ambiente)
  ON CONFLICT (organization_id) DO NOTHING;
  v_last4 := right(v_key, 4);
  v_name  := 'facturapi:' || p_org_id::text || ':' || p_ambiente || ':' || gen_random_uuid()::text;
  v_new_id := vault.create_secret(v_key, v_name, 'FacturApi API key (' || p_ambiente || ') para org ' || p_org_id::text);
  IF p_ambiente = 'sandbox' THEN
    SELECT api_key_sandbox_vault_id INTO v_old_id FROM public.facturapi_credenciales WHERE organization_id = p_org_id;
    UPDATE public.facturapi_credenciales
       SET api_key_sandbox_vault_id = v_new_id,
           api_key_sandbox_last4    = v_last4,
           updated_at               = now()
     WHERE organization_id = p_org_id;
  ELSE
    SELECT api_key_live_vault_id INTO v_old_id FROM public.facturapi_credenciales WHERE organization_id = p_org_id;
    UPDATE public.facturapi_credenciales
       SET api_key_live_vault_id = v_new_id,
           api_key_live_last4    = v_last4,
           updated_at            = now()
     WHERE organization_id = p_org_id;
  END IF;
  IF v_old_id IS NOT NULL THEN
    DELETE FROM vault.secrets WHERE id = v_old_id;
  END IF;
  INSERT INTO public.bitacora_actividad (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
  VALUES (
    p_org_id,
    auth.uid(),
    COALESCE((SELECT email FROM auth.users WHERE id = auth.uid()), ''),
    'facturapi_api_key_actualizada',
    'facturapi_credenciales',
    p_org_id,
    '',
    jsonb_build_object('ambiente', p_ambiente, 'last4', v_last4)
  );
END;
$$;
--> statement-breakpoint

-- Alto: set_garantia_estado (org_scope + rls_tenant_scope_ok + has_any_role_in_org_exact + COALESCE bypass_cierre)
CREATE OR REPLACE FUNCTION public.set_garantia_estado(p_id uuid, p_estado text DEFAULT NULL::text, p_fecha_deposito date DEFAULT NULL::date, p_fecha_liberacion date DEFAULT NULL::date, p_monto numeric DEFAULT NULL::numeric, p_referencia text DEFAULT NULL::text, p_notas text DEFAULT NULL::text) RETURNS public.embarque_garantias_contenedor
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.embarque_garantias_contenedor;
  v_org uuid;
  v_estado_emb text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_ROL'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_row FROM public.embarque_garantias_contenedor WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_GARANTIA_NO_ENCONTRADA' USING ERRCODE = 'no_data_found';
  END IF;
  v_org := public.org_scope();
  IF v_row.organization_id IS DISTINCT FROM v_org
     OR NOT public.rls_tenant_scope_ok(v_row.organization_id) THEN
    RAISE EXCEPTION 'LC_GARANTIA_ORG_MISMATCH' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['admin','admin_org','operador','super_admin']::public.app_role[],
    v_row.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_ROL'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- A-1: un embarque Cerrado ya tiene snapshot y P&L congelados.
  IF COALESCE(current_setting('app.bypass_cierre', true), '') <> 'on' THEN
    v_estado_emb := public._assert_embarque_abierto_locked(v_row.embarque_id);
    IF v_estado_emb = 'Cerrado' THEN
      RAISE EXCEPTION 'LC_EMBARQUE_CERRADO: el embarque está cerrado; reábrelo antes de modificar la garantía.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  UPDATE public.embarque_garantias_contenedor
     SET estado             = COALESCE(p_estado, estado),
         fecha_deposito     = COALESCE(p_fecha_deposito, fecha_deposito),
         fecha_liberacion   = COALESCE(p_fecha_liberacion, fecha_liberacion),
         monto_deposito_usd = COALESCE(p_monto, monto_deposito_usd),
         referencia_deposito= COALESCE(p_referencia, referencia_deposito),
         notas              = COALESCE(p_notas, notas),
         updated_at         = now()
   WHERE id = p_id
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
--> statement-breakpoint

-- Alto: rechazar_factura_entrante (org_scope + rls_tenant_scope_ok + has_any_role_in_org_exact + FOR UPDATE)
CREATE OR REPLACE FUNCTION public.rechazar_factura_entrante(p_documento_id uuid, p_motivo text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_expediente text;
  v_filas int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para rechazar facturas entrantes';
  END IF;
  IF p_motivo IS NULL OR btrim(p_motivo) = '' THEN
    RAISE EXCEPTION 'LC_MOTIVO_REQUERIDO: indica el motivo del rechazo';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['contador','auxiliar_contable','admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para rechazar facturas entrantes';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET estado = 'rechazada',
         rechazo_motivo = btrim(p_motivo),
         capturado_por = auth.uid()
   WHERE id = p_documento_id
     AND deleted_at IS NULL
     AND estado = 'por_capturar';
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas = 0 THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento ya fue procesado';
  END IF;
  SELECT e.expediente INTO v_expediente FROM public.embarques e WHERE e.id = v_doc.embarque_id;
  IF v_doc.subido_por IS NOT NULL AND v_doc.subido_por IS DISTINCT FROM auth.uid() THEN
    INSERT INTO public.notificaciones_internas
      (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
    VALUES (
      v_doc.organization_id,
      v_doc.subido_por,
      'cxp_entrante_rechazada',
      'Contabilidad rechazó una factura del buzón',
      COALESCE(v_expediente, 'Embarque') || ': ' || COALESCE(v_doc.nombre_archivo, 'documento')
        || ' — ' || btrim(p_motivo),
      '/embarques/' || v_doc.embarque_id::text,
      'embarque_factura_entrante',
      v_doc.id
    );
  END IF;
END;
$$;
--> statement-breakpoint

-- Alto: broker_alta_prospecto (asignar lead_origen_id sólo al primer contacto)
CREATE OR REPLACE FUNCTION public.broker_alta_prospecto(p_broker_id uuid, p_empresa jsonb, p_contactos jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v public.crm_brokers%ROWTYPE;
  v_nombre text := btrim(coalesce(p_empresa->>'nombre', ''));
  v_kam uuid; v_kam_email text; v_etapa uuid; v_lead uuid; v_emp uuid; v_op uuid; v_cont uuid; c jsonb;
  v_notas text;
  v_es_primero boolean := true;
BEGIN
  v := public._broker_actual(p_broker_id);
  IF length(v_nombre) < 2 THEN RAISE EXCEPTION 'LC_BROKER_NOMBRE_REQUERIDO'; END IF;
  IF jsonb_typeof(coalesce(p_contactos, '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(p_contactos, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'LC_BROKER_CONTACTO_REQUERIDO';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('broker_alta:' || v.organization_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.crm_empresas WHERE organization_id = v.organization_id
              AND deleted_at IS NULL AND lower(btrim(nombre)) = lower(v_nombre)) THEN
    RAISE EXCEPTION 'LC_BROKER_EMPRESA_EXISTE';
  END IF;
  SELECT id INTO v_etapa FROM public.crm_etapas_pipeline
   WHERE organization_id = v.organization_id AND nombre = 'Prospecto' AND deleted_at IS NULL ORDER BY orden LIMIT 1;
  IF v_etapa IS NULL THEN RAISE EXCEPTION 'LC_CRM_ETAPA_PROSPECTO_FALTANTE'; END IF;
  SELECT om.user_id INTO v_kam FROM public.organization_members om
   WHERE om.organization_id = v.organization_id AND om.role::text = 'vendedor'
   ORDER BY (SELECT max(op.created_at) FROM public.crm_oportunidades op
               JOIN public.crm_leads l ON l.id = op.lead_id AND l.fuente::text = 'Broker'
              WHERE op.organization_id = v.organization_id AND op.vendedor_id = om.user_id) ASC NULLS FIRST,
            om.user_id
   LIMIT 1;
  IF v_kam IS NULL THEN RAISE EXCEPTION 'LC_BROKER_SIN_KAM'; END IF;
  SELECT email INTO v_kam_email FROM auth.users WHERE id = v_kam;
  v_notas := concat_ws(E'\n', 'Prospecto externo · Broker: ' || v.nombre,
    nullif('Transporte: ' || coalesce(p_empresa->>'transporte', ''), 'Transporte: '),
    nullif('Agente aduanal/transportista propio: ' || coalesce(p_empresa->>'agente_propio', ''), 'Agente aduanal/transportista propio: '),
    nullif(btrim(coalesce(p_empresa->>'notas', '')), ''));
  INSERT INTO public.crm_leads (organization_id, empresa, estado, fuente, vendedor_id, vendedor_email, created_by,
    pais, interes_modo, volumen, rutas, rfc, sector, origen, destino, incoterm, proveedor_actual, notas)
  VALUES (v.organization_id, v_nombre, 'Prospecto', 'Broker', v_kam, coalesce(v_kam_email, ''), auth.uid(),
    coalesce(p_empresa->>'pais', ''), coalesce(p_empresa->>'transporte', ''), p_empresa->>'volumen_usd',
    p_empresa->>'rutas', upper(coalesce(p_empresa->>'rfc', '')), p_empresa->>'sector', p_empresa->>'origen',
    p_empresa->>'destino', p_empresa->>'incoterm', p_empresa->>'proveedor_actual', v_notas)
  RETURNING id INTO v_lead;
  INSERT INTO public.crm_empresas (organization_id, nombre, lead_origen_id, estado_crm, broker_id, created_by)
  VALUES (v.organization_id, v_nombre, v_lead, 'Prospecto externo', v.id, auth.uid()) RETURNING id INTO v_emp;
  INSERT INTO public.crm_oportunidades (organization_id, nombre, cliente_nombre, lead_id, etapa_id, vendedor_id,
    vendedor_email, created_by, origen, destino, incoterm, proveedor_actual, sector, rutas, volumen, modo, notas)
  VALUES (v.organization_id, v_nombre, v_nombre, v_lead, v_etapa, v_kam, coalesce(v_kam_email, ''), auth.uid(),
    coalesce(p_empresa->>'origen', ''), coalesce(p_empresa->>'destino', ''), p_empresa->>'incoterm',
    p_empresa->>'proveedor_actual', p_empresa->>'sector', p_empresa->>'rutas', p_empresa->>'volumen_usd',
    coalesce(p_empresa->>'transporte', ''), v_notas)
  RETURNING id INTO v_op;
  INSERT INTO public.crm_oportunidad_empresa (organization_id, oportunidad_id, empresa_id) VALUES (v.organization_id, v_op, v_emp);
  FOR c IN SELECT * FROM jsonb_array_elements(p_contactos) LOOP
    IF length(btrim(coalesce(c->>'nombre', ''))) = 0 THEN RAISE EXCEPTION 'LC_BROKER_CONTACTO_REQUERIDO'; END IF;
    INSERT INTO public.crm_contactos (organization_id, nombre, email, telefono, telefono_fijo, puesto, lead_origen_id, created_by)
    VALUES (v.organization_id, btrim(c->>'nombre'), nullif(btrim(coalesce(c->>'email', '')), ''),
      nullif(btrim(coalesce(c->>'movil', '')), ''), nullif(btrim(coalesce(c->>'fijo', '')), ''),
      nullif(btrim(coalesce(c->>'puesto', '')), ''), CASE WHEN v_es_primero THEN v_lead ELSE NULL END, auth.uid())
    RETURNING id INTO v_cont;
    v_es_primero := false;
    INSERT INTO public.crm_empresa_contacto (organization_id, empresa_id, contacto_id) VALUES (v.organization_id, v_emp, v_cont);
  END LOOP;
  INSERT INTO public.crm_valores (organization_id, propiedad_id, registro_id, valor_texto, valor_numero)
  SELECT v.organization_id, p.id, v_emp,
         CASE WHEN p.tipo = 'numero' THEN NULL ELSE x.val END,
         CASE WHEN p.tipo = 'numero' THEN x.val::numeric END
    FROM (VALUES ('pais', p_empresa->>'pais'), ('rfc', upper(p_empresa->>'rfc')), ('sector', p_empresa->>'sector'),
                 ('origen', p_empresa->>'origen'), ('destino', p_empresa->>'destino'), ('incoterm', p_empresa->>'incoterm'),
                 ('proveedor_actual', p_empresa->>'proveedor_actual'), ('rutas_principales', p_empresa->>'rutas'),
                 ('volumen_importacion_usd', replace(p_empresa->>'volumen_usd', ',', ''))) AS x(clave, val)
    JOIN public.crm_propiedades p ON p.objeto = 'empresa' AND p.clave = x.clave AND NOT p.archivada
   WHERE nullif(btrim(coalesce(x.val, '')), '') IS NOT NULL
     AND (p.tipo <> 'numero' OR x.val ~ '^[0-9]+(\.[0-9]+)?$')
  ON CONFLICT (propiedad_id, registro_id) DO NOTHING;
  INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  VALUES (v.organization_id, v_kam, 'broker_prospecto', 'Nuevo prospecto externo',
          v.nombre || ' registró la empresa ' || v_nombre || ' y te tocó por turno.', '/crm/oportunidades/' || v_op,
          'crm_oportunidad', v_op);
  RETURN jsonb_build_object('empresa_id', v_emp, 'oportunidad_id', v_op);
END $_$;
--> statement-breakpoint

-- Alto: bloquear_conceptos_en_embarque_cerrado (proteger lectura de estado_facturacion en conceptos_costo)
CREATE OR REPLACE FUNCTION public.bloquear_conceptos_en_embarque_cerrado() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_estado text;
BEGIN
  IF current_setting('app.bypass_cierre', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  v_estado := public._assert_embarque_abierto_locked(COALESCE(NEW.embarque_id, OLD.embarque_id));
  IF v_estado = 'Cerrado' THEN
    IF TG_OP = 'UPDATE' AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'conceptos_venta' AND TG_OP = 'UPDATE' THEN
      IF current_setting('app.auditoria_backfill_legacy', true) = 'on'
         AND OLD.estado_facturacion = 'pendiente'
         AND NEW.estado_facturacion = 'facturado'
         AND (to_jsonb(NEW) - 'estado_facturacion') = (to_jsonb(OLD) - 'estado_facturacion') THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'No se pueden agregar ni modificar conceptos en un embarque Cerrado. Reabre el embarque antes de editar.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Alto: revertir_proforma_al_cancelar_sustitucion (exigir factura cancelada/sustituida/borrada, ignorar borradas, lock FOR UPDATE)
CREATE OR REPLACE FUNCTION public.revertir_proforma_al_cancelar_sustitucion(p_factura_id uuid) RETURNS uuid[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_liberadas uuid[] := ARRAY[]::uuid[];
  v_facturas_vivas int;
  v_proforma_id_directa uuid;
  v_org uuid;
  v_estado public.estado_factura;
  v_deleted_at timestamptz;
  v_uid uuid := auth.uid();
  v_email text := COALESCE(auth.email(), '');
BEGIN
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_REQUERIDA: falta el identificador de la factura'
      USING ERRCODE = '22023';
  END IF;
  SELECT organization_id, proforma_id, estado, deleted_at
    INTO v_org, v_proforma_id_directa, v_estado, v_deleted_at
    FROM public.facturas
   WHERE id = p_factura_id
   FOR SHARE;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_EXISTE: la factura no existe' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'LC_NO_AUTORIZADO: sesión requerida' USING ERRCODE = '42501';
    END IF;
    IF public.is_org_member(v_org) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización'
        USING ERRCODE = '42501';
    END IF;
    -- Rol financiero por organización: liberar proformas mueve dinero
    -- facturable, no basta con pertenecer a la organización.
    IF public.has_role(v_uid, 'super_admin'::public.app_role) IS NOT TRUE
       AND public.has_any_role_in_org(
             v_uid,
             ARRAY['admin','admin_org','contador','tesorero']::public.app_role[],
             v_org
           ) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ROL_INSUFICIENTE: necesitas un rol financiero para liberar proformas'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_estado NOT IN ('Cancelada'::public.estado_factura, 'Sustituida'::public.estado_factura)
     AND v_deleted_at IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_CANCELADA: sólo se pueden liberar proformas de facturas canceladas, sustituidas o eliminadas'
      USING ERRCODE = '23514';
  END IF;
  IF v_proforma_id_directa IS NOT NULL THEN
    v_ids := array_append(v_ids, v_proforma_id_directa);
  END IF;
  v_ids := v_ids || COALESCE(
    (SELECT array_agg(DISTINCT proforma_id_origen)
       FROM public.conceptos_factura
      WHERE factura_id = p_factura_id
        AND deleted_at IS NULL
        AND proforma_id_origen IS NOT NULL),
    ARRAY[]::uuid[]
  );
  v_ids := array(
    SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL
  );
  IF array_length(v_ids, 1) IS NULL THEN
    RETURN v_liberadas;
  END IF;
  FOREACH v_id IN ARRAY v_ids LOOP
    PERFORM 1
      FROM public.proformas
     WHERE id = v_id
       AND organization_id = v_org
     FOR UPDATE;
    SELECT count(*) INTO v_facturas_vivas
    FROM public.facturas f
    WHERE f.deleted_at IS NULL
      AND f.estado NOT IN ('Cancelada','Sustituida')
      AND f.id <> p_factura_id
      AND (
        f.proforma_id = v_id
        OR EXISTS (
          SELECT 1 FROM public.conceptos_factura cf
           WHERE cf.factura_id = f.id
             AND cf.deleted_at IS NULL
             AND cf.proforma_id_origen = v_id
        )
      );
    IF v_facturas_vivas = 0 THEN
      UPDATE public.proformas
         SET estado_proforma   = 'pendiente',
             fecha_facturacion = NULL,
             updated_at        = now()
       WHERE id = v_id
         AND organization_id = v_org
         AND estado_proforma = 'facturada';
      IF FOUND THEN
        v_liberadas := array_append(v_liberadas, v_id);
        INSERT INTO public.bitacora_actividad (
          organization_id, usuario_id, usuario_email,
          accion, modulo, entidad_id, entidad_nombre, detalles
        ) VALUES (
          v_org, COALESCE(v_uid, '00000000-0000-0000-0000-000000000000'::uuid), v_email,
          'revertir_proforma_cancelacion_sustitucion', 'facturacion',
          v_id, NULL,
          jsonb_build_object('factura_id', p_factura_id)
        );
      END IF;
    END IF;
  END LOOP;
  RETURN v_liberadas;
END;
$$;
--> statement-breakpoint

-- Alto: materializar_factura_retencion_garantia (FOR UPDATE + org_scope + rls_tenant_scope_ok + has_any_role_in_org_exact + proveedores vivos)
CREATE OR REPLACE FUNCTION public.materializar_factura_retencion_garantia(p_garantia_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_garantia record;
  v_uid uuid := auth.uid();
  v_naviera_nombre text;
  v_proveedor_id uuid;
  v_proveedor_nombre text;
  v_categoria_id uuid;
  v_folio text;
  v_factura_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_ROL';
  END IF;
  SELECT * INTO v_garantia
  FROM public.embarque_garantias_contenedor
  WHERE id = p_garantia_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_GARANTIA_NO_ENCONTRADA';
  END IF;
  IF v_garantia.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_garantia.organization_id) THEN
    RAISE EXCEPTION 'LC_GARANTIA_ORG_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    v_uid,
    ARRAY['admin','admin_org','operador','super_admin']::public.app_role[],
    v_garantia.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_ROL';
  END IF;
  IF v_garantia.estado <> 'retenido' THEN
    RAISE EXCEPTION 'LC_GARANTIA_NO_RETENIDA';
  END IF;
  IF v_garantia.proveedor_factura_id IS NOT NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_FACTURA_YA_MATERIALIZADA';
  END IF;
  IF v_garantia.naviera_id IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_NAVIERA';
  END IF;
  SELECT name INTO v_naviera_nombre FROM public.navieras WHERE id = v_garantia.naviera_id;
  SELECT id, nombre INTO v_proveedor_id, v_proveedor_nombre
  FROM public.proveedores
  WHERE organization_id = v_garantia.organization_id
    AND deleted_at IS NULL
    AND lower(nombre) = lower(v_naviera_nombre)
  LIMIT 1;
  IF v_proveedor_id IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_PROVEEDOR_NAVIERA';
  END IF;
  SELECT id INTO v_categoria_id
  FROM public.presupuesto_categorias
  WHERE organization_id = v_garantia.organization_id
    AND (lower(nombre) LIKE 'costo%' OR lower(nombre) LIKE '%cogs%')
  ORDER BY created_at ASC
  LIMIT 1;
  IF v_categoria_id IS NULL THEN
    SELECT id INTO v_categoria_id
    FROM public.presupuesto_categorias
    WHERE organization_id = v_garantia.organization_id
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;
  IF v_categoria_id IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_CATEGORIA_PRESUPUESTO';
  END IF;
  v_folio := public.siguiente_folio_proveedor(v_garantia.organization_id);
  INSERT INTO public.proveedor_facturas (
    organization_id, proveedor_id, proveedor_nombre, embarque_id,
    folio_proveedor, fecha_emision, dias_credito,
    moneda, tipo_cambio_usd,
    subtotal, iva, retenciones, total,
    estado, notas, categoria_presupuesto_id, folio_interno, created_by
  ) VALUES (
    v_garantia.organization_id, v_proveedor_id, v_proveedor_nombre, v_garantia.embarque_id,
    'RET-GAR-' || substr(v_garantia.id::text, 1, 8),
    CURRENT_DATE, 0,
    'USD', 1,
    v_garantia.monto_deposito_usd, 0, 0, v_garantia.monto_deposito_usd,
    'Borrador',
    'Retención automática de garantía #' || v_garantia.id::text,
    v_categoria_id, v_folio, v_uid
  ) RETURNING id INTO v_factura_id;
  UPDATE public.embarque_garantias_contenedor
     SET proveedor_factura_id = v_factura_id,
         updated_at = now()
   WHERE id = v_garantia.id;
  RETURN v_factura_id;
END;
$$;
--> statement-breakpoint

-- Medio: índices únicos parciales filtrando registros en papelera
DROP INDEX IF EXISTS public.uq_facturas_sustituye_a_viva;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_facturas_sustituye_a_viva ON public.facturas USING btree (sustituye_a) WHERE ((sustituye_a IS NOT NULL) AND (estado <> 'Cancelada'::public.estado_factura) AND (deleted_at IS NULL));
--> statement-breakpoint
DROP INDEX IF EXISTS public.uq_embarques_bl_house_org;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_embarques_bl_house_org ON public.embarques USING btree (organization_id, upper(bl_house)) WHERE ((bl_house IS NOT NULL) AND (bl_house <> ''::text) AND (organization_id <> '00000000-0000-0000-0000-000000000001'::uuid) AND (deleted_at IS NULL));
--> statement-breakpoint
DROP INDEX IF EXISTS public.uq_embarque_contenedor_numero;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_embarque_contenedor_numero ON public.embarque_contenedores USING btree (embarque_id, upper(numero_contenedor)) WHERE ((numero_contenedor IS NOT NULL) AND (numero_contenedor <> ''::text) AND (deleted_at IS NULL));
--> statement-breakpoint

-- Medio: almacenaje_confirmar_cargos (preservar CHECK cantidad >= 1 cuando cantidad_real < 1)
CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_cargos(p_servicio_id uuid, p_request_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  s public.almacenaje_servicios;
  c jsonb;
  base_c public.conceptos_costo;
  base_v public.conceptos_venta;
  fila record;
  ajuste constant text := 'Ajuste a mínimo · Almacenaje';
  ajuste_c uuid;
  ajuste_v uuid;
  cantidad_real numeric;
  moneda_real public.moneda;
  costo_base numeric;
  venta_base numeric;
  delta_c numeric;
  delta_v numeric;
  v_proveedor text;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_REQUEST_REQUERIDO' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = p_servicio_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR s.embarque_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._almacenaje_assert_operacion(s.organization_id);
  IF s.cargos_request_id = p_request_id THEN
    RETURN public.almacenaje_calcular_cargos(s.id) || jsonb_build_object('replay', true);
  END IF;
  IF s.fecha_ingreso_real IS NULL OR s.fecha_salida_real IS NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_SALIDA_REQUERIDA' USING ERRCODE = 'P0001';
  END IF;
  IF s.cargos_confirmados_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_CARGOS_YA_CONFIRMADOS' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._assert_embarque_abierto_locked(s.embarque_id);
  c := public.almacenaje_calcular_cargos(s.id);
  -- Una sola base y a lo sumo un ajuste generado de cada lado.
  -- No elegir una partida arbitraria cuando haya más de una candidata.
  BEGIN
    SELECT * INTO STRICT base_c FROM public.conceptos_costo
      WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
        AND lower(btrim(concepto)) LIKE 'almacenaje%' FOR UPDATE;
    SELECT * INTO STRICT base_v FROM public.conceptos_venta
      WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
        AND lower(btrim(descripcion)) LIKE 'almacenaje%' FOR UPDATE;
  EXCEPTION
    WHEN no_data_found THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_FALTANTES' USING ERRCODE = 'P0001';
    WHEN too_many_rows THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_AMBIGUOS' USING ERRCODE = 'P0001';
  END;
  FOR fila IN SELECT id FROM public.conceptos_costo
    WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
      AND lower(btrim(concepto)) = lower(ajuste) FOR UPDATE
  LOOP
    IF ajuste_c IS NOT NULL THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_AMBIGUOS'; END IF;
    ajuste_c := fila.id;
  END LOOP;
  FOR fila IN SELECT id FROM public.conceptos_venta
    WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
      AND lower(btrim(descripcion)) = lower(ajuste) FOR UPDATE
  LOOP
    IF ajuste_v IS NOT NULL THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_AMBIGUOS'; END IF;
    ajuste_v := fila.id;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      JOIN public.proveedor_facturas pf ON pf.id = pfc.proveedor_factura_id
    WHERE pfc.concepto_costo_id IN (base_c.id, ajuste_c) AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
  ) OR EXISTS (
    SELECT 1 FROM public.conceptos_venta
    WHERE id IN (base_v.id, ajuste_v) AND (proforma_id IS NOT NULL OR estado_facturacion <> 'pendiente')
  ) OR EXISTS (
    SELECT 1 FROM public.conceptos_costo
    WHERE id IN (base_c.id, ajuste_c) AND estado_liquidacion <> 'Pendiente'
  ) THEN
    RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_YA_DOCUMENTADOS' USING ERRCODE = 'P0001';
  END IF;
  -- Los importes de conceptos_venta son bases. El IVA se calcula al facturar.
  cantidad_real := (c->>'cantidad_calculo')::numeric;
  moneda_real := (c->>'moneda')::public.moneda;
  costo_base := round(cantidad_real * (c->>'tarifa_costo')::numeric, 2);
  venta_base := round(cantidad_real * (c->>'tarifa_venta')::numeric, 2);
  delta_c := (c->>'costo')::numeric - costo_base;
  delta_v := (c->>'venta')::numeric - venta_base;
  SELECT nombre INTO v_proveedor FROM public.proveedores WHERE id = s.proveedor_id AND organization_id = s.organization_id;
  UPDATE public.conceptos_costo
     SET monto = CASE WHEN id = base_c.id THEN costo_base ELSE delta_c END,
         moneda = moneda_real, proveedor_id = s.proveedor_id, proveedor_nombre = COALESCE(v_proveedor, ''),
         updated_at = now()
   WHERE id IN (base_c.id, ajuste_c);
  UPDATE public.conceptos_venta
     SET cantidad = CASE
           WHEN id = base_v.id THEN CASE WHEN cantidad_real < 1 THEN 1 ELSE cantidad_real END
           ELSE 1
         END,
         precio_unitario = CASE
           WHEN id = base_v.id THEN CASE WHEN cantidad_real < 1 THEN venta_base ELSE (c->>'tarifa_venta')::numeric END
           ELSE delta_v
         END,
         total = CASE WHEN id = base_v.id THEN venta_base ELSE delta_v END,
         moneda = moneda_real, updated_at = now()
   WHERE id IN (base_v.id, ajuste_v);
  IF ajuste_c IS NULL AND delta_c > 0 THEN
    INSERT INTO public.conceptos_costo
      (organization_id, embarque_id, concepto, proveedor_id, proveedor_nombre, moneda, monto, tasa_iva_aplicada)
    VALUES (s.organization_id, s.embarque_id, ajuste, s.proveedor_id, COALESCE(v_proveedor, ''), moneda_real,
            delta_c, base_c.tasa_iva_aplicada);
  END IF;
  IF ajuste_v IS NULL AND delta_v > 0 THEN
    INSERT INTO public.conceptos_venta
      (organization_id, embarque_id, descripcion, moneda, cantidad, precio_unitario, total, aplica_iva, tasa_iva_aplicada, tipo_iva)
    VALUES (s.organization_id, s.embarque_id, ajuste, moneda_real, 1, delta_v, delta_v,
            base_v.aplica_iva, base_v.tasa_iva_aplicada, base_v.tipo_iva);
  END IF;
  UPDATE public.almacenaje_servicios
     SET cargos_confirmados_at = now(), cargos_confirmados_por = auth.uid(), cargos_request_id = p_request_id, updated_at = now()
   WHERE id = s.id;
  PERFORM public.registrar_bitacora('embarques', 'almacenaje_cargos_confirmados', s.embarque_id, '', c, s.organization_id, auth.uid());
  RETURN c || jsonb_build_object('replay', false);
END $$;
--> statement-breakpoint

-- Medio: asignar_conceptos_a_proforma (deleted_at IS NULL + FOR UPDATE + estado_proforma = 'pendiente')
CREATE OR REPLACE FUNCTION public.asignar_conceptos_a_proforma(p_proforma_id uuid, p_concepto_ids uuid[]) RETURNS public.proformas
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_proforma public.proformas;
  v_org uuid;
  v_n_asignados int;
BEGIN
  IF p_proforma_id IS NULL THEN
    RAISE EXCEPTION 'p_proforma_id es obligatorio';
  END IF;
  IF p_concepto_ids IS NULL OR array_length(p_concepto_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Se requiere al menos un concepto a asignar';
  END IF;
  SELECT * INTO v_proforma
    FROM public.proformas
   WHERE id = p_proforma_id
     AND deleted_at IS NULL
   FOR UPDATE;
  IF v_proforma.id IS NULL THEN
    RAISE EXCEPTION 'Proforma no encontrada';
  END IF;
  v_org := v_proforma.organization_id;
  PERFORM public._assert_writer(v_org);
  IF v_proforma.estado_proforma <> 'pendiente' THEN
    RAISE EXCEPTION 'Sólo se pueden asignar conceptos a una proforma pendiente';
  END IF;
  -- Sólo conceptos pendientes, del mismo embarque y de la misma organización.
  UPDATE public.conceptos_venta cv
  SET proforma_id = v_proforma.id,
      estado_facturacion = 'en_proforma'
  WHERE cv.id = ANY(p_concepto_ids)
    AND cv.organization_id = v_org
    AND cv.embarque_id = v_proforma.embarque_id
    AND cv.deleted_at IS NULL
    AND cv.estado_facturacion = 'pendiente'
    AND cv.proforma_id IS NULL;
  GET DIAGNOSTICS v_n_asignados = ROW_COUNT;
  IF v_n_asignados = 0 THEN
    RAISE EXCEPTION 'Ningún concepto elegible fue asignado (verifica estado y embarque)';
  END IF;
  -- Recalcular totales de la proforma con base en sus conceptos vinculados.
  WITH r AS (
    SELECT
      COALESCE(SUM(CASE WHEN cv.moneda::text='USD'
                        THEN cv.cantidad*cv.precio_unitario ELSE 0 END), 0) AS sub_usd,
      COALESCE(SUM(CASE WHEN cv.moneda::text='USD' AND cv.aplica_iva
                        THEN cv.cantidad*cv.precio_unitario*COALESCE(cv.tasa_iva_aplicada, v_proforma.tasa_iva_aplicada, 0.16)
                        ELSE 0 END), 0) AS iva_usd,
      COALESCE(SUM(CASE WHEN cv.moneda::text='MXN'
                        THEN cv.cantidad*cv.precio_unitario ELSE 0 END), 0) AS sub_mxn,
      COALESCE(SUM(CASE WHEN cv.moneda::text='MXN' AND cv.aplica_iva
                        THEN cv.cantidad*cv.precio_unitario*COALESCE(cv.tasa_iva_aplicada, v_proforma.tasa_iva_aplicada, 0.16)
                        ELSE 0 END), 0) AS iva_mxn
    FROM public.conceptos_venta cv
    WHERE cv.proforma_id = v_proforma.id AND cv.deleted_at IS NULL
  )
  UPDATE public.proformas p
  SET subtotal_usd = r.sub_usd,
      iva_usd = r.iva_usd,
      total_usd = r.sub_usd + r.iva_usd,
      subtotal_mxn = r.sub_mxn,
      iva_mxn = r.iva_mxn,
      total_mxn = r.sub_mxn + r.iva_mxn,
      updated_at = now()
  FROM r
  WHERE p.id = v_proforma.id
  RETURNING p.* INTO v_proforma;
  RETURN v_proforma;
END;
$$;
--> statement-breakpoint

-- Medio: limpiar_cancellation_status_verificado (FOR UPDATE + null-safe status + org_scope + rls_tenant_scope_ok + has_any_role_in_org_exact)
CREATE OR REPLACE FUNCTION public.limpiar_cancellation_status_verificado(p_factura_id uuid, p_remote_cancellation_status text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid := auth.uid();
  v_factura record;
  v_email text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(NULLIF(TRIM(p_remote_cancellation_status), ''), '') <> '' THEN
    RAISE EXCEPTION 'facturapi_reporta_cancelacion_activa' USING ERRCODE = '22023';
  END IF;
  SELECT id, organization_id, cancellation_status, cancelado_en, acuse_cancelacion_status, numero
    INTO v_factura
    FROM public.facturas
   WHERE id = p_factura_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'factura_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_factura.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_factura.organization_id) THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización'
      USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    v_user,
    ARRAY['admin','admin_org','super_admin','contador']::public.app_role[],
    v_factura.organization_id
  ) THEN
    RAISE EXCEPTION 'forbidden_role' USING ERRCODE = '42501';
  END IF;
  IF v_factura.cancelado_en IS NOT NULL OR v_factura.acuse_cancelacion_status IS NOT NULL THEN
    RAISE EXCEPTION 'factura_ya_cancelada' USING ERRCODE = '22023';
  END IF;
  IF v_factura.cancellation_status IS NULL OR v_factura.cancellation_status NOT IN ('pending', 'verifying') THEN
    RAISE EXCEPTION 'factura_no_esta_pendiente' USING ERRCODE = '22023';
  END IF;
  UPDATE public.facturas
     SET cancellation_status = NULL,
         cancelacion_solicitada_en = NULL,
         cancelacion_vence_en = NULL
   WHERE id = p_factura_id;
  SELECT email INTO v_email FROM auth.users WHERE id = v_user;
  INSERT INTO public.bitacora_actividad
    (organization_id, usuario_id, usuario_email, modulo, accion, entidad_id, detalles)
  VALUES (
    v_factura.organization_id,
    v_user,
    v_email,
    'facturacion',
    'facturapi_pending_limpiada_manual',
    v_factura.id,
    jsonb_build_object(
      'numero', v_factura.numero,
      'cancellation_status_previo', v_factura.cancellation_status,
      'verificado_via', 'facturapi-consultar (GET /invoices/{id})'
    )
  );
  RETURN jsonb_build_object('ok', true, 'factura_id', p_factura_id);
END;
$$;
--> statement-breakpoint

-- Medio: _totales_cierre_embarque (excluir facturas Sustituida además de Cancelada)
CREATE OR REPLACE FUNCTION public._totales_cierre_embarque(p_embarque uuid, p_org uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH documentos(rubro, moneda, monto, fecha, tc_documento) AS (
    SELECT 'cxc', f.moneda::text, f.total, f.fecha_emision, f.tipo_cambio
    FROM public.facturas f WHERE f.embarque_id = p_embarque AND f.organization_id = p_org
      AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada', 'Sustituida')
    UNION ALL
    SELECT 'cxp', pf.moneda::text, pf.total, pf.fecha_emision, pf.tipo_cambio_usd
    FROM public.proveedor_facturas pf WHERE pf.embarque_id = p_embarque AND pf.organization_id = p_org
      AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
    UNION ALL
    SELECT 'seguros_prima', s.moneda::text, s.prima, NULL, NULL
    FROM public.seguros_embarque s WHERE s.embarque_id = p_embarque AND s.organization_id = p_org
      AND s.deleted_at IS NULL
  ), valuacion AS (
    SELECT d.rubro, d.moneda, d.monto, t.tc, t.origen,
      CASE WHEN d.moneda IN ('MXN','USD','EUR') AND t.tc::text NOT IN ('NaN','Infinity','-Infinity')
           THEN round(d.monto * t.tc, 2) END AS mxn
    FROM documentos d
    JOIN public.embarques e ON e.id = p_embarque AND e.organization_id = p_org
    CROSS JOIN LATERAL public.tc_para_documento(d.fecha, d.moneda, d.tc_documento,
      CASE WHEN d.moneda = 'EUR' THEN e.tipo_cambio_eur ELSE e.tipo_cambio_usd END) t
  ), desglose AS (
    SELECT rubro, moneda, tc, origen, sum(monto) AS nominal,
           CASE WHEN count(mxn) = count(*) THEN sum(mxn) END AS equivalente_mxn
    FROM valuacion GROUP BY rubro, moneda, tc, origen
  ), rubros AS (
    SELECT r.nombre,
      CASE WHEN count(d.rubro) = count(d.equivalente_mxn) THEN coalesce(sum(d.equivalente_mxn),0) END AS total,
      coalesce(jsonb_agg(to_jsonb(d) - 'rubro' ORDER BY d.moneda,d.tc,d.origen)
        FILTER (WHERE d.rubro IS NOT NULL),'[]'::jsonb) AS detalle
    FROM (VALUES ('cxc'),('cxp'),('seguros_prima')) r(nombre)
    LEFT JOIN desglose d ON d.rubro = r.nombre GROUP BY r.nombre
  )
  SELECT jsonb_object_agg(nombre || '_total',total)
      || jsonb_build_object('moneda','MXN','desglose',jsonb_object_agg(nombre,detalle))
  FROM rubros;
$$;
--> statement-breakpoint

-- Medio: portal_responder_proforma (bloquear rechazo de proforma facturada)
CREATE OR REPLACE FUNCTION public.portal_responder_proforma(p_proforma_id uuid, p_respuesta text, p_motivo text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_proforma public.proformas%ROWTYPE;
  v_user_email text;
  v_now timestamptz := now();
  v_motivo text;
  v_titulo text; v_mensaje text; v_tipo text;
  v_liberados integer := 0;
BEGIN
  IF p_respuesta NOT IN ('aceptada','rechazada') THEN
    RAISE EXCEPTION 'Respuesta inválida. Debe ser aceptada o rechazada.';
  END IF;
  SELECT * INTO v_proforma FROM public.proformas
   WHERE id = p_proforma_id AND cliente_id IN (SELECT current_user_client_ids()) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proforma no encontrada o no tienes acceso.'; END IF;
  IF v_proforma.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_PROFORMA_ELIMINADA: la proforma fue eliminada' USING ERRCODE='P0001';
  END IF;
  IF v_proforma.estado_proforma = 'cancelada' THEN
    RAISE EXCEPTION 'LC_PROFORMA_CANCELADA: crea una nueva proforma para continuar' USING ERRCODE='P0001';
  END IF;
  IF p_respuesta = 'rechazada' AND v_proforma.estado_proforma = 'facturada' THEN
    RAISE EXCEPTION 'LC_PROFORMA_FACTURADA: no puedes rechazar una proforma ya facturada' USING ERRCODE='P0001';
  END IF;
  IF v_proforma.estado_cliente <> 'pendiente' THEN
    RAISE EXCEPTION 'Esta proforma ya fue respondida (estado: %).', v_proforma.estado_cliente;
  END IF;
  v_motivo := NULLIF(trim(p_motivo), '');
  IF p_respuesta = 'rechazada' AND v_motivo IS NULL THEN
    RAISE EXCEPTION 'Es obligatorio indicar el motivo de rechazo.';
  END IF;
  SELECT email INTO v_user_email FROM auth.users WHERE id = auth.uid();
  UPDATE public.proformas
     SET estado_cliente = p_respuesta,
         aceptada_at    = CASE WHEN p_respuesta='aceptada'  THEN v_now ELSE aceptada_at END,
         rechazada_at   = CASE WHEN p_respuesta='rechazada' THEN v_now ELSE rechazada_at END,
         aceptada_por   = CASE WHEN p_respuesta='aceptada'  THEN COALESCE(v_user_email, auth.uid()::text) ELSE aceptada_por END,
         motivo_rechazo = CASE WHEN p_respuesta='rechazada' THEN v_motivo ELSE motivo_rechazo END,
         updated_at = v_now
   WHERE id = p_proforma_id;
  IF p_respuesta = 'rechazada' AND v_proforma.evaluacion_fiscal IS NOT NULL THEN
    v_liberados := public._liberar_conceptos_proforma_portal(v_proforma.id, v_proforma.organization_id);
  END IF;
  INSERT INTO public.bitacora_actividad (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
  VALUES (v_proforma.organization_id, auth.uid(), COALESCE(v_user_email,''),
          CASE WHEN p_respuesta='aceptada' THEN 'proforma_aceptada_cliente' ELSE 'proforma_rechazada_cliente' END,
          'proformas', p_proforma_id, COALESCE(v_proforma.numero,''),
          jsonb_build_object('proforma_id', p_proforma_id, 'numero', v_proforma.numero,
                             'cliente_id', v_proforma.cliente_id, 'cliente_nombre', v_proforma.cliente_nombre,
                             'respuesta', p_respuesta, 'motivo', v_motivo, 'conceptos_liberados', v_liberados,
                             'origen','portal_cliente'));
  v_tipo := CASE WHEN p_respuesta='aceptada' THEN 'proforma_aceptada' ELSE 'proforma_rechazada' END;
  v_titulo := 'Proforma ' || COALESCE(v_proforma.numero,'') || ' ' ||
              CASE WHEN p_respuesta='aceptada' THEN 'aceptada por el cliente' ELSE 'rechazada por el cliente' END;
  v_mensaje := 'Cliente: ' || COALESCE(v_proforma.cliente_nombre,'N/D') ||
               CASE WHEN v_motivo IS NOT NULL THEN E'\nMotivo: ' || v_motivo ELSE '' END;
  INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  SELECT v_proforma.organization_id, om.user_id, v_tipo, v_titulo, v_mensaje,
         '/proformas/' || p_proforma_id::text, 'proforma', p_proforma_id
    FROM public.organization_members om
   WHERE om.organization_id = v_proforma.organization_id
     AND om.role IN ('admin'::app_role, 'admin_org'::app_role, 'operador'::app_role, 'contador'::app_role);
  RETURN jsonb_build_object('id', p_proforma_id, 'estado_cliente', p_respuesta, 'respondida_at', v_now);
END $$;
--> statement-breakpoint

-- Medio: refrescar_garantia_desde_tarifa (has_any_role_in_org_exact + rls_tenant_scope_ok + embarques vivos)
CREATE OR REPLACE FUNCTION public.refrescar_garantia_desde_tarifa(p_embarque_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_naviera_nombre text;
  v_tarifa_id uuid;
  v_naviera_id uuid;
  v_cond record;
  v_carta_vigente boolean := false;
  v_monto numeric(12,2) := 0;
  v_estado text := 'pendiente';
  v_updated int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  SELECT e.organization_id, e.naviera, e.tarifa_id_aplicada
    INTO v_org, v_naviera_nombre, v_tarifa_id
  FROM public.embarques e
  WHERE e.id = p_embarque_id
    AND e.deleted_at IS NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_EMBARQUE_NO_ENCONTRADO';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org) THEN
    RAISE EXCEPTION 'LC_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['admin','admin_org','operador','super_admin']::public.app_role[],
    v_org
  ) THEN
    RAISE EXCEPTION 'LC_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  -- Resolver naviera desde tarifa o por nombre
  IF v_tarifa_id IS NOT NULL THEN
    SELECT t.naviera_id INTO v_naviera_id
    FROM public.costeo_tarifas t WHERE t.id = v_tarifa_id;
  END IF;
  IF v_naviera_id IS NULL AND v_naviera_nombre IS NOT NULL AND v_naviera_nombre <> '' THEN
    SELECT n.id INTO v_naviera_id FROM public.navieras n
    WHERE lower(n.name) = lower(v_naviera_nombre) LIMIT 1;
  END IF;
  IF v_naviera_id IS NULL THEN
    RETURN 0;
  END IF;
  SELECT * INTO v_cond FROM public.costeo_navieras_condiciones
  WHERE organization_id = v_org AND naviera_id = v_naviera_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  v_carta_vigente := v_cond.tiene_carta_garantia
    AND (v_cond.carta_garantia_vigente_hasta IS NULL OR v_cond.carta_garantia_vigente_hasta >= CURRENT_DATE);
  IF v_carta_vigente THEN
    v_monto := 0;
    v_estado := 'liberado';
  ELSE
    v_monto := COALESCE(v_cond.deposito_contenedor_usd, 0);
    v_estado := 'pendiente';
  END IF;
  UPDATE public.embarque_garantias_contenedor g
     SET monto_deposito_usd = v_monto,
         tiene_carta_garantia = v_carta_vigente,
         naviera_id = v_naviera_id,
         estado = CASE WHEN v_carta_vigente THEN 'liberado' ELSE g.estado END
   WHERE g.embarque_id = p_embarque_id
     AND g.estado = 'pendiente';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;
--> statement-breakpoint

-- Medio: generar_token_proforma (has_any_role_in_org_exact + rls_tenant_scope_ok + deleted_at IS NULL + estado válido)
CREATE OR REPLACE FUNCTION public.generar_token_proforma(p_proforma_id uuid, p_dias_vigencia integer DEFAULT 30) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_proforma public.proformas%ROWTYPE;
  v_token uuid := gen_random_uuid();
  v_expira timestamptz := now() + make_interval(days => GREATEST(1, p_dias_vigencia));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No tienes acceso a esta proforma.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_proforma
    FROM public.proformas
   WHERE id = p_proforma_id
     AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proforma no encontrada.'; END IF;
  IF v_proforma.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_proforma.organization_id) THEN
    RAISE EXCEPTION 'No tienes acceso a esta proforma.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['admin','admin_org','operador','contador','super_admin']::public.app_role[],
    v_proforma.organization_id
  ) THEN
    RAISE EXCEPTION 'No tienes acceso a esta proforma.' USING ERRCODE = '42501';
  END IF;
  IF v_proforma.estado_proforma NOT IN ('pendiente', 'facturada') THEN
    RAISE EXCEPTION 'LC_PROFORMA_ESTADO_INVALIDO: no se puede generar enlace para una proforma %', v_proforma.estado_proforma
      USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.proformas
     SET token_publico = v_token,
         token_expira_at = v_expira,
         updated_at = now()
   WHERE id = p_proforma_id;
  RETURN jsonb_build_object('token', v_token, 'expira_at', v_expira);
END $$;
