import type { MovimientoParseado } from "./bbva.filas";
import { sha1 } from "./bbva.parsers";

export type IdentidadBbva = Pick<MovimientoParseado, "fecha" | "concepto" | "referencia" | "cargo" | "abono">;

export const PREFIJO_HUELLA_BBVA = "bbva-v2-";

function campos({ fecha, concepto, referencia, cargo, abono }: IdentidadBbva) {
  return [fecha, concepto, referencia, cargo, abono] as const;
}

export function claveMovimientoBbva(movimiento: IdentidadBbva) {
  return JSON.stringify(campos(movimiento));
}

export function huellaHistoricaBbva(movimiento: IdentidadBbva) {
  return sha1(campos(movimiento).join("|"));
}

export async function huellaMovimientoBbva(movimiento: IdentidadBbva) {
  if (!movimiento.concepto.includes("|") && !movimiento.referencia.includes("|")) return huellaHistoricaBbva(movimiento);
  return PREFIJO_HUELLA_BBVA + await sha1(claveMovimientoBbva(movimiento));
}
