import { roundMoney as round2 } from "@/lib/financial/financialUtils";
import type { RegistrarPagoLoteInput } from "../services/pagoProveedorLote";

/** Mismos centavos, tipo de cambio y renglones en el marcador y el payload de la RPC. */
export function normalizarLoteProveedor(input: RegistrarPagoLoteInput) {
  return {
    ...input,
    // Ola 11 · RNF-05: la RPC valida que el reparto cuadre con la transferencia.
    importe_recibido: round2(input.importe_recibido),
    tipo_cambio_usd: input.tipo_cambio_usd && input.tipo_cambio_usd > 0 ? input.tipo_cambio_usd : null,
    renglones: input.renglones.filter((r) => r.monto > 0).map((r) => ({ ...r, monto: round2(r.monto) })),
  };
}
