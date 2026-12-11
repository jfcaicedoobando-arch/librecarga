-- Eliminar sólo los permisos agregados por el arnés después de las migraciones.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.cierre_embarque_log FROM authenticated;
REVOKE EXECUTE ON FUNCTION
  public._revisar_lote_cobro(uuid, uuid, uuid, text)
FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION
  public.busqueda_global_en_org(uuid, text, integer),
  public.catalogo_desactivados_en_org(uuid, text),
  public.catalogo_activar_en_org(uuid, text, uuid, boolean),
  public.cotizacion_estado_handover_programado(uuid),
  public.cotizacion_programar_handover_revisado(uuid, date, date),
  public.crm_brokers_liquidaciones_revision(uuid),
  public.portal_saldos_facturas_pagadas(uuid[])
FROM service_role;
