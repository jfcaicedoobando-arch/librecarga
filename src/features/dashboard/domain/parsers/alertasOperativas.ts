import { z } from "zod";
import type { AlertaDemora, ProximoArribo } from "./dashboardTypes";

// El resumen puede traer sólo el identificador hasta recibir el detalle.
const texto = z.string().nullish().transform((v) => v ?? "");
const fecha = z.string().nullish().transform((v) => v ?? null);
const opcional = z.string().nullish();
const dias = z.number().finite();
const embarque = z.object({
  id: z.string().min(1), expediente: texto, cliente_nombre: texto, modo: texto,
  tipo: texto, estado: texto, estadoReal: texto, operador: texto,
  etd: fecha, eta: fecha, created_at: texto, contenedor: opcional,
  puerto_origen: opcional, puerto_destino: opcional,
  aeropuerto_origen: opcional, aeropuerto_destino: opcional,
  ciudad_origen: opcional, ciudad_destino: opcional,
});

const demora = embarque.extend({
  diasDemora: dias.default(0), diasDesdeEta: dias.default(0), diasLibres: dias.optional(),
  baseDemora: z.enum(["real", "estimada"]).optional(), fechaBaseDemora: opcional,
});
const arribo = embarque.extend({ diasRestantes: dias.default(0) });

function leerFilas<T>(datos: unknown, esquema: z.ZodType<T>): T[] {
  if (!Array.isArray(datos)) return [];
  return datos.flatMap((fila): T[] => {
    const resultado = esquema.safeParse(fila);
    return resultado.success ? [resultado.data] : [];
  });
}

export const parseAlertas = (datos: unknown): AlertaDemora[] => leerFilas(datos, demora);
export const parseProximos = (datos: unknown): ProximoArribo[] => leerFilas(datos, arribo);
