import { supabase } from "@/integrations/supabase/client";
import { parseFunctionError, toReadableError } from "./facturapiError";

export type AccionSustitucion = "vista" | "timbrar" | "cancelar" | "consultar";
export interface VistaRep {
  fase: "preparada" | "coincide" | "emitiendo" | "sin_timbre" | "emitido" | "cancelando" | "rechazada" | "finalizada";
  original: string;
  sustituto: string | null;
  revision: string;
  moneda: string;
  anterior: number;
  recibido: number;
  divisa: string;
  aplicado: number;
  saldo: number;
  equivalencia: number;
  parcialidad: number;
  fecha: string;
  factura: string;
}

export async function solicitarSustitucion(id: string, uuid: string, accion: AccionSustitucion, vista?: VistaRep, propuestaMcp?: string) {
  const original = uuid.toUpperCase();
  const confirmar = accion === "timbrar" || accion === "cancelar";
  const { data, error } = await supabase.functions.invoke<VistaRep>("facturapi-cancelar-rep", {
    body: { pago_id: id, original, sustitucion: accion,
      ...(propuestaMcp ? { propuestaMcp } : {}),
      ...(confirmar ? { confirmar, revision: vista?.revision, sustituto: vista?.sustituto } : {}) },
  });
  if (error) throw toReadableError(error, await parseFunctionError(error), "No se confirmó el resultado. Actualiza el estado.");
  if (!data?.revision || data.original !== original || !data.fase) throw new Error("Actualiza el historial del pago antes de continuar.");
  return data;
}
