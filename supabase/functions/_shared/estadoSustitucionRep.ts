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

function relacion(datos: unknown, sustituto: string) {
  if (datos == null) return "incompleta";
  if (typeof datos !== "object" || Array.isArray(datos)) return "incompatible";
  // Algunos rechazos omiten la relación. Si viene, nunca cerrar con datos de otra solicitud.
  const motivo = "motive" in datos ? datos.motive : undefined;
  const uuid = "substitutionUUID" in datos ? datos.substitutionUUID : undefined;
  if ((motivo !== undefined && motivo !== "01") || (uuid !== undefined &&
    (typeof uuid !== "string" || uuid.toUpperCase() !== sustituto.toUpperCase()))) return "incompatible";
  return motivo === "01" && typeof uuid === "string" ? "confirmada" : "incompleta";
}

/** Una aceptación aún requiere confirmar el sustituto vigente y conservar el acuse del original. */
export function estadoSustitucionRep(original: FacturapiInvoiceLike, sustituto: string | null) {
  const estado = original.cancellation_status;
  const vinculo = sustituto ? relacion(original.cancellation, sustituto) : "incompatible";
  if (vinculo === "incompatible") return "inconclusa";
  if (estado === "rejected" || estado === "expired" || estado === "pending" || estado === "verifying") {
    return original.status && original.status !== "valid" ? "inconclusa" : estado;
  }
  return original.status === "canceled" && estado === "accepted" && vinculo === "confirmada"
    ? "accepted" : "inconclusa";
}
