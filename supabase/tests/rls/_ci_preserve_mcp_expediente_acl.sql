-- El laboratorio concede EXECUTE a todos los auxiliares tras aplicar las migraciones.
-- Reponer la restricción de 0242 antes de verificar los permisos del MCP.
REVOKE EXECUTE ON FUNCTION public._mcp_documentos(uuid,jsonb),
  public._mcp_envios(uuid,jsonb),
  public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid),
  public._mcp_correccion_cobro(uuid,jsonb)
  FROM authenticated, service_role;

-- Restaurar exclusivamente los permisos que el GRANT general del laboratorio
-- añadió a la lectura de expedientes y a las decisiones personales de compras.
REVOKE EXECUTE ON FUNCTION public._mcp_consulta_0258(uuid,jsonb),
  public._mcp_resumen_0258(uuid,jsonb), public._ag09_partidas_0258(uuid,uuid,jsonb),
  public._ag06_reasignacion(uuid,uuid,uuid,uuid), public._ag06_pago_resumen(uuid,jsonb),
  public._ag06_factura(uuid,uuid), public._ag06_consulta(uuid,jsonb),
  public._ag06_documentos(uuid,public.bbva_movimientos), public._ag06_remesa(uuid,jsonb),
  public._ag06_captura(uuid,jsonb) FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.ag06_reasignar(uuid,uuid,uuid,text,text,uuid),
  public.ag06_pago_historico(uuid,jsonb,text,uuid,boolean),
  public.ag06_propuesta(uuid,text,text,uuid) FROM service_role;

-- El alta histórica sólo se opera a través de la RPC del usuario autorizado.
REVOKE ALL ON TABLE public.fx_traspasos FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public._mcp_consulta_antes_fx(uuid,jsonb),
  public._mcp_resumen_antes_fx(uuid,jsonb), public._fx_publicar(jsonb),
  public._fx_reservar(uuid,jsonb), public._fx_decidir(uuid,text,jsonb),
  public._fx_proteger(), public._fx_lineas(uuid,date,date), public._fx_extremo(public.banco_evidencias),
  public._fx_periodo(uuid,date,uuid,uuid), public._fx_par(public.banco_evidencias),
  public._fx_pares(uuid,jsonb), public._fx_vista(uuid,jsonb), public._fx_bloquear(uuid,uuid,uuid),
  public._fx_detalle(uuid,uuid), public._fx_aplicar(uuid,jsonb,text,uuid), public._fx_revertir(uuid,uuid,text,text)
  FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.fx_traspaso(text,jsonb) FROM service_role;
REVOKE ALL ON FUNCTION public._fx_evidencia_vigente(uuid,date,date),
  public._fx_concepto_bbva(public.banco_evidencias), public._fx_contraparte_previa(uuid),
  public._fx_apunte_existente(uuid,public.banco_evidencias),
  public._apuntes_extracto_vista(uuid,uuid,jsonb), public._apuntes_extracto_aplicar(uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;

REVOKE EXECUTE ON FUNCTION public._mcp_revision_individual(uuid,jsonb),
  public._mcp_aplicar_revision_individual(public.mcp_solicitudes) FROM authenticated, service_role;

-- Reponer el aislamiento de las fotos y del ejecutor interno tras el GRANT del laboratorio.
REVOKE ALL ON TABLE public.embarque_consolidaciones FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public._ag18_foto(uuid,uuid[],uuid[]), public._ag18_compra(uuid,uuid,uuid,uuid),
  public._ag18_vista(uuid,jsonb), public._ag18_revisar(uuid,text,jsonb),
  public._ag18_ejecutar(public.mcp_solicitudes) FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.embarque_consolidacion(uuid,uuid) FROM service_role;

-- La fusión documental requiere la sesión del administrador de la organización.
REVOKE EXECUTE ON FUNCTION public._consolidacion_documental_admin(uuid),
  public._consolidacion_documental_vista(uuid,uuid,uuid),
  public._embarque_consolidado_documental_inmutable(),
  public._adjunto_consolidado_documental_inmutable() FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.previsualizar_consolidacion_documental(uuid,uuid,uuid),
  public.consolidar_embarques_documental(uuid,uuid,uuid,text,text) FROM service_role;

-- Conservar los permisos de sesión en la auditoría y la fusión complementaria.
REVOKE EXECUTE ON FUNCTION public.seguimiento_auditoria_embarque(uuid,text,text,uuid),
  public.previsualizar_consolidacion_complementaria(uuid,uuid,uuid,jsonb),
  public.consolidar_embarques_complementaria(uuid,uuid,uuid,jsonb,text,text),
  public.atribucion_costos_conciliacion(uuid) FROM service_role;
