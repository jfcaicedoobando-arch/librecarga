import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { parseFunctionError, toReadableError } from "./facturapiError";

export type AccionSustitucion = "vista" | "timbrar" | "cancelar" | "consultar";
const requiereSustituto = {
  preparada: false, coincide: false, bloqueada: false, emitiendo: false, sin_timbre: false,
  emitido: true, cancelando: true, rechazada: true, finalizada: true,
};
export interface SoporteRep { tipoCambio: number; referencia: string }
export class TasaPendienteRep extends Error {}
const fecha = z.iso.date().nullable().catch(null);
const bloqueo = z.object({
  codigo: z.enum(["REP_FECHA_FACTURA", "REP_ORIGEN", "REP_BANCO", "REP_FECHA"]),
  fechas: z.object({ registro: fecha, xml: fecha, cobro: fecha }).optional(),
});
export class BloqueoFiscalRep extends Error {
  readonly detalle: z.infer<typeof bloqueo>;
  constructor(mensaje: string, detalle: z.infer<typeof bloqueo>) {
    super(mensaje);
    this.detalle = detalle;
  }
}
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
export interface ComparativoMxn {
  factura: { cp: string | null; total: number; iva: number } | null;
  cpOriginal: string | null;
  cpVigente: string | null;
  original: { ivaMxn: number; ivaUsd: number; equivalencia: number } | null;
  estimacion: { base: number; tasa: number; ivaUsd: number; antes: string; ivaMxn: number } | null;
}
const vigenciaSat = z.object({
  original: z.string().min(1),
  fuente: z.literal("SAT"),
  estado: z.enum(["Vigente", "Cancelado", "No encontrado", "No verificable", "Pruebas"]),
  cancelabilidad: z.enum(["Cancelable sin aceptación", "Cancelable con aceptación", "No cancelable"]).nullable(),
  estatusCancelacion: z.enum(["En proceso", "Solicitud rechazada", "Cancelado con aceptación",
    "Cancelado sin aceptación", "Cancelado por plazo vencido", "Plazo vencido"]).nullable(),
  consultadoEl: z.iso.datetime({ offset: true }).nullable(),
});
export interface VistaRep {
  fase: keyof typeof requiereSustituto;
  vigenciaSat?: z.infer<typeof vigenciaSat>;
  cancelacionPorSustitucion?: boolean;
  fiscal?: ComparativoFiscalRep;
  comparativoMxn?: ComparativoMxn;
  pendiente?: string;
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

function faseVerificable({ fase, original, sustituto }: VistaRep) {
  if (typeof fase !== "string" || !Object.hasOwn(requiereSustituto, fase)) return false;
  if (!requiereSustituto[fase]) return sustituto == null;
  return typeof sustituto === "string" && sustituto.trim().length > 0 && sustituto.trim().toUpperCase() !== original;
}

// Una consulta del SAT corresponde sólo al original. Nunca sirve para validar el sustituto.
function cotejarVigencia(vista: VistaRep) {
  if (vista.vigenciaSat === undefined) return vista;
  const sat = vigenciaSat.safeParse(vista.vigenciaSat);
  if (!sat.success || sat.data.original.toUpperCase() !== vista.original ||
    (!sat.data.consultadoEl && !["No verificable", "Pruebas"].includes(sat.data.estado))) {
    throw new Error("No se pudo validar la consulta del SAT para el REP original. Vuelve a consultar.");
  }
  return { ...vista, vigenciaSat: sat.data };
}

async function falloSustitucion(error: unknown, confirmar: boolean): Promise<never> {
  const detalle = await parseFunctionError(error);
  if (detalle.error === "REP_TASA") throw new TasaPendienteRep(detalle.message);
  const motivo = bloqueo.safeParse(detalle.diagnostico);
  if (!confirmar && detalle.error === "sustitucion_rep" && motivo.success) {
    throw new BloqueoFiscalRep(detalle.message ?? "Revisa el comprobante antes de continuar.", motivo.data);
  }
  throw toReadableError(error, detalle, "No se confirmó el resultado. Actualiza el estado.");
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
  if (error) return falloSustitucion(error, confirmar);
  if (!data?.revision || data.original !== original || !faseVerificable(data)) {
    throw new Error("Actualiza el historial del pago antes de continuar.");
  }
  return cotejarVigencia(data);
}
