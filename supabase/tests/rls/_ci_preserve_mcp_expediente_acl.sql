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
