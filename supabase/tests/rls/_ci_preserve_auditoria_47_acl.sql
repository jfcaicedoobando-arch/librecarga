-- Restore the exact forward ACLs after the CI blanket function grants.
REVOKE EXECUTE ON FUNCTION public._demora_guardar_generacion() FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guardar_umbrales_reconciliacion(uuid,numeric,numeric),
  public.ejecutar_pago_programado_revisado(uuid,uuid,date,numeric,text,text,uuid,numeric,text),
  public.pricing_vinculo_cliente_disponible(),
  public.estado_bandeja_pricing(public.crm_solicitudes_pricing) FROM service_role;
