import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { facturaCanceladaDeProforma, refacturarProforma } from "../services/refacturar";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

export function useFacturaCanceladaDeProforma(proformaId: string, habilitada: boolean) {
  return useQuery({
    queryKey: queryKeys.proformas.facturaCancelada(proformaId),
    queryFn: () => facturaCanceladaDeProforma(proformaId),
    enabled: habilitada,
  });
}

export function useRefacturarProforma(proformaId: string, onSuccess: () => void) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => refacturarProforma(proformaId),
    onSuccess: async (r) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.proformas.all }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosVenta() }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.all }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.single(r.embarque_id) }),
        qc.invalidateQueries({ queryKey: queryKeys.facturacion.bandejaPrefix() }),
      ]);
      notifySuccess(undefined, {
        title: `${r.anterior_numero} quedó cancelada`,
        description: "Revisa los conceptos y genera la proforma nueva.",
      });
      onSuccess();
      navigate(`/embarques/${r.embarque_id}?tab=facturacion`, {
        state: { refacturacion: r },
      });
    },
    onError: (err: unknown) => {
      notifyError(undefined, {
        title: "No se pudo refacturar la proforma",
        description: getErrorMessage(err),
        error: err,
        method: "REFACTURAR_PROFORMA",
      });
    },
  });

}
