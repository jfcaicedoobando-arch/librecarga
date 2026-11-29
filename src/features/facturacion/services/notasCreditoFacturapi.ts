/**
 * Servicios para timbrar y cancelar Notas de Crédito (CFDI tipo E) en
 * FacturApi. Envuelven las edge functions `facturapi-emitir-nota-credito` y
 * `facturapi-cancelar-nota-credito` (Turno A del Paso 3 de fiscal).
 */
import { supabase } from "@/integrations/supabase/client";
import type { MotivoCancelacionSat } from "@/features/facturacion/services/facturapi";
import { parseFunctionError, toReadableError } from "@/features/facturacion/services/facturapiError";
import { type TimbradoRespuesta } from "@/features/facturacion/services/facturapi";
import { interpretarTimbrado } from "@/features/facturacion/services/timbradoParse";

export interface ValidationIssue { field: string; message: string }

export type { TimbradoRespuesta };
export interface TimbradoNcResult {
  uuid: string;
  folio: number;
  serie: string;
  facturapi_id: string;
  pdf_url: string;
  xml_url: string;
}

export async function timbrarNotaCreditoFacturapi(notaCreditoId: string): Promise<TimbradoRespuesta> {
  const { data, error } = await supabase.functions.invoke<unknown>(
    "facturapi-emitir-nota-credito",
    { body: { nota_credito_id: notaCreditoId } },
  );
  // El SDK oculta el cuerpo en `error.context`; lo leemos para mostrar el
  // motivo real de FacturApi/SAT en vez de "non-2xx status code".
  if (error) {
    throw toReadableError(error, await parseFunctionError(error), "No se pudo timbrar la nota de crédito.");
  }
  return interpretarTimbrado(data, "El timbrado de la nota de crédito", (body) => {
    const ext = body as { error: string; issues?: ValidationIssue[]; message?: string };
    const issues = ext.issues?.length ? `: ${ext.issues.map((i) => i.message).join("; ")}` : "";
    throw new Error((ext.message ?? ext.error) + issues);
  });
}

export async function cancelarNotaCreditoFacturapi(
  notaCreditoId: string,
  motivo: MotivoCancelacionSat,
  sustituyeUuid?: string,
): Promise<{ pending: boolean; uncertain: boolean; message?: string }> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    pending?: boolean;
    uncertain?: boolean;
    error?: string;
    message?: string;
  }>(
    "facturapi-cancelar-nota-credito",
    { body: { nota_credito_id: notaCreditoId, motivo, sustituye_uuid: sustituyeUuid } },
  );
  if (error) {
    throw toReadableError(error, await parseFunctionError(error), "No se pudo cancelar la nota de crédito.");
  }
  if (data?.error) throw new Error(data.message ?? data.error);
  // Ola 4 · N4: la cancelación puede quedar pendiente de aceptación del
  // receptor; el hook lo comunica en el toast.
  // v13.821.6 (P1-2): `uncertain` marca un timeout con `verifying` persistido
  // (resultado incierto, NO reintentar), mismo contrato que REP/facturas.
  return { pending: data?.pending ?? false, uncertain: data?.uncertain === true, message: data?.message };
}
