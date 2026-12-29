import { z } from "zod";
import { refPagoDeMovimiento, type PagoDetalle } from "./pagoDetalle";
import type { EstadoCuentaBancario } from "./estadoCuenta";
import { mesBancarioValido } from "./periodoBancarioUrl";

export interface DestinoLote {
  lote: string;
  cuenta: string;
  fecha: string;
  movimiento: string;
}

const datos = z.object({ lote: z.guid(), cuenta: z.guid(), fecha: z.iso.date(), mes: z.string() });

/** Sólo resuelve referencias presentes una vez en el extracto autorizado. */
export function destinoLote(params: URLSearchParams, cuenta: string, estado?: EstadoCuentaBancario): DestinoLote | null {
  if (!estado || estado.cuenta_id !== cuenta || estado.cobertura_historica === "sin_cobertura") return null;
  if (Object.keys(datos.shape).some(k => params.getAll(k).length !== 1)) return null;
  const r = datos.safeParse(Object.fromEntries(params));
  if (!r.success || r.data.cuenta !== cuenta) return null;
  const { fecha, lote, mes } = r.data;
  if (mesBancarioValido(mes) !== fecha.slice(0, 7) || fecha < estado.desde || fecha > estado.hasta) return null;
  const filas = estado.movimientos.filter(m => m.pago_factura_lote_id === lote);
  if (filas.length !== 1 || filas[0].fecha !== fecha || refPagoDeMovimiento(filas[0])?.tipo !== "lote_cobro") return null;
  return { lote, cuenta, fecha, movimiento: filas[0].id };
}

export function correspondeDetalle(d: DestinoLote, datos: PagoDetalle) {
  return datos.tipo === "lote_cobro" && datos.pago.id === d.lote && datos.pago.fecha === d.fecha &&
    datos.pago.cuenta_bancaria_id === d.cuenta && datos.movimiento?.id === d.movimiento &&
    datos.movimiento.fecha === d.fecha && datos.movimiento.cuenta_bancaria_id === d.cuenta;
}

export function sinLote(prev: URLSearchParams) {
  const next = new URLSearchParams(prev);
  next.delete("lote");
  next.delete("fecha");
  return next;
}
