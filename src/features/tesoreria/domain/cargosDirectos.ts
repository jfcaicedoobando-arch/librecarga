import type { MovimientoBBVA } from "./conciliacionTypes";
import { bajaVinculada, centavos, resto, type Linea } from "./evidencia";
import { refPagoDeMovimiento } from "./pagoDetalle";

export function cargoDirecto(m: MovimientoBBVA, fila: Linea) {
  const revision = fila.revision;
  if (!revision || revision.aclaracion || revision.soporte === "Por revisar" ||
      (revision.naturaleza !== "Comisión bancaria" && revision.naturaleza !== "IVA bancario")) return false;

  return m.estado_conciliacion === "Pendiente" && !refPagoDeMovimiento(m) &&
    Number(m.cargo) > 0 && Number(m.abono ?? 0) === 0 && fila.importe < 0 &&
    centavos(m.cargo) === centavos(fila.importe) && fila.vinculos.length === 1 &&
    fila.vinculos[0].movimiento === m.id && !bajaVinculada(fila) && resto(fila) === 0;
}

export function uuidDelSoporte(revision: Linea["revision"]) {
  if (revision?.soporte !== "CFDI" || revision.aclaracion) return;
  const ids = revision.detalle.match(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi);
  if (ids?.length !== 1) return;
  const inicio = revision.detalle.slice(0, revision.detalle.indexOf(ids[0]));
  if (/\bUUID\s*[:#]?\s*$/i.test(inicio)) return ids[0].toUpperCase();
}
