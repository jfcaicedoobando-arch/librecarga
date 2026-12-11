-- OP116-002. Agente externo sin membresía interna, tarifa aérea aprobada propia.
BEGIN;
\i supabase/tests/rls/_helpers.sql
DO $tramos$
DECLARE
  fx record; u uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  ag uuid := gen_random_uuid(); tarifa uuid := gen_random_uuid(); r record;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('OP116-AGENTE');
  PERFORM pg_temp.seed_auth_user(u);
  INSERT INTO public.user_roles(user_id,role) VALUES(u,'agente_carga');
  INSERT INTO public.proveedores(id,organization_id,nombre,tipo,categoria)
    VALUES(p,fx.org_a,'Proveedor aéreo','Agente de Carga','Logistico');
  INSERT INTO public.costeo_agentes(id,organization_id,proveedor_id,nombre,pais,dias_credito,activo)
    VALUES(ag,fx.org_a,p,'Agente aéreo','MX',30,true);
  INSERT INTO public.agente_users(user_id,agente_id,organization_id) VALUES(u,ag,fx.org_a);
  INSERT INTO public.aeropuertos(iata,nombre) VALUES('MEX','Origen'),('LAX','Destino') ON CONFLICT (iata) DO NOTHING;
  INSERT INTO public.costeo_tarifas(id,organization_id,agente_id,modo,aeropuerto_origen,aeropuerto_destino,
      moneda,flete_base,vigente_desde,vigente_hasta,estado,estado_aprobacion)
    VALUES(tarifa,fx.org_a,ag,'Aéreo','MEX','LAX','USD',5,current_date,current_date+30,'vigente','vigente');
  INSERT INTO public.costeo_tarifa_tramos(tarifa_id,organization_id,desde_kg,precio)
    VALUES(tarifa,fx.org_a,45,4),(tarifa,fx.org_a,100,3);
  INSERT INTO public.costeo_tarifa_recargos(tarifa_id,organization_id,concepto,lado,monto,minimo,proveedor,ambito,aplica_impuesto,moneda)
    VALUES(tarifa,fx.org_a,'Manejo','origen',35,10,'Proveedor aéreo','local',true,'MXN');
  PERFORM pg_temp.as_user(u);
  SELECT t.flete_base, array_agg(b.precio ORDER BY b.desde_kg) precios, max(c.monto) cargo
    INTO STRICT r FROM public.costeo_tarifas t
      JOIN public.costeo_tarifa_tramos b ON b.tarifa_id=t.id
      JOIN public.costeo_tarifa_recargos c ON c.tarifa_id=t.id
    WHERE t.id=tarifa AND c.aplica_impuesto AND c.ambito='local' AND c.minimo=10
    GROUP BY t.id;
  PERFORM pg_temp.assert(r.flete_base=5 AND r.precios=ARRAY[4,3]::numeric[] AND r.cargo=35,
    'OP116-002: el agente debe recuperar los dos tramos y el recargo de su tarifa aprobada');
  RAISE NOTICE 'RESULTADO OP116-002 tarifa propia vigente con dos tramos y recargo';
END $tramos$;
ROLLBACK;
