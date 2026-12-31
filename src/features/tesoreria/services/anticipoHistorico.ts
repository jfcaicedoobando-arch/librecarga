import { z } from "zod";
import { centavos, resto } from "../domain/evidencia";
import type { OrigenPago } from "./pagoHistorico";

const importe = z.number().positive();
const moneda = z.enum(["USD", "MXN"]);
const uuid = z.guid();
const aplicacion = z.object({
  factura: uuid, folio: z.string(), documento: z.string().nullable(), emision: z.iso.date(),
  fechaAplicacion: z.iso.date(), importe, saldo: importe, saldoFinal: z.number().nonnegative(),
});

const propuesta = z.object({
  accion: z.literal("anticipo_proveedor"), estado: z.literal("propuesta"), version: z.string().regex(/^[a-f0-9]{64}$/),
  cuenta: uuid, linea: uuid, fecha: z.iso.date(), statementId: uuid, versionDocumento: z.number(),
  anticipo: uuid.nullable(), movimiento: uuid.nullable(), vinculo: uuid.nullable(),
  tipoCambio: z.number().positive(), tercero: z.string(), expediente: z.string(),
  importe, moneda, motivo: z.string(), soporte: z.string(), saldo: z.number(), saldoFinal: z.number(),
  pendienteBanco: z.number().nonnegative(), remanenteBanco: z.literal(0),
  numeroPartidas: z.number().int(), aplicaciones: z.array(aplicacion).min(1).max(10),
});
export type VistaAnticipo = z.infer<typeof propuesta>;

const acuse = z.object({
  estado: z.literal("registrado"), anticipo: uuid, movimiento: uuid, vinculo: uuid, linea: uuid,
  importe, moneda, numeroPartidas: z.number().int(), remanenteBanco: z.literal(0), estadoEmbarque: z.string(),
});

function repartoValido(r: VistaAnticipo) {
  return r.numeroPartidas === r.aplicaciones.length &&
    new Set(r.aplicaciones.map(p => p.factura)).size === r.numeroPartidas &&
    r.aplicaciones.reduce((s, p) => s + centavos(p.importe), 0) === centavos(r.importe) &&
    r.aplicaciones.every(p => p.emision > r.fecha && p.fechaAplicacion >= p.emision &&
      centavos(p.saldo) - centavos(p.importe) === centavos(p.saldoFinal));
}

export function verificarAnticipo(origen: OrigenPago, respuesta: unknown) {
  const r = propuesta.parse(respuesta);
  const l = origen.linea;
  const vinculado = r.vinculo
    ? l.vinculos.length === 1 && l.vinculos[0].id === r.vinculo && l.vinculos[0].movimiento === r.movimiento
    : l.vinculos.length === 0;
  if (r.cuenta !== origen.cuenta || r.linea !== l.id || r.moneda !== origen.moneda || r.fecha !== l.fecha ||
    r.statementId !== l.statementId || r.versionDocumento !== l.version || r.importe !== -l.importe ||
    centavos(r.pendienteBanco) !== resto(l) || Boolean(r.anticipo) !== Boolean(r.movimiento) ||
    !vinculado || !repartoValido(r)) return null;
  return r;
}

export function comprobarAplicacion(r: VistaAnticipo, respuesta: unknown) {
  const a = acuse.parse(respuesta);
  if (a.linea !== r.linea || a.importe !== r.importe || a.moneda !== r.moneda || a.numeroPartidas !== r.numeroPartidas ||
    (r.anticipo && r.anticipo !== a.anticipo) || (r.movimiento && r.movimiento !== a.movimiento) ||
    (r.vinculo && r.vinculo !== a.vinculo)) return null;
  return a;
}
