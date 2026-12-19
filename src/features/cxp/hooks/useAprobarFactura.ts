import { useMutation, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import {
  aprobarFacturaProveedor,
  AprobacionFacturaError,
} from "@/features/cxp/services/aprobacionFactura";
import { queryKeys } from "@/lib/query";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import { getErrorMessage } from "@/lib/errors";

interface Vars {
  id: string;
  aprobar: boolean;
  motivo?: string;
  expectedUpdatedAt?: string | null;
  /** Contexto opcional para enriquecer el toast (folio, proveedor). */
  folio?: string | null;
  proveedor?: string | null;
}

export function useAprobarFactura() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, aprobar, motivo, expectedUpdatedAt }: Vars) =>
      aprobarFacturaProveedor(id, aprobar, motivo, expectedUpdatedAt),
    onSuccess: (_data, vars) => {
      void invalidateSeguroFacturaDependencies(qc);
      qc.invalidateQueries({ queryKey: queryKeys.cxp.all });
      qc.invalidateQueries({ queryKey: queryKeys.cxp.pendientesAprobacionCount });
      qc.invalidateQueries({ queryKey: queryKeys.cxp.factura(vars.id) });
      qc.invalidateQueries({ queryKey: queryKeys.bandejas.all });
      qc.invalidateQueries({ queryKey: queryKeys.proveedores.all });
      // v13.493.0 — al rechazar, la factura suelta el embarque y sus conceptos de
      // costo vuelven a quedar pendientes de factura: refrescar el expediente.
      if (!vars.aprobar) {
        qc.invalidateQueries({ queryKey: queryKeys.embarques.all });
        qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosCosto() });
        qc.invalidateQueries({ queryKey: queryKeys.cxp.facturasEntrantes });
      }

      // Aprobar/rechazar impacta egresos del mes en el Dashboard Ejecutivo. v13.300.33.
      invalidateProfitDependencies(qc);

      const ctx = [vars.folio, vars.proveedor].filter(Boolean).join(" · ");
      notifySuccess(undefined, {
        title: vars.aprobar ? "Factura aprobada" : "Factura rechazada",
        description: ctx
          ? `${ctx} — ${vars.aprobar ? "quedó lista para programar pago." : "se canceló y liberó el embarque; sus costos volvieron a pendientes de factura."}`
          : vars.aprobar
            ? "La factura quedó lista para programar pago."
            : "Se canceló y liberó el embarque; sus costos volvieron a pendientes de factura.",

      });
    },
    onError: (error: Error, vars) => {
      const isDomain = error instanceof AprobacionFacturaError;
      const code = isDomain ? (error as AprobacionFacturaError).code : "UNKNOWN";
      notifyError(undefined, {
        title: vars.aprobar
          ? "No se pudo aprobar la factura"
          : "No se pudo rechazar la factura",
        description: getErrorMessage(error),
        error,
        errorCode: code,
        method: "APROBAR_FACTURA_PROVEEDOR",
        context: { facturaId: vars.id, aprobar: vars.aprobar },
      });
    },
  });
}
