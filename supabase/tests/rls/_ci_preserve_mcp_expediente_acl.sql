-- El laboratorio concede EXECUTE a todos los auxiliares tras aplicar las migraciones.
-- Reponer la restricción de 0242 antes de verificar los permisos del MCP.
REVOKE EXECUTE ON FUNCTION public._mcp_documentos(uuid,jsonb),
  public._mcp_envios(uuid,jsonb),
  public._mcp_linea_pagina(public.banco_evidencias,integer,integer,uuid),
  public._mcp_correccion_cobro(uuid,jsonb)
  FROM authenticated, service_role;
