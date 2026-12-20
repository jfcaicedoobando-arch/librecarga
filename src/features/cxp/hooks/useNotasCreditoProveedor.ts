import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMutationWithFeedback } from "@/hooks/shared";
import { queryKeys } from "@/lib/query";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import { notifyError } from "@/lib/ui/appFeedback";
import { subirArchivosNcProveedor } from "@/features/cxp/services";
import {
  aplicarNotaCredito,
  aprobarNotaCredito,
  cancelarNotaCredito,
  crearNotaCreditoProveedor,
  fetchNotasCreditoFactura,
} from "@/features/cxp/services/proveedorNotasCredito";
import type { TablesInsert } from "@/integrations/supabase/types";

export function useNotasCreditoFactura(facturaId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.cxp.notasCredito(facturaId ?? ""),
    queryFn: () => fetchNotasCreditoFactura(facturaId as string),
    enabled: !!facturaId,
    staleTime: 30_000,
  });
}

/**
 * Invalida ambas caches: la lista de NCs del facturaId y el árbol `cxp.all`.
 * El wrapper solo acepta keys estáticas, así que el invalidate específico por
 * factura se hace vía `onSuccess` extra (facturaId está fuera de las vars).
 */
function useInvalidateNc(facturaId: string | undefined) {
  const qc = useQueryClient();
  return () => {
    void invalidateSeguroFacturaDependencies(qc);
    invalidateProfitDependencies(qc);
    qc.invalidateQueries({ queryKey: queryKeys.tesoreria.all });
    if (facturaId) qc.invalidateQueries({ queryKey: queryKeys.cxp.notasCredito(facturaId) });
  };
}

export function useCrearNotaCredito(facturaId: string | undefined) {
  const invalidateNc = useInvalidateNc(facturaId);
  return useMutationWithFeedback({
    mutationFn: (payload: TablesInsert<"proveedor_notas_credito">) =>
      crearNotaCreditoProveedor(payload),
    // Ola 12 · R3P-02: la NC descuenta saldo en el proveedor 360.
    invalidate: [queryKeys.cxp.all, queryKeys.proveedores.all, queryKeys.proveedorFacturas.all, queryKeys.bandejas.all],
    successTitle: "Nota de crédito registrada",
    errorTitle: "No se pudo registrar la NC",
    errorMethod: "CREAR_NC_PROVEEDOR",
    onSuccess: () => invalidateNc(),
  });
}

export function useAplicarNotaCredito(facturaId: string | undefined) {
  const invalidateNc = useInvalidateNc(facturaId);
  return useMutationWithFeedback({
    mutationFn: (id: string) => aplicarNotaCredito(id),
    // Ola 12 · R3P-02: la NC descuenta saldo en el proveedor 360.
    invalidate: [queryKeys.cxp.all, queryKeys.proveedores.all, queryKeys.proveedorFacturas.all, queryKeys.bandejas.all],
    successTitle: "Nota de crédito aplicada",
    errorTitle: "No se pudo aplicar la NC",
    errorMethod: "APLICAR_NC_PROVEEDOR",
    onSuccess: () => invalidateNc(),
  });
}

export function useAprobarNotaCredito(facturaId: string | undefined) {
  const invalidateNc = useInvalidateNc(facturaId);
  return useMutationWithFeedback({
    mutationFn: (id: string) => aprobarNotaCredito(id),
    // Ola 12 · R3P-02: la NC descuenta saldo en el proveedor 360.
    invalidate: [queryKeys.cxp.all, queryKeys.proveedores.all, queryKeys.proveedorFacturas.all, queryKeys.bandejas.all],
    successTitle: "Nota de crédito aprobada",
    errorTitle: "No se pudo aprobar la NC",
    errorMethod: "APROBAR_NC_PROVEEDOR",
    onSuccess: () => invalidateNc(),
  });
}

export function useCancelarNotaCredito(facturaId: string | undefined) {
  const invalidateNc = useInvalidateNc(facturaId);
  return useMutationWithFeedback({
    mutationFn: (id: string) => cancelarNotaCredito(id),
    // Ola 12 · R3P-02: la NC descuenta saldo en el proveedor 360.
    invalidate: [queryKeys.cxp.all, queryKeys.proveedores.all, queryKeys.proveedorFacturas.all, queryKeys.bandejas.all],
    successTitle: "Nota de crédito cancelada",
    errorTitle: "No se pudo cancelar la NC",
    errorMethod: "CANCELAR_NC_PROVEEDOR",
    onSuccess: () => invalidateNc(),
  });
}

export function useSubirArchivosNcProveedor(facturaId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof subirArchivosNcProveedor>[0]) =>
      subirArchivosNcProveedor(params),
    onSuccess: () => {
      if (facturaId) {
        void qc.invalidateQueries({ queryKey: queryKeys.cxp.notasCredito(facturaId) });
      }
    },
    onError: (uploadErr) => {
      notifyError(undefined, {
        title: "NC registrada, pero no se pudieron subir los adjuntos.",
        error: uploadErr,
        method: "DIALOG_NC_PROV_UPLOAD",
      });
    },
  });
}
