/**
 * Hooks de lectura del Portal del Agente de Carga.
 */
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/lib/contexts/AuthContext";
import {
  fetchAgenteContext,
  fetchAgenteTarifas,
  fetchAgenteEmbarques,
  contarEmbarquesActivos,
} from "@/features/portal-agente/services";

export function useAgenteContext() {
  // B-078: no disparar la query hasta que AuthContext resolvió la sesión;
  // el email sirve de respaldo si el roundtrip de auth falla (patrón B-059).
  const { user, loading } = useAuth();
  return useQuery({
    queryKey: queryKeys.portalAgente.context(),
    queryFn: () => fetchAgenteContext(user?.email ?? null),
    enabled: !loading && !!user,
    staleTime: 5 * 60 * 1000,
  });
}

export function useAgenteTarifas() {
  return useQuery({
    queryKey: queryKeys.portalAgente.tarifas(),
    queryFn: fetchAgenteTarifas,
    staleTime: 60 * 1000,
  });
}

export function useAgenteEmbarques(pagina?: number, filtro = "") {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: queryKeys.portalAgente.listaEmbarques(user?.id, pagina, filtro),
    queryFn: () => fetchAgenteEmbarques(pagina, filtro),
    enabled: !!user,
    staleTime: 60_000,
  });
  const paginada = pagina != null;
  return {
    ...query,
    data: paginada ? query.data?.slice(0, 50) : query.data,
    hayMas: paginada && (query.data?.length ?? 0) > 50,
  };
}

export function useAgenteActivos() {
  const { user } = useAuth();
  return useQuery({
    queryKey: queryKeys.portalAgente.activos(user?.id),
    queryFn: contarEmbarquesActivos,
    enabled: !!user,
    staleTime: 60 * 1000,
  });
}
