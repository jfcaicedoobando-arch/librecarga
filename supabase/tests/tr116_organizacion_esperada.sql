-- TR116-001. Una organización ficticia. La clave vencida jamás se consulta ni se usa en DML.
BEGIN;
INSERT INTO organizations(id,nombre) VALUES ('50000000-0116-4000-8000-000000000001','Contexto QA local');
INSERT INTO auth.users(id,email) VALUES ('50000000-0116-4000-8000-000000000002','contexto116@example.invalid');
INSERT INTO user_roles(user_id,role) VALUES ('50000000-0116-4000-8000-000000000002','super_admin')
 ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
INSERT INTO puertos(id,code,name,country) VALUES ('50000000-0116-4000-8000-000000000003','QA116','QA116','MX');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"50000000-0116-4000-8000-000000000002","role":"authenticated"}',true);
DO $test$
DECLARE
  org uuid := '50000000-0116-4000-8000-000000000001';
  item uuid := '50000000-0116-4000-8000-000000000003';
  obsoleta uuid := gen_random_uuid();
BEGIN
  PERFORM public.set_super_admin_org(org);
  PERFORM public.busqueda_global_en_org(org, 'QA116', 5);
  PERFORM public.catalogo_activar_en_org(org,'puertos',item,false);
  PERFORM public.catalogo_activar_en_org(org,'puertos',item,false);
  IF public.catalogo_desactivados_en_org(org,'puertos') IS DISTINCT FROM ARRAY[item] THEN RAISE EXCEPTION 'No conservó la desactivación'; END IF;
  BEGIN
    PERFORM public.catalogo_activar_en_org(obsoleta,'puertos',item,true);
    RAISE EXCEPTION 'Se aceptó un contexto desactualizado';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM NOT LIKE 'LC_ORG_CAMBIO:%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.busqueda_global_en_org(obsoleta,'QA116',5);
    RAISE EXCEPTION 'La búsqueda requiere el contexto confirmado';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM NOT LIKE 'LC_ORG_CAMBIO:%' THEN RAISE; END IF;
  END;
  IF public.catalogo_desactivados_en_org(org,'puertos') IS DISTINCT FROM ARRAY[item] THEN RAISE EXCEPTION 'Cambió el registro'; END IF;
  PERFORM public.catalogo_activar_en_org(org,'puertos',item,true);
  IF cardinality(public.catalogo_desactivados_en_org(org,'puertos')) <> 0 THEN RAISE EXCEPTION 'No se reactivó'; END IF;
END $test$;
ROLLBACK;
