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
  recuperado: z.boolean().optional(),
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
      o.cuenta === d.cuenta) throw new ErrorFx(cambioInesperado);
  if (p.estado === "disponible" && (p.cuenta !== s.cuenta || p.linea !== s.linea.id ||
      p.contraparte !== ajena.linea || !saldosCuadran(p))) throw new ErrorFx(cambioInesperado);
  if (!conversionCuadra(p)) {
    throw new ErrorFx("El tipo de cambio ya no corresponde a ambos importes. Actualiza la conciliación.");
  }
}

function conversionCuadra({ origen, destino, tipoCambio }: VistaFx | DetalleFx) {
  if (origen.moneda === destino.moneda) return tipoCambio === 1 && origen.importe === destino.importe;
  const mxn = origen.moneda === "MXN" ? origen.importe : destino.importe;
  const usd = origen.moneda === "USD" ? origen.importe : destino.importe;
  return new Decimal(mxn).div(usd).toDecimalPlaces(8).equals(tipoCambio) &&
    new Decimal(usd).times(tipoCambio).toDecimalPlaces(2).equals(mxn);
}

function corresponde(extremo: ParFx["origen"], s: SeleccionFx) {
  return extremo.cuenta === s.cuenta && extremo.linea === s.linea.id && extremo.moneda === s.moneda &&
    extremo.importe === Math.abs(s.linea.importe) && extremo.statementId === s.linea.statementId &&
    extremo.version === s.linea.version;
}

function saldosCuadran(p: VistaFx) {
  if (p.recuperado) return !!p.traspaso && !!p.folio && !!p.origen.movimiento && !!p.destino.movimiento &&
    p.origen.saldo === p.origen.proyectado && p.destino.saldo === p.destino.proyectado;
  return new Decimal(p.origen.saldo).minus(p.origen.importe).equals(p.origen.proyectado) &&
    new Decimal(p.destino.saldo).plus(p.destino.importe).equals(p.destino.proyectado);
}

export function mismosExtremos(a: ParFx, b: ParFx) {
  return mismoExtremo(a.origen, b.origen) && mismoExtremo(a.destino, b.destino) &&
    Boolean(a.recuperado) === Boolean(b.recuperado) && (!a.recuperado || a.traspaso === b.traspaso);
}

function mismoExtremo(a: ParFx["destino"], b: ParFx["destino"]) {
  if (!a || !b) return a === b;
  return a.linea === b.linea && a.cuenta === b.cuenta && a.importe === b.importe && a.moneda === b.moneda;
}
