import { z } from "zod";
import { centavos, type Linea } from "./evidencia";

const id = z.guid();
export const naturalezaApunte = z.enum(["Otro", "Reintegro"]);

const partida = z.object({
  linea: id, fecha: z.iso.date(), importe: z.number().refine(n => n !== 0),
  naturaleza: naturalezaApunte, movimiento: id.nullable(), aplicacion: id.nullable(),
  pendiente: z.number().nonnegative(), referencia: z.string().nullish(), concepto: z.string().nullish(),
});

export const vistaApuntes = z.object({
  accion: z.literal("apuntes_extracto"), version: z.string().regex(/^[a-f0-9]{64}$/),
  estado: z.enum(["disponible", "completo"]), cuenta: id, fecha: z.iso.date(), moneda: z.string(),
  motivo: z.string(), saldo: z.number(), saldoFinal: z.number(), neto: z.number(),
  partidas: z.array(partida).min(1).max(2),
}).refine(r => {
  const [principal, otra] = r.partidas;
  if (otra) return r.neto === 0 && r.partidas.some(p => p.naturaleza === "Reintegro" && p.importe > 0) &&
    principal.linea !== otra.linea && principal.importe === -otra.importe;
  return r.neto === principal.importe;
});

const vinculoApunte = z.object({
  id, linea: id, movimiento: id, importe: z.number().positive(), pendiente: z.literal(0),
});
export const acuseApuntes = z.object({ vinculos: z.array(vinculoApunte).min(1).max(2) });
export type VistaApuntes = z.infer<typeof vistaApuntes>;
export type AcuseApuntes = z.infer<typeof acuseApuntes>;

export interface PedidoApuntes {
  linea: string; statementId: string; version: number; motivo: string;
  naturaleza: z.infer<typeof naturalezaApunte>; contraparte?: string;
}

export function coincideAcuseApuntes(vista: VistaApuntes, acuse: AcuseApuntes) {
  return acuse.vinculos.length === vista.partidas.length &&
    new Set(acuse.vinculos.map(v => v.id)).size === acuse.vinculos.length &&
    new Set(acuse.vinculos.map(v => v.movimiento)).size === acuse.vinculos.length &&
    vista.partidas.every(p => acuse.vinculos.some(v => v.linea === p.linea && centavos(v.importe) === centavos(p.importe) &&
      (!p.movimiento || p.movimiento === v.movimiento) && (!p.aplicacion || p.aplicacion === v.id)));
}

export function cargosDevolucion(linea: Linea, filas: Linea[]) {
  return filas.filter(c => linea.importe > 0 && c.importe === -linea.importe &&
    c.fecha <= linea.fecha && c.statementId === linea.statementId && c.version === linea.version && c.referencia.trim());
}
