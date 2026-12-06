import { useCallback } from "react";
import { buscarGlobal } from "@/features/search/services";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { useAuth } from "@/lib/contexts/AuthContext";
import type { GlobalSearchResult } from "@/types/search";

/**
 * Hook para búsqueda global. Delega el I/O al search service y filtra por acceso de ruta.
 */
export function useGlobalSearch() {
  const { effectiveRole } = useAuth();
  return useCallback(async (termino: string, limite = 5, signal?: AbortSignal): Promise<GlobalSearchResult[]> => {
    const rows = await buscarGlobal(termino, limite, signal);
    return rows
      .filter((r) => hasRouteAccess(effectiveRole, r.url))
      .map((r) => ({
        id: r.id,
        label: r.label,
        sublabel: r.sublabel,
        type: r.tipo as GlobalSearchResult["type"],
        url: r.url,
      }));
  }, [effectiveRole]);
}
