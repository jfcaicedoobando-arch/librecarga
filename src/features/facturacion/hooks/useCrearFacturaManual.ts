/**
 * Mutación: crear factura manual + (opcional) timbrar al instante.
 */
import { TimbradoRecuperacionError } from "../services/timbradoRecuperacion";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { notifySuccess, notifyInfo } from "@/lib/ui/appFeedback";
import {
  crearFacturaManual,
  type CrearFacturaManualInput,
} from "@/features/facturacion/services/facturaManual";
import { emitirFacturapi } from "@/features/facturacion/services/facturapi";
import { esPendiente } from "@/features/facturacion/services/timbradoPendiente";
import { facturas as facturasKeys, facturacion as facturacionKeys, estadoCuenta } from "@/features/facturacion/queryKeys";
import { notifyError } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import { invalidateHuecoFacturacion } from "@/features/facturacion/hooks/invalidateHuecoFacturacion";
import { tituloTimbrado } from "@/features/facturacion/utils/uuidCorto";
import { getErrorMessage } from "@/lib/errors";
import { validarTimbradoFacturaManual } from "../services/validarTimbradoFacturaManual";
import { descripcionTimbradoExitoso } from "../utils/usoCfdiTimbrado";

export interface CrearFacturaManualVars {
  input: CrearFacturaManualInput;
  timbrarAlGuardar: boolean;
}

export function useCrearFacturaManual() {
  const qc = useQueryClient();
  return useMutation({
    retry: false,
    mutationKey: queryKeys.facturacion.facturaManual,
    mutationFn: async (vars: CrearFacturaManualVars) => {
      // Validar antes de cualquier INSERT: una combinación ya inválida no debe crear un borrador residual.
      if (vars.timbrarAlGuardar) await validarTimbradoFacturaManual(vars.input);
      const facturaId = await crearFacturaManual(vars.input);
      if (vars.timbrarAlGuardar) {
        const res = await emitirFacturapi(facturaId);
        // 202 pendiente: el proveedor sigue recuperando el timbre. NO es error
        // (reintentar duplicaría el CFDI) ni éxito con folio.
        if (esPendiente(res)) {
          return { facturaId, timbrada: false as const, pendiente: res.message };
        }
        // P1-2 (R5): el toast decía "timbrada" aunque la respuesta no trajera
        // folio/UUID y la factura quedaba "Sin folio" en Por timbrar.
        if (!res?.uuid || !res?.folio) {
          throw new Error(
            "La factura se guardó pero el timbrado no devolvió folio fiscal. Revísala en Por timbrar e intenta timbrar de nuevo.",
          );
        }
        return { facturaId, timbrada: true as const, uuid: res.uuid, timbrado: res };
      }
      return { facturaId, timbrada: false as const, pendiente: undefined };
    },
    onSuccess: (res) => {
      if (res.timbrada) {
        notifySuccess(undefined, { title: tituloTimbrado("Factura manual timbrada", res.uuid),
          description: descripcionTimbradoExitoso(res.timbrado) });
      } else if (res.pendiente) {
        notifyInfo(undefined, {
          title: "Factura guardada · timbrado en proceso",
          description: res.pendiente,
          duration: 15000,
        });
      } else {
        notifySuccess(undefined, { title: "Factura manual guardada como borrador" });
      }
      qc.invalidateQueries({ queryKey: facturasKeys.all });
      // Q-15.4: la bandeja "Por timbrar" no escuchaba esta mutación y quedaba
      // desactualizada hasta recargar la página tras guardar un borrador.
      // Se invalida por prefijo porque las llaves llevan `organizationId`.
      qc.invalidateQueries({ queryKey: facturacionKeys.bandejaPrefix() });
      // Auditoría: la regla `ventas_sin_facturar` depende del estado de facturación
      // de los embarques. Al crear/timbrar una factura, forzamos refetch del reporte.
      qc.invalidateQueries({ queryKey: queryKeys.auditoria.embarques });
      qc.invalidateQueries({ queryKey: queryKeys.cxc.all });
      qc.invalidateQueries({ queryKey: estadoCuenta.all });
      qc.invalidateQueries({ queryKey: queryKeys.bandejas.all });
      qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
      invalidateHuecoFacturacion(qc);
      invalidateProfitDependencies(qc);
    },
    onError: (err: Error) => {
      notifyError(undefined, {
        title: err instanceof TimbradoRecuperacionError ? "Factura guardada · verifica el timbrado" : "No se pudo completar la facturación",
        description: getErrorMessage(err),
        error: err,
        method: "FEATURES_FACTURACION_HOOKS_USECREARFACTURAMANUAL_1",
      });
      // La factura pudo haberse creado y fallar sólo el timbrado: refrescamos
      // listas y bandeja para que el borrador aparezca sin recargar la página.
      qc.invalidateQueries({ queryKey: facturasKeys.all });
      qc.invalidateQueries({ queryKey: facturacionKeys.bandejaPrefix() });
    },
  });
}
