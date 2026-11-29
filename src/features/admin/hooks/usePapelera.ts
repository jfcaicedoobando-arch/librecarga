/**
 * Hook controller para `pages/admin/Papelera.tsx`. Encapsula la query de
 * registros eliminados + mutations de restore/purge. v13.290.0 agrega
 * `counts` (totales por tabla) para mostrar badges en el selector.
 */
import { useState } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/shared";
import {
  listTrash, listTrashCounts, restoreRecord, purgeRecord,
  type SoftTable, type TrashRow, } from "@/features/admin/services";
import { queryKeys } from "@/lib/query";
import { contactosClienteKeys } from "@/lib/query/contactoClienteKeys";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";

import { notifyError } from "@/lib/ui/appFeedback";
export type { SoftTable, TrashRow,  };

export function usePapelera(enabled: boolean) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tabla, setTabla] = useState<SoftTable>("embarques");

  const query = useQuery({
    queryKey: queryKeys.papelera(tabla),
    queryFn: () => listTrash(tabla, 200, 0),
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
      toast({ title: "Registro restaurado" });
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
      toast({ title: "Registro eliminado definitivamente" });
      invalidateAll();
    },
    onError: (e: Error) =>
      notifyError(undefined, { title: "Error al purgar", description: getErrorMessage(e), error: e, method: "FEATURES_ADMIN_HOOKS_USEPAPELERA_2" }),
  });

  return {
    tabla,
    setTabla,
    rows: query.data ?? [],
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
