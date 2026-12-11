import { z } from "zod";

export const FILAS_BROKER = 50;

const total = z.number().int().nonnegative();
const empresa = z.object({
  id: z.string(), nombre: z.string(), estado: z.string(), organizacion: z.string(),
  oportunidades: z.array(z.object({ nombre: z.string(), etapa: z.string(), tipo: z.string().nullable() })),
});
const solicitud = z.object({
  id: z.string(), empresa: z.string(), organizacion: z.string(), estado: z.string(),
  motivo: z.string().nullable(), created_at: z.string(), resuelto_at: z.string().nullable(),
});
const comision = z.object({
  id: z.string(), organizacion: z.string(), empresa: z.string(), factura: z.string(), fecha: z.string(),
  utilidad_mxn: z.number(), porcentaje: z.number(), comision_mxn: z.number(), estado: z.string(),
  pagada: z.boolean(), desglose: z.unknown(),
});

export const paginaEmpresas = z.object({ total, filas: z.array(empresa).max(FILAS_BROKER) });
export const paginaSolicitudes = z.object({ total, filas: z.array(solicitud).max(FILAS_BROKER) });
export const paginaComisiones = z.object({
  total, filas: z.array(comision).max(FILAS_BROKER),
  totales: z.object({ pendiente: z.number(), liquidado: z.number(), pagado: z.number(), recuperar: z.number().optional() }),
});
export type SolicitudBroker = z.infer<typeof solicitud>;
export type ComisionBrokerFila = z.infer<typeof comision>;
