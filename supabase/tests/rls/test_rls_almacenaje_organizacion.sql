-- Almacenaje. El portal opera con las RPC de su cliente. El personal de la
-- plataforma sólo puede leer la organización activa, incluso con otra policy.
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $$
DECLARE
  org_a uuid := gen_random_uuid();
  org_b uuid := gen_random_uuid();
  admin_a uuid := gen_random_uuid();
  plataforma uuid := gen_random_uuid();
  portal uuid := gen_random_uuid();
  cliente uuid := gen_random_uuid();
  vecino uuid := gen_random_uuid();
  externo uuid := gen_random_uuid();
  emb_a uuid := gen_random_uuid();
  emb_vecino uuid := gen_random_uuid();
  emb_b uuid := gen_random_uuid();
  servicio uuid := gen_random_uuid();
  ajeno uuid := gen_random_uuid();
  otro uuid := gen_random_uuid();
  solicitud uuid := gen_random_uuid();
  v_salida jsonb;
  tabla text;
BEGIN
  INSERT INTO public.organizations(id, nombre) VALUES (org_a, 'Almacén A'), (org_b, 'Almacén B');
  INSERT INTO public.user_roles(user_id, role) VALUES
    (plataforma, 'super_admin'), (admin_a, 'admin_org'), (portal, 'cliente');
  INSERT INTO public.organization_members(organization_id, user_id, role) VALUES (org_a, admin_a, 'admin_org');
  INSERT INTO public.clientes(id, nombre, email, organization_id) VALUES
    (cliente, 'Cliente A', 'a@example.invalid', org_a),
    (vecino, 'Otro cliente A', 'vecino@example.invalid', org_a),
    (externo, 'Cliente B', 'b@example.invalid', org_b);
  INSERT INTO public.client_users(cliente_id, user_id, organization_id) VALUES (cliente, portal, org_a);
  INSERT INTO public.embarques(id, expediente, cliente_id, cliente_nombre, organization_id, modo, tipo, estado) VALUES
    (emb_a, 'ELIMP00851', cliente, 'Cliente A', org_a, 'Marítimo', 'Importación', 'Confirmado'),
    (emb_vecino, 'ELIMP00852', vecino, 'Otro cliente A', org_a, 'Marítimo', 'Importación', 'Confirmado'),
    (emb_b, 'ELIMP00853', externo, 'Cliente B', org_b, 'Marítimo', 'Importación', 'Confirmado');
  INSERT INTO public.almacenaje_servicios(id, organization_id, embarque_id, fecha_ingreso_real) VALUES
    (servicio, org_a, emb_a, public.fecha_negocio_mx()),
    (ajeno, org_a, emb_vecino, public.fecha_negocio_mx()),
    (otro, org_b, emb_b, public.fecha_negocio_mx());
  INSERT INTO public.almacenaje_salidas(organization_id, servicio_id, cliente_id, fecha_solicitada, solicitado_por, request_id)
    VALUES (org_b, otro, externo, public.fecha_negocio_mx(), gen_random_uuid(), gen_random_uuid());

  FOREACH tabla IN ARRAY ARRAY['public.almacenaje_servicios','public.almacenaje_salidas'] LOOP
    PERFORM pg_temp.assert(has_table_privilege('authenticated', tabla, 'SELECT')
      AND NOT has_table_privilege('authenticated', tabla, 'INSERT,UPDATE,DELETE')
      AND NOT has_table_privilege('anon', tabla, 'SELECT'), 'Permisos incorrectos de ' || tabla);
  END LOOP;

  PERFORM pg_temp.as_user(portal);
  PERFORM pg_temp.assert(NOT EXISTS (SELECT FROM public.almacenaje_servicios), 'El portal no tiene lectura directa');
  PERFORM pg_temp.assert((SELECT count(*) = 1 AND bool_and(id = servicio) FROM public.portal_almacenajes()),
    'El portal sólo ve el embarque de su propio cliente');
  PERFORM pg_temp.assert(NOT EXISTS (SELECT FROM public.portal_almacenajes(ajeno)), 'El filtro por id respeta cliente');
  BEGIN
    PERFORM public.almacenaje_solicitar_salida(ajeno, public.fecha_negocio_mx(), NULL, gen_random_uuid());
    RAISE EXCEPTION 'Se aceptó una salida para otro cliente';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN
    IF SQLERRM <> 'LC_ALMACEN_NO_ENCONTRADO' THEN RAISE; END IF;
  END;
  v_salida := public.almacenaje_solicitar_salida(servicio, public.fecha_negocio_mx(), NULL, solicitud);
  PERFORM pg_temp.assert((SELECT p.salida->>'id' = v_salida->>'id' FROM public.portal_almacenajes(servicio) p),
    'La solicitud propia aparece en el portal');
  PERFORM pg_temp.assert(NOT EXISTS (SELECT FROM public.almacenaje_salidas), 'El portal sólo consulta salidas vía RPC');
  PERFORM pg_temp.as_postgres();

  PERFORM pg_temp.as_user(admin_a);
  PERFORM pg_temp.assert((SELECT count(*) = 2 FROM public.almacenaje_servicios), 'Personal de A ve sus dos servicios');
  PERFORM pg_temp.assert((SELECT count(*) = 1 AND bool_and(servicio_id = servicio) FROM public.almacenaje_salidas),
    'Personal de A sólo ve su salida');
  PERFORM pg_temp.as_postgres();

  -- La transacción revierte estas dos políticas adicionales al finalizar.
  CREATE POLICY prueba_plataforma ON public.almacenaje_servicios FOR SELECT TO authenticated
    USING (public.has_role(auth.uid(), 'super_admin'::public.app_role));
  CREATE POLICY prueba_plataforma ON public.almacenaje_salidas FOR SELECT TO authenticated
    USING (public.has_role(auth.uid(), 'super_admin'::public.app_role));
  INSERT INTO public.super_admin_org_activa(user_id, organization_id) VALUES (plataforma, org_b);
  PERFORM pg_temp.as_user(plataforma);
  PERFORM pg_temp.assert((SELECT count(*) = 1 AND bool_and(id = otro) FROM public.almacenaje_servicios),
    'Plataforma con B activa sólo lee servicios de B');
  PERFORM pg_temp.assert((SELECT count(*) = 1 AND bool_and(servicio_id = otro) FROM public.almacenaje_salidas),
    'Plataforma con B activa sólo lee salidas de B');
  PERFORM pg_temp.as_postgres();
END $$;
ROLLBACK;
