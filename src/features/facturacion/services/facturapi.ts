import { TimbradoRecuperacionError } from "../services/timbradoRecuperacion";
import { supabase } from "@/integrations/supabase/client";
import {
  FacturapiError,
  parseFunctionError,
  toReadableError,
} from "./facturapiError";
import { type TimbradoPendiente } from "./timbradoPendiente";
import { interpretarTimbrado } from "./timbradoParse";
import type { TimbradoExitoWire, TimbradoWire } from "./timbradoWire";
import { interpretarErrorCancelacion } from "./cancelacionErrorWire";
import { interpretarCancelacion, interpretarAcuse } from "./cancelacionWire";
import { assertSinRepsVivos } from "./facturapiRepsVivos";

export { FacturapiError, parseFunctionError };
;

/** Éxito de timbrado (mismo contrato wire compartido con el REP). */
export type TimbradoResult = TimbradoExitoWire;

/** Timbre listo o 202 "pendiente" (sin UUID/folio, factura sigue Por timbrar). */
export type TimbradoRespuesta = TimbradoResult | TimbradoPendiente;

export async function emitirFacturapi(facturaId: string): Promise<TimbradoRespuesta> {
  const { data, error } = await supabase.functions.invoke<TimbradoWire>(
    "facturapi-emitir",
    { body: { factura_id: facturaId } },
  );
  if (error) {
    const body = await parseFunctionError(error);
    if (body.error === "db_update_failed" || body.error === "claim_perdido") {
      throw new TimbradoRecuperacionError(body.error, body.pg_code);
    }
    throw toReadableError(error, body, "No se pudo timbrar la factura.");
  }
  // Orden seguro: error → pendiente (202, sin UUID) → éxito. Un 2xx que no
  // encaje lanza TimbradoContratoError en vez de colarse con un cast.
  return interpretarTimbrado(data, "El timbrado de la factura", (body) => {
    throw toReadableError(null, body, body.error);
  });
}

export type MotivoCancelacionSat = "01" | "02" | "03" | "04";

export interface CancelarFacturapiResult {
  /** true → cancelación aceptada terminal, sustitución consolidada. */
  sustituida: boolean;
  pending: boolean; // SAT `pending`/`verifying`: el receptor tiene hasta 72 h
  uncertain?: boolean; // timeout con `verifying` persistido: incierto, NO reintentar

  cancellation_status?: string; // accepted|pending|verifying|rejected|expired|none
  /** ISO con la fecha estimada de vencimiento del silencio positivo. */
  vence_en?: string | null;
  /** Mensaje humano listo para toast. */
  message?: string;
}

// Pre-check de REPs vivos vive en ./facturapiRepsVivos.ts (split Power-of-10).


export async function cancelarFacturapi(
  facturaId: string,
  motivo: MotivoCancelacionSat,
  sustituyeUuid?: string,
  sustituidaPorFacturaId?: string,
): Promise<CancelarFacturapiResult> {
  await assertSinRepsVivos(facturaId);

  const { data, error } = await supabase.functions.invoke<unknown>("facturapi-cancelar", {
    body: {
      factura_id: facturaId,
      motivo,
      sustituye_uuid: sustituyeUuid,
      sustituida_por_factura_id: sustituidaPorFacturaId,
    },
  });
  if (error) {
    const body = await parseFunctionError(error);
    throw interpretarErrorCancelacion(body);
  }
  return interpretarCancelacion(data);
}

/**
 * Reintenta descargar el acuse SAT de una factura ya cancelada.
 * Invoca `facturapi-cancelar` con la bandera `solo_descargar_acuse: true`,
 * que salta la llamada `invoices.cancel(...)` y sólo actualiza los campos
 * `acuse_cancelacion_xml/fecha/status` en la fila.
 */
export async function reintentarAcuseCancelacion(
  facturaId: string,
): Promise<{ acuse_status: string; acuse_guardado: boolean }> {
  const { data, error } = await supabase.functions.invoke<
    unknown
  >(
    "facturapi-cancelar",
    { body: { factura_id: facturaId, solo_descargar_acuse: true } },
  );
  if (error) {
    const body = await parseFunctionError(error);
    throw interpretarErrorCancelacion(body);
  }
  return interpretarAcuse(data);
}

/**
 * Descarga el PDF OFICIAL del acuse SAT desde FacturApi
 * (`/invoices/{id}/cancellation_receipt/pdf`). No se persiste en BD; el
 * backend nos entrega el binario y aquí lo devolvemos como `Blob` para que
 * el navegador dispare la descarga.
 */
export async function descargarAcuseCancelacionPdf(facturaId: string): Promise<Blob> {
  const { data, error } = await supabase.functions.invoke<Blob>("facturapi-cancelar", {
    body: { factura_id: facturaId, solo_descargar_acuse_pdf: true },
  });
  if (error) {
    const body = await parseFunctionError(error);
    throw toReadableError(error, body, "No se pudo descargar el PDF del acuse.");
  }
  if (!(data instanceof Blob)) {
    throw new Error("La respuesta no es un PDF válido.");
  }
  return data;
}

/**
 * Clona una factura timbrada como borrador para sustituirla (motivo SAT 01).
 * Devuelve el ID de la factura clonada (estado `Borrador`, con `sustituye_a` enlazado).
 */
export async function duplicarFacturaParaSustitucion(facturaId: string): Promise<string> {
  // SAFE-CAST: RPC tipada en supabase/types.ts retorna uuid de la nueva factura.
  const { data, error } = await supabase.rpc("duplicar_factura_para_sustitucion", {
    p_factura_id: facturaId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("No se pudo duplicar la factura para sustitución.");
  return data as string;
}

// consultarEstadoFacturapi() vive en ./facturapiConsultar.ts (split Power-of-10).
export type {
  ConsultarFacturapiResult,
  ConsultarFacturapiRep,
  ConsultarFacturapiXml,
  EstatusSatConsulta,
} from "./facturapiConsultar";
export { consultarEstadoFacturapi } from "./facturapiConsultar";
