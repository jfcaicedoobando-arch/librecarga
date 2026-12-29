-- Restaurar la superficie privada de 0244 tras las concesiones globales del laboratorio.
REVOKE ALL ON public.sustituciones_rep FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.sustituciones_rep TO service_role;
REVOKE ALL ON FUNCTION public._sustitucion_rep_paso(), public._sustitucion_rep_guard(), public._sustitucion_rep_cerrar()
  FROM PUBLIC,anon,authenticated;

REVOKE ALL ON FUNCTION public._sustitucion_rep_folio() FROM PUBLIC,anon,authenticated,service_role;

-- El conector deriva el ámbito por la RPC de servicio.
REVOKE ALL ON public.mcp_propuestas_rep FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public._mcp_rep_banco(public.pagos_factura),public._mcp_rep_fuente(uuid,uuid,uuid),
 public._mcp_rep_estado(public.mcp_accesos,jsonb),public._mcp_rep_preparar(public.mcp_accesos,jsonb),
 public._mcp_rep_guard(),public.mcp_validar_propuesta_rep(uuid,uuid,uuid,uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_validar_propuesta_rep(uuid,uuid,uuid,uuid,text) TO service_role;

-- Privilegios independientes de revisión bancaria.
REVOKE ALL ON FUNCTION public._lote_pendiente(uuid,uuid,uuid),public._guardar_vinculo_lote(),
 public._lote_revision(uuid,uuid),public._lote_consultar(uuid,jsonb),public.banco_revisar_lote(uuid,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.banco_revisar_lote(uuid,text,text) TO authenticated;

-- Diagnóstico fiscal privado y validación dentro de la transacción.
REVOKE ALL ON FUNCTION public._rep_validar_fiscal(jsonb,jsonb,boolean),public._sustitucion_rep_fiscal(),
 public._mcp_rep_fuente_v2(uuid,uuid,uuid),public.rep_fuente_fiscal(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rep_fuente_fiscal(uuid,uuid,uuid) TO service_role;

-- Los controles del canal fiscal son privados y cada RPC pertenece a un solo rol.
REVOKE ALL ON FUNCTION public._mcp_rep_habilitado(public.mcp_accesos), public._mcp_rep_canal()
 FROM authenticated,service_role;
REVOKE ALL ON FUNCTION public.mcp_rep_contexto(text,uuid,uuid,uuid,uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.mcp_permiso_rep(uuid,uuid,boolean) FROM service_role;
