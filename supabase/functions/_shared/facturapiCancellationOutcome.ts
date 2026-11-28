export interface FapiCancelResponse {
  status?: string;
  cancellation_status?: string;
}

export function interpretarCancelacionFacturapi(respuesta: FapiCancelResponse) {
  const cancellationStatus = respuesta.cancellation_status?.toLowerCase() ?? "none";
  const invoiceStatus = respuesta.status?.toLowerCase() ?? "";
  return {
    cancellationStatus,
    invoiceStatus,
    aceptada: cancellationStatus === "accepted" || (invoiceStatus === "canceled" && cancellationStatus === "none"),
    pendiente: cancellationStatus === "pending" || cancellationStatus === "verifying",
    rechazada: cancellationStatus === "rejected" || cancellationStatus === "expired",
  };
}
