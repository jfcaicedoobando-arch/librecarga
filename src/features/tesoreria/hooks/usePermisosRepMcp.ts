import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { permisosRepMcp, type AccesoMcp, type SesionAccesoMcp, type TipoPermisoRep } from "../services/mcp";

// La consulta fiscal es independiente de las claves y sus renovaciones.
export function usePermisosRepMcp(sesion: SesionAccesoMcp, activos: AccesoMcp[], tipo: TipoPermisoRep = "sustitucion") {
  const { canEmitirFactura, role } = usePermissions();
  const enabled = !!canEmitirFactura && role !== "super_admin" && activos.some(a => a.preparar);
  const scope = captureAuthDataScope();
  const client = useQueryClient();
  const queryKey = consultaTesoreria(tesoreria.permisosRepMcp(sesion.org, sesion.persona, tipo), scope);
  const consulta = useQuery({
    enabled, queryKey, retry: false, gcTime: 0, refetchInterval: 30_000,
    queryFn: async () => {
      scope.assertCurrent();
      const permisos = await permisosRepMcp(sesion, undefined, tipo);
      scope.assertCurrent();
      return permisos;
    },
  });

  async function cambiar(acceso: string, habilitado: boolean) {
    if (!enabled || !consulta.isSuccess || consulta.isFetching || !activos.some(a => a.id === acceso && a.preparar)) {
      throw new Error("Actualiza las conexiones antes de cambiar el permiso.");
    }
    scope.assertCurrent();
    try {
      const permisos = await permisosRepMcp(sesion, { acceso, habilitado }, tipo);
      scope.assertCurrent();
      await client.cancelQueries({ queryKey });
      scope.assertCurrent();
      client.setQueryData(queryKey, permisos);
    } catch (error) {
      // Si se perdió la respuesta, verifica el estado sin repetir el cambio.
      if (scope.isCurrent()) await consulta.refetch();
      throw error;
    }
  }

  return {
    tipo,
    accesos: enabled && consulta.isSuccess ? consulta.data : undefined,
    error: enabled && consulta.isError,
    actualizando: consulta.isFetching,
    actualizar: () => { if (enabled) void consulta.refetch(); },
    cambiar,
  };
}
