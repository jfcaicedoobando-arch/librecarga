import { z } from "npm:zod@4.6.7";
import { escalares, select } from "./campos.ts";

const id = z.uuid().transform(v => v.toLowerCase());
const evidencia = {
  clave: id.describe("UUID nuevo por propuesta. Reutilizar sólo para recuperar el mismo intento."),
  cuenta: id,
  statementId: id,
  version: z.number().int().min(1).max(2147483647),
  motivo: z.string().trim().min(10).max(400).describe("Explica la evidencia y el criterio de revisión. No incluyas datos bancarios completos."),
};
const partida = z.strictObject({
  linea: id.describe("source_id de la línea verificada."),
  movimiento: id.describe("UUID del apunte elegido expresamente. Obtén las opciones en lc_detalle_operativo."),
});
const partidas = z.array(partida).min(1).max(10).refine(items =>
  new Set(items.map(p => p.linea)).size === items.length &&
  new Set(items.map(p => p.movimiento)).size === items.length
);

export const herramientasIndividuales = [
  {
    name: "lc_preparar_clasificacion",
    description: "Propone naturaleza, soporte y justificación para una línea verificada. Usa sólo soporte existente. Sin vínculos, altas ni cierre de aclaraciones. Una persona decide en LibreCarga. Tras confirmar vuelve a consultar la línea.",
    schema: z.strictObject({
      ...evidencia, linea: id,
      naturaleza: z.enum(["Cobro", "Costo", "Gasto", "Anticipo", "Activo", "Préstamo", "Capital",
        "Terceros", "Reintegro", "Impuesto", "Otro", "Comisión bancaria", "IVA bancario"]),
      soporte: z.enum(["CFDI", "Invoice extranjera", "Nota relacionada", "Contrato", "Orden bancaria", "Acta", "Pedimento", "Otro"]),
    }),
    action: "preparar", proposalAction: "clasificar",
  },
  {
    name: "lc_preparar_vinculos_individuales",
    description: "Prepara de 1 a 10 pares explícitos de línea y apunte, completos y del mismo sentido, con fecha e importe iguales por par. No elijas por posición, importe ni similitud. Si falta referencia, exige selección humana por identificadores. Cada par se revisa en LibreCarga. Sin aplicaciones parciales, lotes ni transferencias.",
    schema: z.strictObject({ ...evidencia, partidas }),
    action: "preparar", proposalAction: "vinculos_individuales",
  },
  {
    name: "lc_preparar_apuntes_extracto",
    description: "Prepara la conciliación de un movimiento bancario sin factura desde un extracto verificado. Permite un reintegro con el cargo original. LibreCarga muestra el apunte que recuperará o registrará y una persona decide en la web.",
    schema: z.strictObject({
      ...evidencia, linea: id,
      naturaleza: z.enum(["Otro", "Reintegro"]),
      contraparte: id.optional().describe("Línea del cargo original en el mismo extracto cuando se propone la devolución junto con la salida."),
    }).refine(p => !p.contraparte || (p.naturaleza === "Reintegro" && p.contraparte !== p.linea)),
    action: "preparar", proposalAction: "apuntes_extracto",
  },
] as const;

export function salidaApuntes(data: Record<string, unknown>) {
  const out = escalares(data, ["id", "cuenta", "fecha", "vence", "version", "estado"]);
  const resumen = escalares(data.resumen, ["accion", "estado", "cuenta", "fecha", "moneda", "linea",
    "contraparte", "statementId", "versionDocumento", "version", "naturaleza", "soporte", "importe", "saldo", "saldoFinal", "neto"]);
  const { partidas } = select(data.resumen, ["partidas"]);
  const { vinculos } = select(data.acuse, ["vinculos"]);
  if (Array.isArray(partidas)) resumen.partidas = partidas.map(p =>
    escalares(p, ["linea", "fecha", "importe", "naturaleza", "movimiento", "aplicacion", "pendiente"]));
  const acuse = escalares(data.acuse, ["solicitud", "fecha", "version", "estado", "neto", "saldo"]);
  if (Array.isArray(vinculos)) acuse.vinculos = vinculos.map(v =>
    escalares(v, ["id", "aplicacion", "linea", "movimiento", "importe", "pendiente"]));
  if ("resumen" in data) out.resumen = data.resumen === null ? null : resumen;
  if ("acuse" in data) out.acuse = data.acuse === null ? null : acuse;
  return out;
}
