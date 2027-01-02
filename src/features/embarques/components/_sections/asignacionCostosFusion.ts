import type { AsignacionCosto, VistaComplementaria } from "../../services/consolidacion";

export const COSTO_ADICIONAL = "adicional";

export function costosElegidos(vista: VistaComplementaria, seleccion: Record<string, string>) {
  const costos: AsignacionCosto[] = [];
  const usados = new Set<string>();
  for (const costo of vista.costosOrigen) {
    if (!costo.facturaId || costo.asignaciones !== 1) return null;
    const destino = seleccion[costo.id];
    if (destino === COSTO_ADICIONAL) {
      costos.push({ origen: costo.id, destino: null });
      continue;
    }
    if (!destino || costo.ajuste || usados.has(destino) ||
        !vista.costosDestino.some(c => c.id === destino && c.moneda === costo.moneda)) return null;
    usados.add(destino);
    costos.push({ origen: costo.id, destino });
  }
  return costos.length > 0 ? costos : null;
}
