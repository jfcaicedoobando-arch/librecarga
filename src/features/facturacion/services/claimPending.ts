/**
 * Reconciliación de facturas con reserva `PENDING:<uuid>` en FacturApi.
 * Extraído de `ClaimPendingBanner.tsx` para mantener el component sin
 * dependencias directas al cliente Supabase.
 */
import { supabase } from "@/integrations/supabase/client";
import { parseFunctionError } from "./facturapiError";

export type RecuperarClaimOutcome =
  | "promovido"
  | "liberado"
  | "sin_cambios"
  | "too_early"
  | "no_pending"
  | "claim_perdido";

export interface RecuperarClaimResponse {
  outcome: RecuperarClaimOutcome;
  message?: string;
  edad_minutos?: number;
}

export async function recuperarClaimFactura(
  facturaId: string,
): Promise<RecuperarClaimResponse> {
  const { data, error } = await supabase.functions.invoke<RecuperarClaimResponse>(
    "facturapi-recuperar-claim",
    { body: { factura_id: facturaId } },
  );
  if (error) throw error;
  return data ?? { outcome: "sin_cambios" };
}

/**
 * Ola 5 · RG4-4: la emisión de NC (Ola 4 · N1) también usa claim
 * PENDING:<uuid>; esta función invoca la misma edge con `nota_credito_id`
 * para reconciliar el estado si la edge murió entre el timbrado y el
 * persist.
 */
export async function recuperarClaimNotaCredito(
  notaCreditoId: string,
): Promise<RecuperarClaimResponse> {
  const { data, error } = await supabase.functions.invoke<RecuperarClaimResponse>(
    "facturapi-recuperar-claim",
    { body: { nota_credito_id: notaCreditoId } },
  );
  if (error) throw error;
  return data ?? { outcome: "sin_cambios" };
}

const resultadosRep = [
  "promovido", "liberado", "sin_cambios", "too_early", "no_pending", "claim_perdido", "timbrado_pendiente",
] as const;

export interface RecuperarClaimRepResponse {
  outcome: (typeof resultadosRep)[number];
  edad_minutos?: number;
}

function leerRecuperacionRep(body: unknown): RecuperarClaimRepResponse | undefined {
  if (!body || typeof body !== "object" || !("outcome" in body)) return undefined;
  const candidato = body.outcome;
  const outcome = resultadosRep.find((resultado) => resultado === candidato);
  if (!outcome) return undefined;
  const edad = "edad_minutos" in body ? body.edad_minutos : undefined;
  return typeof edad === "number" && Number.isFinite(edad) && edad >= 0
    ? { outcome, edad_minutos: edad }
    : { outcome };
}

export async function recuperarClaimRep(pagoId: string): Promise<RecuperarClaimRepResponse> {
  const { data, error } = await supabase.functions.invoke<unknown>(
    "facturapi-recuperar-claim",
    { body: { pago_id: pagoId } },
  );
  const resultado = leerRecuperacionRep(error ? await parseFunctionError(error) : data);
  // La Edge devuelve algunos estados de verificación con HTTP 409 o 425.
  // Un error HTTP nunca debe habilitar otro intento de timbrado.
  if (resultado && (!error || (resultado.outcome !== "promovido" && resultado.outcome !== "liberado"))) {
    return resultado;
  }
  throw new Error("No se pudo verificar y recuperar el REP. Intenta verificar de nuevo en unos minutos.");
}
