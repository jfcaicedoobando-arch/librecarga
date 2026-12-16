/**
 * Hooks de proformas: solo orquestación de React Query (cache + toasts).
 * La lógica de negocio vive en `services/proformaServices.ts` y `lib/domain/proforma.ts`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrgFilter } from "@/hooks/shared";
import { useTasaIVA } from "@/features/catalogos/hooks";
import { queryKeys } from "@/lib/query";
import {
  crearProforma as svcCrear,
  eliminarProforma as svcEliminar,
  fetchProformasTodas,
  fetchProformasEmbarque,
  
  type CrearProformaParams,
  type EliminarProformaParams,
  type ProformaConFactura,
  type ProformaRow,
} from "@/features/proformas/services";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

// Re-export tipos para que componentes/pages no tengan que importar del service.
export type { ProformaConFactura,  ProformaRow };

// ──────────────────────────────────────────────────────────────────────────────
// Queries
// ──────────────────────────────────────────────────────────────────────────────

export function useProformasEmbarque(embarqueId?: string) {
  const tasaIva = useTasaIVA();
  return useQuery({
    queryKey: queryKeys.proformas.embarque(embarqueId, tasaIva),
    enabled: !!embarqueId,
    queryFn: () => fetchProformasEmbarque(embarqueId!, tasaIva),
    staleTime: 30_000,
  });
}

/**
 * Listado completo de proformas de la organización (pendientes, aprobadas y
 * facturadas). Los filtros por estado se aplican en la UI (`useTabProformasState`).
 */
export function useProformas() {
  const { organizationId } = useOrgFilter();
  const tasaIva = useTasaIVA();
  return useQuery({
    queryKey: queryKeys.proformas.aprobadas(organizationId, tasaIva),
    enabled: !!organizationId,
    queryFn: () => fetchProformasTodas(organizationId!, tasaIva),
    staleTime: 30_000,
  });
}


// ──────────────────────────────────────────────────────────────────────────────
// Mutations
// ──────────────────────────────────────────────────────────────────────────────

/** Invalida todas las queries impactadas por cambios en proformas. */
function invalidateProformaCaches(qc: ReturnType<typeof useQueryClient>, embarqueId?: string | null) {
  qc.invalidateQueries({ queryKey: queryKeys.proformas.all });
  qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosVenta() });
  qc.invalidateQueries({ queryKey: queryKeys.embarques.all });
  qc.invalidateQueries({ queryKey: queryKeys.facturacion.bandejaPrefix() });
  if (embarqueId) {
    qc.invalidateQueries({ queryKey: queryKeys.proformas.embarque(embarqueId) });
    qc.invalidateQueries({ queryKey: queryKeys.embarques.detail(embarqueId) });
    qc.invalidateQueries({ queryKey: queryKeys.embarques.single(embarqueId) });
  }
}

export function useCrearProforma() {
  const queryClient = useQueryClient();
  const { organizationId } = useOrgFilter();
  return useMutation({
    mutationFn: (params: Omit<CrearProformaParams, "organizationId">) => {
      if (!organizationId) throw new Error("Organización no disponible");
      return svcCrear({ ...params, organizationId });
    },
    onSuccess: (proforma) => {
      notifySuccess(undefined, { title: `Proforma ${proforma.numero} generada (pendiente de revisión)` });
      invalidateProformaCaches(queryClient, proforma.embarque_id);
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo generar proforma", description: getErrorMessage(error), error, method: "CREATE_PROFORMA" });
    },
  });
}


/** Mensaje que devuelve `soft_delete_record` cuando la fila ya está en papelera. */
const YA_BORRADA = "Registro no encontrado o ya borrado";

export function useEliminarProforma() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: EliminarProformaParams & { numero: string }) =>
      svcEliminar(params).then(() => params),
    onSuccess: (params) => {
      notifySuccess(undefined, { title: "Proforma cancelada; los conceptos quedaron libres" });
      invalidateProformaCaches(queryClient, params.embarqueId);
    },
    onError: (error: Error, params) => {
      // Fila fantasma: la proforma ya estaba en papelera y la lista venía de
      // caché. Se refresca en vez de mostrar un error técnico.
      if (error.message.includes(YA_BORRADA)) {
        notifyWarning(undefined, {
          title: "Esta proforma ya había sido eliminada; se actualizó la lista",
        });
        invalidateProformaCaches(queryClient, params.embarqueId);
        return;
      }
      // v13.334.8 — Candado de embarque cerrado (trigger BD). Mensaje claro en
      // lugar del texto técnico por si el estado cambió en otra pestaña.
      if (/edición bloqueada|embarque Cerrado/i.test(error.message)) {
        notifyError(undefined, {
          title: "Embarque cerrado: no se puede eliminar la proforma",
          description: "Reabre el embarque desde la pestaña Cierre e inténtalo de nuevo.",
          error,
          method: "DELETE_PROFORMA",
        });
        return;
      }
      notifyError(undefined, { title: "No se pudo eliminar proforma", description: getErrorMessage(error), error, method: "DELETE_PROFORMA" });
    },
  });
}


