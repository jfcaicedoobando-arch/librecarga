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

function prestamoDocumentado(r: Linea["revision"]) {
  return r?.naturaleza === "Préstamo" && !r.aclaracion && !r.contraparte && r.detalle.trim() &&
    r.soporte.trim() && r.soporte !== "Por revisar";
}

/** Sólo la clasificación guardada y el cruce íntegro justifican omitir el aviso de pago. */
export function prestamoVinculado(m: MovimientoBBVA, fila: Linea) {
  if (!prestamoDocumentado(fila.revision) || m.deleted_at || m.estado_conciliacion !== "Pendiente" ||
      refPagoDeMovimiento(m) || fila.vinculos.length !== 1 || fila.vinculos[0].movimiento !== m.id ||
      fila.vinculos[0].cobros || bajaVinculada(fila) || resto(fila) !== 0) return;
  const abono = fila.importe > 0;
  const importe = abono ? m.abono : m.cargo;
  if (!(importe > 0) || (abono ? m.cargo : m.abono) !== 0 || centavos(importe) !== centavos(fila.importe)) return;
  return abono ? "Préstamo recibido" : "Préstamo · Salida";
}

export function uuidDelSoporte(revision: Linea["revision"]) {
  if (revision?.soporte !== "CFDI" || revision.aclaracion) return;
  const ids = revision.detalle.match(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi);
  if (ids?.length !== 1) return;
  const inicio = revision.detalle.slice(0, revision.detalle.indexOf(ids[0]));
  if (/\bUUID\s*[:#]?\s*$/i.test(inicio)) return ids[0].toUpperCase();
}
