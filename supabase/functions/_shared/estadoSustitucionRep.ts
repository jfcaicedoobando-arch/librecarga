import type { FacturapiInvoiceLike } from "./facturapiSdk.ts";
import type { FacturapiAmbiente } from "./facturapiAuth.ts";

/** Mismo cotejo para la consulta manual y la tarea de media hora. */
export function comprobarIdentidadRep(r: FacturapiInvoiceLike, id: string, uuid: string,
  ambiente: FacturapiAmbiente, orgPac: string) {
  if (!orgPac || r.id !== id || r.uuid?.toUpperCase() !== uuid.toUpperCase() || r.type !== "P"
    || r.livemode !== (ambiente === "live") || (r.organization != null && r.organization !== orgPac)) {
    throw new Error("identidad");
  }
  return r;
}

export function vigenteSustituto(r: FacturapiInvoiceLike, intentoId: string) {
  return r.status === "valid" && r.cancellation_status === "none" && r.external_id === "SUST:" + intentoId;
}

/** Una aceptación aún requiere confirmar el sustituto vigente y conservar el acuse del original. */
export function estadoSustitucionRep(original: FacturapiInvoiceLike, sustituto: string | null) {
  const estado = original.cancellation_status;
  if (estado === "rejected" || estado === "expired") return estado;
  if (estado === "pending" || estado === "verifying") return estado;
  const datos = original.cancellation;
  if (original.status !== "canceled" || estado !== "accepted" || !sustituto
    || !datos || typeof datos !== "object" || !("motive" in datos) || datos.motive !== "01"
    || !("substitutionUUID" in datos) || String(datos.substitutionUUID).toUpperCase() !== sustituto.toUpperCase()) {
    return "inconclusa";
  }
  return "accepted";
}
