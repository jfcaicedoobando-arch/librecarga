-- =============================================================
-- rev1_org_less_y_rechazo_doc.sql · Remediación informe 2026-08-22
--
--   · CASO 1 — is_org_member() nunca devuelve NULL (guard fail-closed).
--              Antes: usuario sin organización -> NULL -> `IF NOT ...` no
--              disparaba y el candado cross-tenant quedaba abierto (B-1).
--   · CASO 2 — rechazar_documento_embarque llama _assert_writer con el org
--              del documento; antes usaba el overload inexistente sin
--              argumentos y fallaba con 42883 en cada llamada (B-3).
--   · CASO 3 — el motivo de rechazo exige >= 10 caracteres (igual al front).
--
-- Todo el fixture vive dentro de BEGIN…ROLLBACK: no ensucia el snapshot.
--
-- Ejecución manual:
--   psql "$SUPABASE_DB_URL" -f supabase/tests/rev1_org_less_y_rechazo_doc.sql
-- =============================================================

BEGIN;

-- -------------------------------------------------------------
-- CASO 1: la firma de is_org_member es fail-closed (no NULL)
-- -------------------------------------------------------------
DO $caso1$
DECLARE
  v_src text := pg_get_functiondef('public.is_org_member(uuid)'::regprocedure);
BEGIN
  IF v_src !~* 'COALESCE' THEN
    RAISE EXCEPTION
      'CASO 1 FALLÓ: is_org_member sigue sin COALESCE; un usuario sin organización obtiene NULL y el guard no dispara';
  END IF;
  RAISE NOTICE 'CASO 1 OK: is_org_member es fail-closed (sin NULL)';
END
$caso1$ LANGUAGE plpgsql;

-- -------------------------------------------------------------
-- CASO 1b: ninguna función SECURITY DEFINER debe confiar en la
-- lógica trivaluada `IF NOT public.is_org_member(...)` sin el
-- helper corregido. Se documenta el conteo para vigilar el patrón.
-- -------------------------------------------------------------
DO $caso1b$
DECLARE
  v_n int;
BEGIN
  SELECT count(*) INTO v_n
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND pg_get_functiondef(p.oid) ~ 'NOT\s+public\.is_org_member';

  RAISE NOTICE 'CASO 1b: % funciones usan el patrón `NOT is_org_member` (seguro sólo con el helper fail-closed)', v_n;
END
$caso1b$ LANGUAGE plpgsql;

-- -------------------------------------------------------------
-- CASO 2 y 3: rechazar_documento_embarque
-- -------------------------------------------------------------
DO $fixture$
DECLARE
  v_org uuid := 'a1a1a1a1-1111-1111-1111-111111111111';
  v_cli uuid := 'a1a1a1a1-4444-4444-4444-444444444444';
  v_emb uuid := 'a1a1a1a1-2222-2222-2222-222222222222';
  v_doc uuid := 'a1a1a1a1-3333-3333-3333-333333333333';
BEGIN
  INSERT INTO public.organizations (id, nombre)
  VALUES (v_org, 'Test Org Rev1')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.clientes (id, organization_id, nombre, rfc, email)
  VALUES (v_cli, v_org, 'Test Cli Rev1', 'XAXX010101000', 'rev1@test.mx')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.embarques (id, organization_id, cliente_id, expediente, estado, modo, tipo)
  VALUES (v_emb, v_org, v_cli, 'ELREV00001', 'Confirmado', 'Marítimo', 'Importación')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.documentos_embarque
    (id, organization_id, embarque_id, nombre, estado)
  VALUES (v_doc, v_org, v_emb, 'BL Master', 'Recibido')
  ON CONFLICT (id) DO NOTHING;
END
$fixture$ LANGUAGE plpgsql;


-- CASO 2: la RPC ya no revienta con 42883 (undefined_function).
DO $caso2$
DECLARE
  v_doc uuid := 'a1a1a1a1-3333-3333-3333-333333333333';
