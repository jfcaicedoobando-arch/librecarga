import { z } from "npm:zod@4.6.7";

const id = z.uuid();
const partida = {
  linea: id.describe("Identificador de origen devuelto por lc_detalle_operativo."),
  movimiento: id.describe("Movimiento existente en la misma cuenta bancaria."),
};
const solicitud = {
  clave: id.describe("UUID de este intento. Reutilízalo sólo para recuperar el acuse."),
  cuenta: id,
  statementId: id,
  version: z.number().int().min(1).max(2147483647),
  motivo: z.string().trim().min(1).max(400),
};

export const herramientaVinculos = {
  name: "lc_preparar_vinculos",
  description: "Prepara hasta 10 vínculos para revisión humana. Usa exactos para coincidencias únicas completas y remesa para asignar importes positivos a una misma línea. Completa primero el aviso requerido en LibreCarga. No fracciones grupos. Conserva el id para consultar el acuse.",
  action: "preparar",
  proposalAction: "vinculos",
  schema: z.strictObject({
    ...solicitud,
    modo: z.enum(["exactos", "remesa"]),
    partidas: z.array(z.strictObject({
      ...partida,
      importe: z.number().positive().lt(1e12).multipleOf(0.01).optional(),
    })).min(1).max(10),
  }).refine(({ modo, partidas }) => partidas.every(p => (p.importe !== undefined) === (modo === "remesa"))),
} as const;
