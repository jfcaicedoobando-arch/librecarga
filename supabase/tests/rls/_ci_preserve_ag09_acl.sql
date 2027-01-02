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
REVOKE ALL ON FUNCTION public._ag09_extracto_rep(public.banco_evidencias,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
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
-- Permisos de las fichas y propuestas de depósitos del ERP anterior.
REVOKE ALL ON TABLE public.ag19_facturas FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_ajuste(public.facturas) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_encabezado(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_factura(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_guardar_factura(uuid,uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_consultar_facturas(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.ag19_consultar_facturas(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag19_consultar_facturas(uuid) TO authenticated;
REVOKE ALL ON public.ag19_depositos FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_acceso(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_saldo(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_fuentes(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_resumen(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_presentar(public.ag19_depositos) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_preparar(uuid,uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.ag19_preparar_web(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ag19_preparar_web(uuid,uuid,jsonb,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public._ag19_confirmar(public.ag19_depositos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.ag19_erp(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag19_erp(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public._ag19_mcp(public.mcp_accesos,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._ag19_proteger_apunte() FROM PUBLIC,anon,authenticated,service_role;
-- REP agrupado de cartera externa.
REVOKE ALL ON public.rep_agrupados FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON public.rep_agrupado_documentos FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.mcp_permiso_rep_agrupado(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_permiso_rep_agrupado(uuid,uuid,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public._rep_agrupado_habilitado(public.mcp_accesos) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.rep_agrupado_mcp(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rep_agrupado_mcp(text,text) TO service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_acceso(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_abono(public.bbva_movimientos,public.cuentas_bancarias) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_xml(text,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_previo(uuid,uuid[],text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_originales(public.bbva_movimientos,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_timbre(public.rep_agrupados,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.rep_agrupado(uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rep_agrupado(uuid,uuid,uuid,uuid,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_proteger_cfdi() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_proteger_banco() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._rep_agrupado_estado(uuid,uuid,uuid),public._rep_agrupado_org_lectura(),
 public.banco_reps_agrupados(uuid[]),public.banco_contar_pendientes_pago() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_reps_agrupados(uuid[]),public.banco_contar_pendientes_pago() TO authenticated;
REVOKE ALL ON FUNCTION public._rep_agrupado_admite_extracto(public.bbva_movimientos,public.banco_evidencias)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._banco_reintegro_conciliado(public.bbva_movimientos),
 public.banco_reintegros_conciliados(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_reintegros_conciliados(uuid[]) TO authenticated;
