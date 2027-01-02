import { z } from "zod";

const id = z.uuid();

export const documentosMcp = z.array(z.object({
  tipo: z.literal("pago").optional(), interno: z.string().nullish(), expediente: z.string().nullish(),
  proveedor: id.nullish(), nombreProveedor: z.string().nullish(),
  factura: id, pago: id, folio: z.string().nullish(), folioRep: z.union([z.number(), z.string()]).nullish(),
  estadoRep: z.string().nullish(), monto: z.number(),
})).optional();

export const esquemaAcuseMcp = z.object({
  solicitud: id, fecha: z.string(), estado: z.enum(["registrada", "rechazada", "devuelta"]), motivo: z.string(),
  autor: id, responsable: id, version: z.string(), pago: id.nullish(), movimiento: id.nullish(),
  anterior: z.number().optional(), actual: z.number().optional(),
  revision: z.number().nullish(), vinculo: id.nullish(),
  vinculos: z.array(z.object({
    id, linea: id, movimiento: id, importe: z.number(), documentos: documentosMcp,
    documentosTruncados: z.boolean().optional(), pendiente: z.number().optional(),
  })).optional(),
});
