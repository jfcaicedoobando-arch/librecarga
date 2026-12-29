import { z } from "npm:zod@4.6.7";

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
] as const;
