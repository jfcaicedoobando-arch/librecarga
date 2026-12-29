-- Restituir permisos privados después de los grants globales de la base de prueba.
REVOKE ALL ON public.cxc_cfdi_externo FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON public.cxc_cotejo_externo FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_emisor(public.facturas,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_factura_cotejada(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_xml(public.facturas,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_aplicar_nc(public.facturas,public.cxc_cfdi_externo,public.cxc_cfdi_externo,int,text)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.ag09_fiscal(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag09_fiscal(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public._ag09_proteger_rep() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON public.banco_expedientes_cobro FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_desglose(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_soporte(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.banco_expediente_cobro(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_expediente_cobro(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON public.banco_correcciones_lote FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.banco_corregir_lote(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_corregir_lote(uuid,uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public._ag09_historial_lote(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_propuesta_nc(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag09_apunte(public.bbva_movimientos,numeric),
 public._ag09_partidas(uuid,uuid,jsonb),public._ag09_aviso(public.banco_evidencias,jsonb),
 public._ag09_reparto(uuid,uuid,jsonb,boolean),public._ag09_linea(uuid,jsonb),
 public._ag09_comparar_lote(uuid,jsonb,jsonb),public._ag09_posibilidades(public.banco_evidencias,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
