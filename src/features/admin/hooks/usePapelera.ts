/**
 * Hook controller para `pages/admin/Papelera.tsx`. Encapsula la query de
 * registros eliminados + mutations de restore/purge. v13.290.0 agrega
 * `counts` (totales por tabla) para mostrar badges en el selector.
 */
import { useState } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  listTrash, listTrashCounts, restoreRecord, purgeRecord,
  type SoftTable, type TrashRow, } from "@/features/admin/services";
import { queryKeys } from "@/lib/query";
import { contactosClienteKeys } from "@/lib/query/contactoClienteKeys";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";

import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
export type { SoftTable, TrashRow,  };

export const PAPELERA_PAGE_SIZE = 50;

export function usePapelera(enabled: boolean) {
  const qc = useQueryClient();
  const [tabla, setTablaState] = useState<SoftTable>("embarques");
  const [page, setPage] = useState(0);

  const setTabla = (next: SoftTable) => {
    setTablaState(next);
    setPage(0);
  };

  const query = useQuery({
    queryKey: queryKeys.papelera.pagina(tabla, page),
    queryFn: () => listTrash(tabla, PAPELERA_PAGE_SIZE, page * PAPELERA_PAGE_SIZE),
    enabled,
  });

  const countsQuery = useQuery({
    queryKey: queryKeys.papelera.counts,
    queryFn: () => listTrashCounts(),
    enabled,
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: queryKeys.papelera(tabla) });
    qc.invalidateQueries({ queryKey: queryKeys.papelera.counts });
  };

  const restore = useMutation({
    mutationFn: (id: string) => restoreRecord(tabla, id),
    onMutate: () => tabla,
    onSuccess: (_data, id, tablaRestaurada) => {
      notifySuccess(undefined, { title: "Registro restaurado" });
      if (["embarques", "seguros_embarque", "proveedor_facturas", "conceptos_costo",
        "proveedor_notas_credito", "pagos_proveedor"].includes(tablaRestaurada ?? "")) {
        void invalidateSeguroFacturaDependencies(qc);
      }
      if (tablaRestaurada === "clientes") {
        void qc.invalidateQueries({ queryKey: contactosClienteKeys.porCliente(id) });
      }
      if (tablaRestaurada === "contactos_cliente") {
        void qc.invalidateQueries({ queryKey: contactosClienteKeys.all });
      }
      invalidateAll();
    },
    onError: (e: Error) =>
      notifyError(undefined, { title: "Error al restaurar", description: getErrorMessage(e), error: e, method: "FEATURES_ADMIN_HOOKS_USEPAPELERA_1" }),
  });

  const purge = useMutation({
    mutationFn: (id: string) => purgeRecord(tabla, id),
    onSuccess: () => {
      notifySuccess(undefined, { title: "Registro eliminado definitivamente" });
      invalidateAll();
    },
    onError: (e: Error) =>
      notifyError(undefined, { title: "Error al purgar", description: getErrorMessage(e), error: e, method: "FEATURES_ADMIN_HOOKS_USEPAPELERA_2" }),
  });

  const rows = query.data ?? [];

  return {
    tabla,
    setTabla,
    page,
    setPage,
    pageSize: PAPELERA_PAGE_SIZE,
    hasNextPage: rows.length === PAPELERA_PAGE_SIZE,
    rows,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    counts: countsQuery.data ?? [],
    countsLoading: countsQuery.isLoading,
    countsError: countsQuery.isError,
    countsFetching: countsQuery.isFetching,
    refetchCounts: countsQuery.refetch,
    restore,
    purge,
  };
}
