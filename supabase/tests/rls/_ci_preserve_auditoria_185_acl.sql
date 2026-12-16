-- Restablecer los permisos privados de los auxiliares y triggers de 0182 y 0183.
REVOKE EXECUTE ON FUNCTION public._refact_validar_abono(public.pagos_factura),
  public._totales_cierre_embarque(uuid,uuid),
  public._proforma_validar_embarque_operativo(),
  public.embarques_assert_cancelacion_sin_cxc_cxp() FROM authenticated, service_role;
