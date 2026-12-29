// Solo sustituye dependencias ajenas a la reasignación y el transporte RPC.
import type { ReactNode } from "react";
const escenario = new URLSearchParams(location.search).get("escenario");
const id = "b00ba064-1904-44ab-9d31-317f4a2aead1";
const motivo = "Constancia del proveedor y BL master coinciden con el embarque de destino.";
const resumen = {
  estado: "propuesta", version: "f".repeat(64), factura: "b00ba064-1904-44ab-9d31-317f4a2aead2",
  origen: "b00ba064-1904-44ab-9d31-317f4a2aead3", destino: "b00ba064-1904-44ab-9d31-317f4a2aead4",
  costoOrigen: "b00ba064-1904-44ab-9d31-317f4a2aead5", costo: "b00ba064-1904-44ab-9d31-317f4a2aead6",
  expedienteOrigen: "ELIMP90210", expedienteDestino: "ELIMP90263", conceptoOrigen: "Flete A", conceptoDestino: "Flete B",
  blOrigen: "M001", blDestino: "M002", houseOrigen: "H001", houseDestino: "H001",
  contenedorOrigen: "C001", contenedorDestino: "C002", folio: "FP-090095", folioProveedor: "H001", proveedor: "Pruebas",
  moneda: "USD", importe: 4303, total: 4303, saldo: 0, adjuntos: 1, porRevisar: 1,
};
const propuesta = {
  id, accion: "reasignar", estado: "pendiente", version: "e".repeat(64), resumen,
  datos: { factura: resumen.factura, destino: resumen.destino, motivo },
};
const factura = {
  id: resumen.factura, proveedor_id: "prov", proveedor_nombre: resumen.proveedor, folio_interno: resumen.folio, estado: "Pagada",
  total: 4303, subtotal: 4303, saldo: 0, pagado: 4303, estado_aprobacion: "aprobada", moneda: "USD", fecha_emision: "2026-05-30",
  embarque_id: resumen.origen, embarque_expediente: resumen.expedienteOrigen, folio_proveedor: resumen.folioProveedor,
};
const role = escenario === "sin-permiso" ? "tesorero" : "contador";
const noop = () => null;
export const useAuth = () => ({ user: { id: "a" }, effectiveRole: role });
export const useOrgFilter = () => ({ organizationId: "qa", orgListo: true });
export const captureAuthOperationScope = () => ({ isCurrent: () => true });
export const usePermissions = () => ({ role, canAprobarFacturaProveedor: role === "contador" });
export const useSodAprobacion = () => ({ motivoBloqueo: noop });
export const useFacturaProveedor = () => ({ data: factura });
export const usePagosProveedor = () => ({
  data: [{ id: "b", es_ajuste: escenario !== "pago-real", monto: 4303, moneda: "USD", monto_en_moneda_factura: 4303,
    es_anticipo_aplicado: false, bbva_movimientos: [], cuenta_bancaria_id: null, lote_id: null }],
});
export const useConceptosCostoAbiertos = () => ({ data: [
  { id: "ajeno", embarque_id: "tercero", embarque_expediente: "NO MOSTRAR", concepto: "Flete", monto: 4330, moneda: "USD" },
  { id: resumen.costo, embarque_id: resumen.destino, embarque_expediente: resumen.expedienteDestino,
    concepto: resumen.conceptoDestino, monto: 4303, moneda: "USD" },
] });
export const useEliminarFacturaProveedor = () => ({ isPending: false });
export const useDocumentTitle = noop, useRegisterBreadcrumbLabel = noop, useEliminarPagoProveedor = noop,
  useCerrarFacturaProveedorSinPago = noop, useCancelarFacturaProveedor = noop, computeFacturaFlags = noop;
export const getErrorMessage = noop, InvoiceStatus = noop, DetailSkeleton = noop, DetailNotFound = noop,
  ErrorStateInline = noop, StatusActionBar = noop, HistorialFacturaSection = noop, FacturaProveedorTabs = noop,
  FacturaProveedorDialogs = noop, invalidatePagoProveedorQueries = noop;
export const PageContainer = ({ children }: { children: ReactNode }) => children;

const llamadas: { name: string; args: Record<string, unknown> }[] = [];
export const clienteConciliacion = () => ({
  rpc: async (name: string, args: Record<string, unknown>) => {
    llamadas.push({ name, args });
    document.body.dataset.llamadas = JSON.stringify(llamadas);
    if (name === "ag06_propuesta") {
      if (args.p_accion === "detalle") {
        return { data: escenario === "obsoleta" ? { ...propuesta, estado: "desactualizada" } : propuesta };
      }
      if (args.p_accion === "rechazar") return { data: { estado: "rechazada" } };
      if (args.p_accion !== "aprobar") throw new Error("Decisión desconocida");
    } else if (name === "ag06_reasignar") {
      if (!args.p_version) return { data: resumen };
      if (escenario === "reintentar" && llamadas.length === 2) return { error: { message: "respuesta perdida" } };
    } else throw new Error("Acción ajena a la reasignación");
    return { data: { ...resumen, estado: "registrado" } };
  },
});
