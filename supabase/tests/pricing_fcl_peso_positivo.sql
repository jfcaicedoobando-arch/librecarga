-- RC-001/002. Se ejecuta contra el esquema aislado con las mismas reglas y RLS del formulario.
BEGIN;
INSERT INTO public.organizations(id,nombre) VALUES('ad740001-0000-4000-8000-000000000001','Pricing local');
INSERT INTO auth.users(id,email) VALUES('ad740001-0000-4000-8000-000000000002','pricing-local@example.invalid');
INSERT INTO public.organization_members(organization_id,user_id,role)
  VALUES('ad740001-0000-4000-8000-000000000001','ad740001-0000-4000-8000-000000000002','vendedor');
INSERT INTO public.user_roles(user_id,role) VALUES('ad740001-0000-4000-8000-000000000002','vendedor')
  ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"ad740001-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $pruebas$
DECLARE
  oportunidad uuid;
  caso record;
  folio_id uuid;
  rechazo text;
  codigo text;
BEGIN
  INSERT INTO public.crm_empresas(id,organization_id,nombre,created_by)
  VALUES('ad740001-0000-4000-8000-000000000003','ad740001-0000-4000-8000-000000000001','Cuenta de prueba de Pricing',auth.uid());
  oportunidad := (public.crm_empresa_pasar_a_prospecto('ad740001-0000-4000-8000-000000000003')->>'oportunidad_id')::uuid;
  FOR caso IN SELECT * FROM (VALUES
    ('FCL',NULL::boolean,NULL::text,'2,5',NULL::text),
    ('FCL',false,NULL,'1,234.5',NULL),
    ('FCL',NULL,'1x1x1','2.500',NULL),
    ('FCL',false,'1x1x1','2500',NULL),
    ('LCL',NULL,NULL,'100','LC_PRICING_INCOMPLETA: Estibable, Dimensiones'),
    ('LCL',false,'1x1x1','100',NULL),
    ('FCL',NULL,NULL,'2,500','LC_PRICING_PESO_INVALIDO'),
    ('FCL',NULL,NULL,'0','LC_PRICING_PESO_INVALIDO'),
    ('FCL',NULL,NULL,'0.000','LC_PRICING_PESO_INVALIDO'),
    ('FCL',NULL,NULL,'-12','LC_PRICING_PESO_INVALIDO'),
    ('FCL',NULL,NULL,'1,23.5','LC_PRICING_PESO_INVALIDO'),
    ('FCL',NULL,NULL,'a confirmar','LC_PRICING_PESO_INVALIDO')
  ) AS casos(modo,estiba,dimensiones,peso,error) LOOP
    INSERT INTO public.crm_solicitudes_pricing(organization_id,oportunidad_id,solicitante_id,cliente,servicio,submodalidad,tipo_operacion,
      incoterm,sector_economico,imo,commodity,tipo_carga,cantidad,estibable,peso,unidad_medida,dimensiones,origen,pol,destino,pod,volumen_cbm)
    VALUES('ad740001-0000-4000-8000-000000000001',oportunidad,auth.uid(),'Cliente QA','Marítimo',caso.modo,'Importación','FOB',
      'Automotriz',false,'Refacciones','40 HC',1,caso.estiba,caso.peso,'kg',caso.dimensiones,'China','Shanghai','México','Manzanillo',2)
    RETURNING id INTO folio_id;
    rechazo := NULL;
    BEGIN
      PERFORM public.crm_enviar_solicitud_pricing(folio_id);
    EXCEPTION WHEN SQLSTATE '22023' OR SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS rechazo=MESSAGE_TEXT,codigo=RETURNED_SQLSTATE;
    END;
    IF (caso.error IS NULL AND rechazo IS NOT NULL) OR
       (caso.error IS NOT NULL AND (rechazo IS NULL OR strpos(rechazo,caso.error) <> 1 OR
         codigo IS DISTINCT FROM (CASE WHEN caso.error='LC_PRICING_PESO_INVALIDO' THEN '22023' ELSE 'P0001' END))) OR
       (SELECT estado FROM public.crm_solicitudes_pricing WHERE id=folio_id)
        IS DISTINCT FROM (CASE WHEN caso.error IS NULL THEN 'enviada' ELSE 'borrador' END)
    THEN RAISE EXCEPTION 'Estado incorrecto para % con peso %: %', caso.modo,caso.peso,rechazo; END IF;
  END LOOP;
END $pruebas$;
ROLLBACK;
