INSERT INTO public.costeo_agentes (organization_id, proveedor_id, nombre, pais)
SELECT DISTINCT t.organization_id, p.id, p.nombre, COALESCE(p.pais, 'MX')
  FROM public.costeo_tarifas t
  JOIN public.proveedores p ON p.id = t.proveedor_id AND p.organization_id = t.organization_id
 WHERE t.modo = 'Almacenaje'
   AND t.agente_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM public.costeo_agentes a
      WHERE a.organization_id = t.organization_id AND a.proveedor_id = t.proveedor_id
   );

UPDATE public.costeo_tarifas t
   SET agente_id = a.id
  FROM public.costeo_agentes a
 WHERE t.modo = 'Almacenaje'
   AND t.agente_id IS NULL
   AND a.organization_id = t.organization_id
   AND a.proveedor_id = t.proveedor_id;

ALTER TABLE public.costeo_tarifas ALTER COLUMN agente_id SET NOT NULL;
ALTER TABLE public.costeo_tarifas DROP CONSTRAINT IF EXISTS costeo_tarifas_campos_por_modo;
ALTER TABLE public.costeo_tarifas
  ADD CONSTRAINT costeo_tarifas_campos_por_modo CHECK (
    ((modo = 'Marítimo'::text) AND agente_id IS NOT NULL AND naviera_id IS NOT NULL AND ruta_id IS NOT NULL AND tipo_contenedor_id IS NOT NULL)
    OR ((modo = 'Aéreo'::text) AND agente_id IS NOT NULL AND aeropuerto_origen IS NOT NULL AND aeropuerto_destino IS NOT NULL AND aeropuerto_origen <> aeropuerto_destino)
    OR ((modo = 'Terrestre'::text) AND agente_id IS NOT NULL AND submodalidad IS NOT NULL AND ((origen_cp IS NOT NULL) OR (NULLIF(btrim(origen_ciudad), '') IS NOT NULL)) AND ((destino_cp IS NOT NULL) OR (NULLIF(btrim(destino_ciudad), '') IS NOT NULL)))
    OR ((modo = 'Almacenaje'::text) AND agente_id IS NOT NULL AND proveedor_id IS NOT NULL AND almacenaje_unidad_cobro IS NOT NULL AND almacenaje_periodicidad IS NOT NULL)
  );
