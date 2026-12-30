/**
 * Hook que consulta los documentos faltantes para que un embarque
 * avance a un estado destino. Usa la RPC `embarque_docs_faltantes`
 * (fuente única compartida con la auditoría) vía servicio.
 */
import { useQuery } from "@tanstack/react-query";
import { fetchDocsFaltantesParaEstado } from "@/features/embarques/services/docsFaltantes";
import { hasRole } from "@/lib/access/permissionMatrix";
import { EDITAR_DOCUMENTOS_EMBARQUE } from "@/lib/access/permissionMatrix.operaciones";
import { useAuth } from "@/lib/contexts/AuthContext";
import { queryKeys } from "@/lib/query";

// embarque_docs_faltantes exige _assert_internal_reader (operaciones o contabilidad).
const LECTORES = [...EDITAR_DOCUMENTOS_EMBARQUE, "contador", "auxiliar_contable"] as const;

/** Estados en los que faltar documentos BLOQUEA el avance (hard). */
// v13.303.22 — `Llegada` deprecado; se mantiene por retro-compatibilidad.
const ESTADOS_BLOQUEANTES = new Set<string>([
  "En Tránsito", "Arribo", "En Aduana", "Llegada", "Entregado", "EIR",
  "Por liquidar", "Cerrado",
]);

export function esEstadoBloqueante(estado: string | null | undefined): boolean {
  return !!estado && ESTADOS_BLOQUEANTES.has(estado);
}

export type VerificacionDocumentalPendiente =
  | { estado: "sin_permiso" }
  | { estado: "consultando" }
  | { estado: "error"; reintentar: () => void };

export interface DocsFaltantesParaEstado {
  faltantes: string[];
  bloqueante: boolean;
  loading: boolean;
  sinVerificar?: VerificacionDocumentalPendiente;
}

export function useDocsFaltantesParaEstado(
  embarqueId: string | undefined,
  estadoDestino: string | null,
): DocsFaltantesParaEstado {
  const { effectiveRole } = useAuth();
  const requerido = !!embarqueId && !!estadoDestino;
  const enabled = requerido && hasRole(LECTORES, effectiveRole);
  const { data, isLoading, isError, fetchStatus, refetch } = useQuery({
    queryKey: queryKeys.embarques.docsFaltantes(embarqueId, estadoDestino),
    queryFn: () => fetchDocsFaltantesParaEstado(embarqueId!, estadoDestino!),
    enabled,
    staleTime: 30_000,
  });

  let sinVerificar: VerificacionDocumentalPendiente | undefined;
  if (requerido && !enabled) sinVerificar = { estado: "sin_permiso" };
  if (enabled) {
    if (fetchStatus === "fetching") sinVerificar = { estado: "consultando" };
    else if (isError || fetchStatus === "paused") {
      sinVerificar = { estado: "error", reintentar: () => { void refetch(); } };
    } else if (data === undefined) sinVerificar = { estado: "consultando" };
  }

  return {
    faltantes: !enabled || sinVerificar ? [] : data ?? [],
    bloqueante: esEstadoBloqueante(estadoDestino),
    loading: isLoading,
    sinVerificar,
  };
}
