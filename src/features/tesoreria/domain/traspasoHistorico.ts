import { z } from "zod";
import Decimal from "decimal.js";
import type { Linea } from "./evidencia";

const id = z.guid();
const version = z.string().regex(/^[a-f0-9]{64}$/);
const extremo = z.object({
  cuenta: id, linea: id, alias: z.string(), moneda: z.enum(["USD", "MXN"]),
  importe: z.number().positive(), statementId: id, version: z.number().int().positive(),
  saldo: z.number().nullish(), proyectado: z.number().nullish(),
  pendiente: z.number().nonnegative().nullish(), movimiento: id.nullish(),
});
const base = z.object({
  cuenta: id, linea: id, contraparte: id.nullable(), fecha: z.iso.date(), referencia: z.string(),
  estado: z.enum(["disponible", "existente", "ambiguo", "parcial", "bloqueado", "registrado", "revertido"]),
  origen: extremo, destino: extremo.nullable(), tipoCambio: z.number().positive().nullable(),
  traspaso: id.nullish(), folio: z.string().nullish(), aviso: z.string().nullish(),
});
const conSaldos = extremo.extend({ saldo: z.number(), proyectado: z.number() });
const conMovimiento = extremo.extend({ movimiento: id, pendiente: z.number().nonnegative() });
const pareja = base.extend({ version, contraparte: id, tipoCambio: z.number().positive() });
export const paresFx = z.object({ pares: z.array(base), truncado: z.boolean() });
export const vistaFx = pareja.extend({ estado: z.literal("disponible"), origen: conSaldos, destino: conSaldos });
export const detalleFx = pareja.extend({
  estado: z.enum(["registrado", "revertido"]), traspaso: id, folio: z.string().min(1),
  origen: conMovimiento, destino: conMovimiento,
});
export const propuestaFx = z.object({
  id, version, accion: z.literal("traspaso_historico"),
  estado: z.enum(["pendiente", "desactualizada", "registrada", "rechazada", "vencida"]),
  resumen: vistaFx.extend({ motivo: z.string().trim().min(20).max(400) }),
  acuse: z.object({ resultado: detalleFx.optional() }).nullish(), vence: z.string(),
});
export type ParFx = z.infer<typeof base>;
export type VistaFx = z.infer<typeof vistaFx>;
export type DetalleFx = z.infer<typeof detalleFx>;
export type PropuestaFx = z.infer<typeof propuestaFx>;
export interface SeleccionFx { cuenta: string; linea: Linea; moneda: string }
export class ErrorFx extends Error {}

const cambioInesperado = "Los datos ya no coinciden con la línea seleccionada. Actualiza la conciliación.";
export function comprobarPareja(p: VistaFx | DetalleFx, s: SeleccionFx) {
  const o = p.origen, d = p.destino;
  const local = s.linea.importe < 0 ? o : d;
  const ajena = local === o ? d : o;
  if (!corresponde(local, s) || p.fecha !== s.linea.fecha || o.linea === d.linea ||
      o.cuenta === d.cuenta || o.moneda === d.moneda) throw new ErrorFx(cambioInesperado);
  if (p.estado === "disponible" && (p.cuenta !== s.cuenta || p.linea !== s.linea.id ||
      p.contraparte !== ajena.linea || !saldosCuadran(p))) throw new ErrorFx(cambioInesperado);
  const mxn = o.moneda === "MXN" ? o : d;
  const usd = mxn === o ? d : o;
  if (!new Decimal(mxn.importe).div(usd.importe).toDecimalPlaces(8).equals(p.tipoCambio)) {
    throw new ErrorFx("El tipo de cambio ya no corresponde a ambos importes. Actualiza la conciliación.");
  }
}

function corresponde(extremo: ParFx["origen"], s: SeleccionFx) {
  return extremo.cuenta === s.cuenta && extremo.linea === s.linea.id && extremo.moneda === s.moneda &&
    extremo.importe === Math.abs(s.linea.importe) && extremo.statementId === s.linea.statementId &&
    extremo.version === s.linea.version;
}

function saldosCuadran(p: VistaFx) {
  return new Decimal(p.origen.saldo).minus(p.origen.importe).equals(p.origen.proyectado) &&
    new Decimal(p.destino.saldo).plus(p.destino.importe).equals(p.destino.proyectado);
}

export function mismosExtremos(a: ParFx, b: ParFx) {
  return a.origen.linea === b.origen.linea && a.destino?.linea === b.destino?.linea &&
    a.origen.cuenta === b.origen.cuenta && a.destino?.cuenta === b.destino?.cuenta &&
    a.origen.importe === b.origen.importe && a.destino?.importe === b.destino?.importe &&
    a.origen.moneda === b.origen.moneda && a.destino?.moneda === b.destino?.moneda;
}
