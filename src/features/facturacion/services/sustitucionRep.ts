import { supabase } from "@/integrations/supabase/client";
import { parseFunctionError, toReadableError } from "./facturapiError";

export type AccionSustitucion = "vista" | "timbrar" | "cancelar" | "consultar";
export interface SoporteRep { tipoCambio: number; referencia: string }
export class TasaPendienteRep extends Error {}
export interface ComparativoFiscalRep {
  tipoCambioAnterior: number;
  tipoCambio: number;
  fuente: string;
  fecha: string;
  ivaAnterior: number;
  iva: number;
  totalMxnAnterior: number;
  totalMxn: number;
  ivaMxn: number;
  conciliado: boolean;
  diferencias: string[];
  grupos: { factor: string; tasa: number; base: number; importe: number }[];
}
export interface VistaRep {
  fase: "preparada" | "coincide" | "bloqueada" | "emitiendo" | "sin_timbre" | "emitido" | "cancelando" | "rechazada" | "finalizada";
  fiscal?: ComparativoFiscalRep;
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

export async function solicitarSustitucion(id: string, uuid: string, accion: AccionSustitucion, vista?: VistaRep,
  { propuestaMcp, soporte }: { propuestaMcp?: string; soporte?: SoporteRep } = {}) {
  const original = uuid.toUpperCase();
  const confirmar = accion === "timbrar" || accion === "cancelar";
  const { data, error } = await supabase.functions.invoke<VistaRep>("facturapi-cancelar-rep", {
    body: { pago_id: id, original, sustitucion: accion,
      ...(soporte && !propuestaMcp && ["vista", "timbrar"].includes(accion) ? { soporte } : {}),
      ...(propuestaMcp ? { propuestaMcp } : {}),
      ...(confirmar ? { confirmar, revision: vista?.revision, sustituto: vista?.sustituto } : {}) },
  });
  if (error) {
    const detalle = await parseFunctionError(error);
    if (detalle.error === "REP_TASA") throw new TasaPendienteRep(detalle.message);
    throw toReadableError(error, detalle, "No se confirmó el resultado. Actualiza el estado.");
  }
  if (!data?.revision || data.original !== original || !data.fase) throw new Error("Actualiza el historial del pago antes de continuar.");
  return data;
}
