-- Fuente canónica de public.soft_delete_record.
CREATE OR REPLACE FUNCTION public.soft_delete_record(_table text, _id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;

REVOKE ALL ON FUNCTION public.soft_delete_record(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_record(text, uuid) TO authenticated, service_role;
