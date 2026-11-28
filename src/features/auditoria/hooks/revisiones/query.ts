import { useQuery } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { fetchAuditoriaRevisiones } from "@/features/auditoria/services";
import { getCurrentUser } from "@/features/auth/services";
import type { AuditoriaRevision } from "@/features/auditoria/types";
import { useOrgFilter } from "@/hooks/shared";
import { queryKeys } from "@/lib/query";

/**
 * Resuelve el usuario autenticado tolerando ventanas de carrera en el
 * hidratado del AuthContext: si `ctxUser` aún no llegó del React state,
 * cae a `getCurrentUser()` (fuente de verdad). Sólo si ambos fallan
 * lanza "Sesión no válida".
 */
export async function resolveAuthUser(ctxUser: User | null): Promise<User> {
  if (ctxUser) return ctxUser;
  return getCurrentUser();
}

async function buildRevisionesMap(
  organizationId: string,
): Promise<Map<string, AuditoriaRevision>> {
  const list = await fetchAuditoriaRevisiones(organizationId);
  const map = new Map<string, AuditoriaRevision>();
  for (const r of list) {
    map.set(`${r.embarque_id}|${r.regla}|${r.detalle_hash}`, r);
  }
  return map;
}

export function useAuditoriaRevisiones() {
  const { organizationId, orgListo } = useOrgFilter();
  return useQuery({
    queryKey: queryKeys.auditoria.revisionesByOrg(organizationId),
    queryFn: () => buildRevisionesMap(organizationId!),
    enabled: orgListo && !!organizationId,
    // Perf (asesor BD 2026-08-07): este listado era la consulta #1 en tiempo
    // total (9 300 llamadas). Las revisiones cambian sólo cuando el usuario
    // marca un hallazgo, y esas mutaciones invalidan la key explícitamente.
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