BEGIN
  BEGIN
    PERFORM public.rechazar_documento_embarque(v_doc, 'Documento ilegible, favor de reenviar');
    RAISE NOTICE 'CASO 2 OK: la RPC ejecutó sin 42883';
  EXCEPTION
    WHEN undefined_function THEN
      RAISE EXCEPTION 'CASO 2 FALLÓ: sigue llamando _assert_writer sin argumentos (42883): %', SQLERRM;
    WHEN insufficient_privilege THEN
      RAISE NOTICE 'CASO 2 OK: la RPC resolvió con error de permiso esperado (%)', SQLSTATE;
    WHEN no_data_found THEN
      IF SQLERRM NOT LIKE 'LC_DOC_INEXISTENTE:%' THEN
        RAISE;
      END IF;
      RAISE NOTICE 'CASO 2 OK: la RPC resolvió con error esperado (%)', SQLSTATE;
    WHEN raise_exception THEN
      IF SQLERRM !~* '(autoriz|permiso|sesi[oó]n|autentic|organiza|rol|escritura|writer)' THEN
        RAISE;
      END IF;
      RAISE NOTICE 'CASO 2 OK: la RPC resolvió con error de negocio/permiso esperado (%)', SQLSTATE;
  END;
END
$caso2$ LANGUAGE plpgsql;

-- CASO 3: el cuerpo exige motivo >= 10 caracteres, protege documentos
-- Validado y pasa el organization_id a _assert_writer.
DO $caso3$
DECLARE
  v_src text := pg_get_functiondef('public.rechazar_documento_embarque(uuid, text)'::regprocedure);
BEGIN
  IF v_src !~ '_assert_writer\(v_doc\.organization_id\)' THEN
    RAISE EXCEPTION 'CASO 3 FALLÓ: _assert_writer no recibe el organization_id del documento';
  END IF;
  IF v_src !~ 'LC_MOTIVO_REQUERIDO' OR v_src !~ '< 10' THEN
    RAISE EXCEPTION 'CASO 3 FALLÓ: falta el mínimo de 10 caracteres en el motivo';
  END IF;
  IF v_src !~ 'LC_DOC_VALIDADO' THEN
    RAISE EXCEPTION 'CASO 3 FALLÓ: no protege documentos ya validados';
  END IF;
  RAISE NOTICE 'CASO 3 OK: motivo >= 10, candado de Validado y writer por organización';
END
$caso3$ LANGUAGE plpgsql;


-- -------------------------------------------------------------
-- CASO 4: sin `created_by` en el embarque, el rechazo notifica a los
-- administradores de la organización (antes nadie era avisado).
-- -------------------------------------------------------------
DO $caso4$
DECLARE
  v_src text := pg_get_functiondef('public.rechazar_documento_embarque(uuid, text)'::regprocedure);
BEGIN
  IF v_src !~ 'organization_members' THEN
    RAISE EXCEPTION 'CASO 4 FALLÓ: falta el fallback de notificación a administradores cuando created_by es NULL';
  END IF;
  RAISE NOTICE 'CASO 4 OK: fallback de notificación a administradores presente';
END
$caso4$ LANGUAGE plpgsql;

-- -------------------------------------------------------------
-- CASO 5: liberar proformas exige rol financiero por organización,
-- no sólo membresía.
-- -------------------------------------------------------------
DO $caso5$
DECLARE
  v_src text := pg_get_functiondef(
    'public.revertir_proforma_al_cancelar_sustitucion(uuid)'::regprocedure);
BEGIN
  IF v_src !~ 'has_any_role_in_org' THEN
    RAISE EXCEPTION 'CASO 5 FALLÓ: la reversión de proformas no valida rol financiero por organización';
  END IF;
  IF v_src !~ 'LC_ROL_INSUFICIENTE' THEN
    RAISE EXCEPTION 'CASO 5 FALLÓ: falta el código LC_ROL_INSUFICIENTE en la reversión de proformas';
  END IF;
  RAISE NOTICE 'CASO 5 OK: rol financiero requerido para liberar proformas';
END
$caso5$ LANGUAGE plpgsql;

ROLLBACK;

