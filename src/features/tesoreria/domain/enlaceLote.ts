import { z } from "zod";
import { refPagoDeMovimiento, type PagoDetalle } from "./pagoDetalle";
import type { EstadoCuentaBancario } from "./estadoCuenta";
import { mesBancarioValido } from "./periodoBancarioUrl";

export interface DestinoLote {
  lote: string;
  cuenta: string;
  fecha: string;
  movimiento: string;
  deposito?: DepositoLote;
}

const datos = z.object({ lote: z.guid(), cuenta: z.guid(), fecha: z.iso.date(), mes: z.string() });
const documento = z.object({
  linea: z.guid(), statementId: z.guid(), version: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647)),
});
export type DepositoLote = z.infer<typeof documento>;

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
  return conDeposito(params, { lote, cuenta, fecha, movimiento: filas[0].id });
}

function conDeposito(params: URLSearchParams, destino: DestinoLote) {
  const claves = Object.keys(documento.shape);
  if (!claves.some(k => params.has(k))) return destino;
  if (claves.some(k => params.getAll(k).length !== 1)) return null;
  const deposito = documento.safeParse(Object.fromEntries(params));
  return deposito.success ? { ...destino, deposito: deposito.data } : null;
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
  for (const clave of Object.keys(documento.shape)) next.delete(clave);
  return next;
}
