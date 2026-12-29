import { z } from "npm:zod@4.6.7";

// Sólo se publican fechas de la misma factura una vez cotejada su identidad.
// No arrastrar la respuesta de la RPC, fragmentos XML ni la causa del error.
const fecha = z.iso.date().nullable().catch(null);
export class ConflictoFechasRep extends Error {
  readonly fechas;
  constructor(registro: unknown, xml: unknown, cobro: unknown) {
    super("REP_FECHA_FACTURA");
    this.fechas = { registro: fecha.parse(registro), xml: fecha.parse(xml), cobro: fecha.parse(cobro) };
  }
}

const causas = {
  REP_FECHA_FACTURA: ["fecha_emision", "Factura y XML", "Comparar fechas", "factura"],
  REP_FECHA: ["fecha_pago", "Cobro y abono", "Revisar cobro", "cobro"],
  REP_BANCO: ["conciliado", "Aplicaciones bancarias", "Revisar abono", "cobro"],
  REP_TASA: ["tipo_cambio", "DOF o soporte", "Revisar tasa", "rep"],
  REP_ACTIVO: ["fase", "Historial local", "Actualizar estado", "historial"],
  REP_XML: ["respaldo", "XML del REP y factura", "Revisar documentos", "factura"],
  REP_PARCIALIDAD: ["parcialidad", "Pagos y notas de crédito", "Revisar cobro", "cobro"],
  REP_COINCIDE: ["diferencias", "REP y cobro", "Ver comparación", "rep"],
  REP_IDENTIDAD: ["identidad", "Factura y REP", "Revisar documentos", "factura"],
  REP_IMPUESTOS: ["iva", "Factura y REP", "Revisar impuestos", "factura"],
  REP_RETENCIONES: ["retenciones", "Factura y REP", "Revisar retenciones", "factura"],
  REP_REPARTO: ["bases", "Pagos anteriores y factura", "Revisar distribución", "factura"],
  REP_PERFIL: ["perfil", "Factura", "Revisar conceptos", "factura"],
  REP_TOTALES: ["totales", "REP sustituto", "Revisar comprobantes", "rep"],
  REP_VERSION: ["revision", "Propuesta", "Actualizar estado", "rep"],
} as const;

export function diagnosticoRep(codigo: string, error?: unknown) {
  if (codigo === "REP_ORIGEN") return { codigo, accion: "Revisar cobro" };
  if (!Object.hasOwn(causas, codigo)) return undefined;
  const [campo, origen, accion, destino] = causas[codigo as keyof typeof causas];
  const fechas = error instanceof ConflictoFechasRep && codigo === error.message ? error.fechas : undefined;
  return { codigo, campo, origen, accion, destino, ...(fechas && { fechas }) };
}

export function diagnosticoSeguimiento(fase: string, conciliado: boolean) {
  if (fase === "sin_intento" && !conciliado) return diagnosticoRep("REP_BANCO");
  if (fase === "sin_intento") return undefined;
  return {
    codigo: "REP_SEGUIMIENTO", campo: "fase", origen: "Historial local", destino: "historial",
    accion: fase === "finalizada" ? "Ver historial" : "Actualizar estado",
  };
}
